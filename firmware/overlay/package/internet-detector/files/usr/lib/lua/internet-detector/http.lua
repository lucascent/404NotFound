local posix = require("posix")
local socket = require("posix.sys.socket")
local unistd = require("posix.unistd")

local http = {
	userAgent = "Mozilla/5.0 (X11; Linux x86_64; rv:153.0) Gecko/20100101 Firefox/153.0"
}
local proxyTypes = { http = true, https = true, socks4 = true, socks4a = true, socks5 = true, socks5h = true }

function http.networkArgs(t)
	local args = {}
	if t.iface and t.iface ~= "" then
		if type(t.iface) ~= "string" or not t.iface:match("^[%w_][%w_.:%-]*$") then return nil end
		args[#args + 1], args[#args + 2] = "--interface", t.iface
	end
	if not t.proxy_type or t.proxy_type == "" then return args end

	local port = tonumber(t.proxy_port)
	local host = t.proxy_host
	if not proxyTypes[t.proxy_type] or type(host) ~= "string" or not tostring(t.proxy_port):match("^%d+$")
	    or port < 1 or port > 65535 then return nil end
	if host:find(":", 1, true) then
		host = host:match("^%[(.-)%]$") or host
		if not socket.getaddrinfo(host, nil, { family = socket.AF_INET6, flags = socket.AI_NUMERICHOST }) then return nil end
		host = "[" .. host .. "]"
	elseif not host:match("^[%w_][%w_.%-]*$") then
		return nil
	end
	args[#args + 1], args[#args + 2] = "--proxy", string.format("%s://%s:%d", t.proxy_type, host, port)
	if t.proxy_user and t.proxy_passwd then
		local auth = t.proxy_user .. ":" .. t.proxy_passwd
		if auth:find("%c") then return nil end
		args[#args + 1], args[#args + 2] = "--proxy-user", auth
	end
	return args
end

function http.request(path, network, timeout, options, url)
	if not network or type(url) ~= "string" or not url:lower():match("^https?://") or url:find("%c") then
		return 1
	end
	local argv = { path, "--disable", "-s", "-g", "--no-keepalive", "--proto", "=http,https",
		"--connect-timeout", tostring(timeout), "--max-time", tostring(math.max(30, tonumber(timeout) or 30)) }
	for _, arg in ipairs(network) do argv[#argv + 1] = arg end
	for _, arg in ipairs(options) do argv[#argv + 1] = arg end
	argv[#argv + 1], argv[#argv + 2] = "--", url

	local started, pipe = pcall(posix.popen, argv, "r")
	if not started or not pipe then return 1 end
	local parts, size, failed = {}, 0, false
	while true do
		local chunk = unistd.read(pipe.fd, 4096)
		if not chunk or size + #chunk > 262144 then
			failed = true
			break
		end
		if chunk == "" then break end
		size = size + #chunk
		parts[#parts + 1] = chunk
	end
	local reason, status = posix.pclose(pipe)
	if failed or reason ~= "exited" then return 1 end
	local data = table.concat(parts)
	return status, data ~= "" and data or nil
end

return http
