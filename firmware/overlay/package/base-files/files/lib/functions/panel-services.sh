# Loaded only by the custom firmware. Keep boot links as the source of
# autostart and a separate, volatile marker for an active request this boot.
panel_service_managed() {
	case "$1" in ''|*[!a-zA-Z0-9_-]*) return 1;; esac
	grep -Fxq "$1" /usr/share/openwrt-panel/factory-services 2>/dev/null
}

panel_service_wanted() {
	panel_service_managed "$1" && [ -d "/var/run/openwrt-panel-services/$1" ]
}

panel_upnp_configured() (
	local enabled found=0
	config_load upnpd || return 1
	panel_upnp_section() { found=1; }
	config_foreach panel_upnp_section upnpd
	config_get_bool enabled config enabled 1
	[ "$found:$enabled" = 1:1 ]
)

panel_service_dispatch() {
	local svc="${initscript##*/}" previous=0 result=0 automatic=0 requested="$action"
	svc="${svc##[SK][0-9][0-9]}"
	if ! panel_service_managed "$svc"; then
		"$action" "$@"
		return $?
	fi

	local state="/var/run/openwrt-panel-services/$svc" stopped="/var/run/openwrt-panel-services/stopped/$svc"
	local suspended="/var/run/openwrt-panel-services/.upnp-config-disabled"
	if [ "$svc" = dockerd ] && [ "$#" = 0 ]; then
		# The distribution APK also runs these commands from custom postinst
		# and prerm hooks. Never remove a network owned by the administrator.
		case "$action" in
			uciadd)
				[ -z "${OPENWRT_PANEL_AUTOMATIC:-}" ] || return 0
				/usr/libexec/openwrt-panel-docker-network network; return $?;;
			ucidel)
				/usr/libexec/openwrt-panel-docker-network deactivate; return $?;;
		esac
	fi
	# Existing iface hooks for SQM, DDNS and miniupnpd query "enabled".
	# During a hotplug they need this boot's intent, including a manually
	# started service whose autostart is off.
	if [ "$action" = enabled ] && [ -n "${HOTPLUG_TYPE:-}" ]; then
		[ -d "$state" ]
		return $?
	fi
	case "$action" in
		start|restart|reload|boot|stop|enable|disable) ;;
		*) "$action" "$@"; return $?;;
	esac
	[ ! -d "$state" ] || previous=1
	[ -z "${HOTPLUG_TYPE:-}${OPENWRT_PANEL_AUTOMATIC:-}" ] || automatic=1
	# An installer, interface event or configuration reload cannot opt a
	# stopped service in. A live upgrade may refresh an already active service.
	case "$action" in
		enable|disable) [ "$automatic" = 0 ] || return 0;;
		boot) enabled && [ "$previous" = 0 ] && [ ! -f "$stopped" ] || return 0;;
		reload) [ "$previous" = 1 ] || { [ "$svc" = miniupnpd ] && [ -f "$suspended" ]; } || return 0;;
		start|restart|stop) [ "$automatic" = 0 ] || [ "$previous" = 1 ] || return 0;;
	esac

	# A daemon forked by an init script inherits the marker and outlives the
	# transaction. The marker only counts while some caller holds the lock.
	if [ "${OPENWRT_PANEL_GUARD_ACTIVE:-}" = 1 ] && mkdir -p /var/lock &&
	   ( flock -n 9 ) 9>>/var/lock/openwrt-panel-services.lock 2>/dev/null; then
		OPENWRT_PANEL_GUARD_ACTIVE=
	fi
	if [ "${OPENWRT_PANEL_GUARD_ACTIVE:-}" != 1 ]; then
		# Both util-linux and BusyBox flock accept file descriptors. Keep
		# the lock in the parent and close it in the init child and its daemons.
		mkdir -p /var/lock || return 1
		(
			flock -x 9 || exit 1
			OPENWRT_PANEL_GUARD_ACTIVE=1 /bin/sh /etc/rc.common "$initscript" "$action" "$@" 9>&-
			result=$?
			exit "$result"
		) 9>>/var/lock/openwrt-panel-services.lock
		return $?
	fi

	if [ "$svc:$action" = miniupnpd:reload ]; then
		if ! panel_upnp_configured; then
			# Keep procd's config trigger registered with no instances. If UCI
			# rolls back, only a previously requested service may resume.
			(umask 077; : > "$suspended") || return 1
			[ "$previous" = 0 ] || rmdir "$state" || return 1
			reload "$@" || return $?
			if [ -x /sbin/fw4 ]; then
				stop_service
				/usr/libexec/openwrt-panel-upnp-stop || return $?
			fi
			return 0
		elif [ -f "$suspended" ]; then
			action=start
		fi
	fi

	case "$action" in
		start|restart|boot|enable)
			if [ -x /usr/libexec/openwrt-panel-service-check ]; then
				/usr/libexec/openwrt-panel-service-check lifecycle "$svc" "$action" || return $?
			fi;;
	esac
	case "$action" in
		start|restart|boot)
			(umask 077; mkdir -p "$state") || return 1
			case "$svc" in
				homeproxy|openclash) /usr/libexec/openwrt-panel-proxy-includes "$svc" || result=$?;;
				dockerd) /usr/libexec/openwrt-panel-docker-network activate || result=$?;;
			esac
			# The upstream Docker boot method repeats uciadd and commits even
			# unchanged network/firewall packages. Preparation is shared by
			# explicit start and boot on the managed image.
			[ "$svc:$action" != "dockerd:boot" ] || action=start
			if [ "$result" = 0 ]; then "$action" "$@" || result=$?; fi
			if [ "$svc" = dockerd ] && [ "$result" != 0 ] && [ "$previous" = 0 ]; then
				/usr/libexec/openwrt-panel-docker-network deactivate || :
			fi
			[ "$result" = 0 ] || [ "$previous" = 1 ] || rmdir "$state"
			[ "$result" != 0 ] || rm -f "$stopped"
			[ "$svc:$result" != miniupnpd:0 ] || rm -f "$suspended"
			;;
		stop)
			# An interface event or trigger stops instances while a link is
			# down (DDNS on ifdown). That is not the administrator's decision:
			# keep this boot's intent so the following ifup can start it again.
			# An expired DNS takeover and an explicit stop do end the intent.
			local passive=0
			[ "$automatic" = 0 ] || [ "${OPENWRT_PANEL_AUTOMATIC:-}" = install ] ||
				[ -n "${OPENWRT_PANEL_DNS_EXPIRED:-}" ] || passive=1
			# Passive hooks must see a stop request before cleanup reloads DNS
			# or network. Restore intent if the service refused to stop.
			[ "$passive" = 1 ] || rmdir "$state" 2>/dev/null || :
			"$action" "$@" || result=$?
			if [ "$passive" = 1 ]; then return "$result"; fi
			if [ "$svc" = dockerd ] && [ "$result" = 0 ]; then
				/usr/libexec/openwrt-panel-docker-network deactivate || result=$?
			fi
			if [ "$svc" = miniupnpd ] && { [ "$previous" = 1 ] || [ -f "$suspended" ]; } && [ "$result" = 0 ] &&
			   [ -x /sbin/fw4 ]; then
				/usr/libexec/openwrt-panel-upnp-stop || result=$?
			fi
			[ "$svc:$result" != miniupnpd:0 ] || rm -f "$suspended"
			if [ "$previous" = 1 ] &&
			   { [ "$result" != 0 ] || [ "${OPENWRT_PANEL_AUTOMATIC:-}" = install ]; }; then
				mkdir -p "$state"
			elif [ "$result" = 0 ] && [ "${OPENWRT_PANEL_AUTOMATIC:-}" != install ]; then
				# A queued rcS/restore boot in this boot must respect a stop
				# accepted after the autostart entry was enumerated.
				(umask 077; mkdir -p "${stopped%/*}" && : > "$stopped") || result=1
			fi
			;;
		*) "$action" "$@" || result=$?;;
	esac
	# A decision for this service resolves legacy backup ambiguity.
	local pending=/etc/openwrt-panel/service-migration-pending
	if [ "$automatic" = 0 ] && [ "$result" = 0 ] && [ -z "${OPENWRT_PANEL_RESTORING:-}" ] &&
	   [ -s "$pending" ] && grep -Fxq "$svc" "$pending"; then
		case "$requested" in start|restart|stop|enable|disable)
			grep -Fxv "$svc" "$pending" > "$pending.new" || :
			if [ -s "$pending.new" ]; then mv "$pending.new" "$pending"; else rm -f "$pending.new" "$pending"; fi;;
		esac
	fi
	return "$result"
}
