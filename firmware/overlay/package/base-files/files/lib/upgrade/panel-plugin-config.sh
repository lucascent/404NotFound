# Include Lucky directories and the AdGuard Home YAML selected in committed UCI.
panel_plugin_conffiles() {
	local list="$1" entry path
	ucode -e '
		const c=require("uci").cursor("/etc/config","/tmp/.panel-history-no-deltas");
		function emit(kind,path) {
			if (type(path)=="string" && index(path,"\n")<0) print(kind,path,"\n");
		}
		c.foreach("lucky","lucky",s=>emit("d",s.configdir || "/etc/config/lucky.daji"));
		emit("f",c.get("adguardhome","config","config") ||
			c.get("adguardhome","config","config_file") || "/etc/adguardhome/adguardhome.yaml");
	' | while IFS= read -r entry; do
		path=${entry#?}
		path=${path%/}
		case "$path" in /etc/*|/root/*|/opt/*|/srv/*|/data/*|/mnt/*/*|/media/*/*) ;; *) continue ;; esac
		[ "$(readlink -f "$path")" = "$path" ] || continue
		case "$entry" in
			d*) [ ! -d "$path" ] || find "$path" -xdev \( -type f -o -type l \) -print ;;
			f*) [ ! -f "$path" ] || printf '%s\n' "$path" ;;
		esac
	done >> "$list"
	sort -u "$list" > "$list.panel-sorted" && mv "$list.panel-sorted" "$list"
}

append sysupgrade_init_conffiles panel_plugin_conffiles
