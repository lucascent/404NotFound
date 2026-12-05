--[[
	Dependences:
		mailsend
--]]
local posix = require("posix")
local unistd = require("posix.unistd")

local Module = {
	name                 = "mod_email",
	runPrio              = 60,
	config               = {
		debug = false,
	},
	syslog               = function(level, msg) return true end,
	debugOutput          = function(msg) return true end,
	writeValue           = function(filePath, str) return false end,
	readValue            = function(filePath) return nil end,
	deadPeriod           = 0,
	alivePeriod          = 0,
	mode                 = 0,		-- 0: connected, 1: disconnected, 2: both
	hostAlias            = "OpenWrt",
	mta                  = "/usr/bin/mailsend",
	mtaConnectTimeout    = 5,
	mtaReadTimeout       = 5,
	mailRecipient        = nil,
	mailSender           = nil,
	mailUser             = nil,
	mailPassword         = nil,
	mailSmtp             = nil,
	mailSmtpPort         = nil,
	mailSecurity         = "tls",
	msgTextPattern       = "[%s] (%s) @ %s",	-- Message (host, instance, message)
	msgSubPattern        = "%s notification",	-- Subject (host)
	msgConnectPattern    = "Connected: %s",
	msgDisconnectPattern = "Disconnected: %s",
	msgSeparator         = " | ",
	msgMaxItems          = 50,
	msgSendAttempts      = 3,
	msgSendTimeout       = 5,
	status               = nil,
	_enabled             = false,
	_deadCounter         = 0,
	_aliveCounter        = 0,
	_msgSentDisconnect   = true,
	_disconnected        = true,
	_msgSentConnect      = true,
	_connected           = true,
	_msgBuffer           = {},
	_msgSendCounter      = 3,
	_msgTimeoutCounter   = 5,
}

local function headerValue(value)
	return type(value) == "string" and value ~= "" and not value:find("%c")
end

function Module:init(t)
	if t.mode ~= nil then
		self.mode = tonumber(t.mode)
	end
	if t.dead_period ~= nil then
		self.deadPeriod = tonumber(t.dead_period)
	end
	if t.alive_period ~= nil then
		self.alivePeriod = tonumber(t.alive_period)
	end
	if t.host_alias then
		self.hostAlias = t.host_alias
	else
		self.hostAlias = self.config.hostname
	end

	self.mailRecipient = t.mail_recipient
	self.mailSender    = t.mail_sender
	self.mailUser      = t.mail_user
	self.mailPassword  = t.mail_password
	self.mailSmtp      = t.mail_smtp
	self.mailSmtpPort  = t.mail_smtp_port

	if t.mail_security ~= nil then
		self.mailSecurity = t.mail_security
	end
	if tonumber(t.message_at_startup) == 1 then
		self._msgSentDisconnect = false
		self._disconnected      = false
		self._msgSentConnect    = false
		self._connected         = false
	end

	if unistd.access(self.mta, "x") then
		self._enabled = true
	else
		self._enabled = false
		self.syslog("err", string.format("%s: %s is not available", self.name, self.mta))
	end

	local port = tonumber(self.mailSmtpPort)
	if not (headerValue(self.mailRecipient) and headerValue(self.mailSender)
	        and headerValue(self.mailSmtp) and headerValue(self.hostAlias)
	        and headerValue(self.mailUser) and type(self.mailPassword) == "string"
	        and self.mailPassword ~= "" and not self.mailPassword:find("%z")
	        and tostring(self.mailSmtpPort):match("^%d+$") and port >= 1 and port <= 65535) then
		self._enabled = false
		self.syslog("warning", self.name .. ": incomplete or invalid SMTP configuration")
	end

	self._msgSendCounter = self.msgSendAttempts
end

function Module:appendNotice(str)
	self._msgBuffer[#self._msgBuffer + 1] = str
	if #self._msgBuffer > self.msgMaxItems then
		local t = {}
		for i = #self._msgBuffer - self.msgMaxItems + 1, #self._msgBuffer do
			t[#t + 1] = self._msgBuffer[i]
		end
		self._msgBuffer = t
	end
end

function Module:sendMessage(msg, textPattern)
	local emailMsg = string.format(
		textPattern, self.hostAlias, self.config.serviceConfig.instance, msg)
	local ssl = self.mailSecurity == "ssl"
	local argv = {
		self.mta, "-q", ssl and "-ssl" or "-starttls", ssl and "-auth" or "-auth-login",
		"-smtp", self.mailSmtp, "-port", tostring(self.mailSmtpPort),
		"-ct", tostring(self.mtaConnectTimeout), "-read-timeout", tostring(self.mtaReadTimeout),
		"-cs", "utf-8", "-user", self.mailUser, "-f", self.mailSender, "-t", self.mailRecipient,
		"-sub", string.format(self.msgSubPattern, self.hostAlias), "-M", emailMsg
	}

	-- mailsend accepts its password through the environment of this child only.
	local retVal = posix.spawn(function()
		if not posix.setenv("SMTP_USER_PASS", self.mailPassword, true) then
			return 1
		end
		posix.execx(argv)
	end)
	if retVal == 0 then
		self.syslog("info", self.name .. ": notification sent")
		self._msgBuffer = {}
	else
		self.syslog("err", self.name .. ": error sending email notification")
	end

	return retVal
end

function Module:run(currentStatus, lastStatus, timeDiff, timeNow, inetChecked)
	if not self._enabled then
		return
	end

	if currentStatus == 1 then
		self._aliveCounter   = 0
		self._msgSentConnect = false

		if not self._disconnected then
			self._disconnected = true
			self:appendNotice(string.format(
				self.msgDisconnectPattern, os.date("%Y.%m.%d %H:%M:%S", os.time())))
		end

		if not self._msgSentDisconnect and (self.mode == 1 or self.mode == 2) then
			if self._deadCounter >= self.deadPeriod then
				self._msgSendCounter    = 0
				self._msgSentDisconnect = true
			else
				self._deadCounter = self._deadCounter + timeDiff
			end
		end
		self._connected = false
	elseif currentStatus == 0 then
		self._deadCounter       = 0
		self._msgSentDisconnect = false

		if not self._connected then
			self._connected = true
			self:appendNotice(string.format(
				self.msgConnectPattern, os.date("%Y.%m.%d %H:%M:%S", os.time())))
		end

		if not self._msgSentConnect and (self.mode == 0 or self.mode == 2) then
			if self._aliveCounter >= self.alivePeriod then
				self._msgSendCounter = 0
				self._msgSentConnect = true
			else
				self._aliveCounter = self._aliveCounter + timeDiff
			end
		end
		self._disconnected = false
	end

	if self._msgSendCounter < self.msgSendAttempts then
		if self._msgTimeoutCounter >= self.msgSendTimeout then
			if #self._msgBuffer > 0 then
				if self:sendMessage(table.concat(self._msgBuffer, self.msgSeparator), self.msgTextPattern) == 0 then
					self._msgSendCounter = self.msgSendAttempts
				else
					self._msgSendCounter = self._msgSendCounter + 1
				end
			end
			self._msgTimeoutCounter = 0
		else
			self._msgTimeoutCounter = self._msgTimeoutCounter + timeDiff
		end
	else
		self._msgTimeoutCounter = self.msgSendTimeout
	end
end

function Module:onExit()
	return true
end

return Module
