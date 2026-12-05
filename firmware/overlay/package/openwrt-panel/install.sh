#!/bin/sh
set -eu
src=$1
dest=$2
test -s "$src/www/index.html"
install -d "$dest/www" "$dest/usr/share/rpcd/acl.d" "$dest/usr/libexec" "$dest/usr/share/licenses/openwrt-panel"
install -d -m 0700 "$dest/etc/openwrt-panel/wifi"
install -d "$dest/lib/upgrade/keep.d"
install -m 0644 "$src/files/backup.keep" "$dest/lib/upgrade/keep.d/openwrt-panel"
install -m 0644 "$src"/files/licenses/*.txt "$dest/usr/share/licenses/openwrt-panel/"
cp -R "$src/www/." "$dest/www/"
install -m 0644 "$src/files/openwrt-panel.json" "$dest/usr/share/rpcd/acl.d/openwrt-panel.json"
install -d "$dest/usr/libexec/rpcd"
install -m 0755 "$src/files/panel.samba" "$dest/usr/libexec/rpcd/panel.samba"
install -m 0755 "$src/files/panel.ksmbd" "$dest/usr/libexec/rpcd/panel.ksmbd"
install -m 0755 "$src/files/panel.statistics" "$dest/usr/libexec/rpcd/panel.statistics"
install -m 0755 "$src/files/panel.overview" "$dest/usr/libexec/rpcd/panel.overview"
install -m 0755 "$src/files/panel.prefs" "$dest/usr/libexec/rpcd/panel.prefs"
install -d "$dest/etc/uci-defaults"
install -m 0755 "$src/files/statistics.defaults" "$dest/etc/uci-defaults/95-openwrt-panel-statistics"
for helper in openwrt-panel-apk openwrt-panel-mount openwrt-panel-diagnose openwrt-panel-mtr openwrt-panel-service openwrt-panel-ops openwrt-panel-job openwrt-panel-flent-batch openwrt-panel-assets openwrt-panel-service-data openwrt-panel-frp-config openwrt-panel-docker openwrt-panel-network openwrt-panel-utility openwrt-panel-wizard-modules; do
  install -m 0755 "$src/files/$helper" "$dest/usr/libexec/$helper"
done
install -d "$dest/usr/share/openwrt-panel"
install -m 0644 "$src/files/openwrt-panel-overview.uc" "$dest/usr/share/openwrt-panel/"
install -m 0644 "$src/files/operations.json" "$dest/usr/share/openwrt-panel/operations.json"

install -m 0644 "$src/files/wizard-modules" "$dest/usr/share/openwrt-panel/wizard-modules"
install -m 0644 "$src/files/openwrt-panel-utilities.json" "$dest/usr/share/rpcd/acl.d/openwrt-panel-utilities.json"

# History is initialized on a booted router, never while staging the package.
install -d "$dest/lib/preinit" "$dest/etc/init.d" "$dest/etc/uci-defaults"
install -m 0755 "$src/files/panel.history" "$dest/usr/libexec/rpcd/panel.history"
install -m 0644 "$src/files/openwrt-panel-history-store.uc" "$dest/usr/share/openwrt-panel/"
install -m 0644 "$src/files/openwrt-panel-history-restore.uc" "$dest/usr/share/openwrt-panel/"
install -m 0644 "$src/files/history-text-paths" "$dest/usr/share/openwrt-panel/"
install -m 0755 "$src/files/openwrt-panel-restore-backup" "$dest/usr/libexec/"
install -m 0755 "$src/files/openwrt-panel-history-expire" "$dest/usr/libexec/"
install -m 0755 "$src/files/openwrt-panel-history.init" "$dest/etc/init.d/openwrt-panel-history"
install -m 0644 "$src/files/openwrt-panel-history.preinit" "$dest/lib/preinit/81_openwrt_panel_history"
install -m 0644 "$src/files/openwrt-panel-history.defaults" "$dest/etc/uci-defaults/zz-panel-history"
version=$(sed -n 's/^PKG_VERSION:=//p' "$src/Makefile")
release=$(sed -n 's/^PKG_RELEASE:=//p' "$src/Makefile")
printf '%s-r%s\n' "$version" "$release" > "$dest/usr/share/openwrt-panel/history-version"

install -m 0755 "$src/files/panel.services" "$dest/usr/libexec/rpcd/panel.services"
install -m 0755 "$src/files/openwrt-panel-service-check" "$src/files/openwrt-panel-guarded-helper" "$dest/usr/libexec/"
for module in rules state plan guard; do
  install -m 0644 "$src/files/openwrt-panel-service-$module.uc" "$dest/usr/share/openwrt-panel/"
done
install -m 0755 "$src/files/service-recovery.init" "$dest/etc/init.d/openwrt-panel-service-recovery"
