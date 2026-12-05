#!/bin/sh
set -eu
feed=$1 build=$2 assets=$3 dest=$4
base=$feed/modules/luci-base
runtime=$feed/modules/luci-lua-runtime
compat=$feed/modules/luci-compat
theme=$feed/themes/luci-theme-bootstrap
lua=$dest/usr/lib/lua/luci
uc=$dest/usr/share/ucode/luci
mkdir -p "$lua/template" "$lua/i18n" "$uc" "$dest/usr/lib/ucode/luci" "$dest/www/cgi-bin" \
  "$dest/www/luci-static" "$dest/etc/config" "$dest/usr/share/luci/menu.d" \
  "$dest/usr/share/rpcd/ucode" "$dest/usr/share/rpcd/acl.d" "$dest/usr/share/licenses/openwrt-panel-plugin-ui"
cp -R "$runtime/luasrc/." "$lua/"
cp -R "$compat/luasrc/." "$lua/"
cp -R "$base/ucode/." "$uc/"
cp -R "$theme/ucode/." "$uc/"
# Leave CGI as the sole dispatcher, including on devices retaining old uhttpd prefixes.
rm -f "$uc/uhttpd.uc" "$lua/sgi/uhttpd.lua"
cp -R "$base/htdocs/luci-static/." "$dest/www/luci-static/"
cp -R "$compat/htdocs/luci-static/." "$dest/www/luci-static/"
# Network widgets dynamically load helpers for the protocols reported by netifd.
for dir in "$feed"/protocols/*/htdocs/luci-static/resources/protocol; do
  [ ! -d "$dir" ] || cp -R "$dir/." "$dest/www/luci-static/resources/protocol/"
done
cp "$feed/applications/luci-app-firewall/htdocs/luci-static/resources/tools/firewall.js" "$dest/www/luci-static/resources/tools/"
cp -R "$theme/htdocs/luci-static/." "$dest/www/luci-static/"
awk '{ print } /^config internal languages/ { print "\toption zh_cn \"简体中文\"" }' "$base/root/etc/config/luci" > "$dest/etc/config/luci"
cp "$base/root/usr/share/rpcd/ucode/luci" "$dest/usr/share/rpcd/ucode/"
cp "$base/root/usr/share/rpcd/acl.d/luci-base.json" "$dest/usr/share/rpcd/acl.d/"
cp "$base/root/usr/share/luci/menu.d/luci-base.json" "$dest/usr/share/luci/menu.d/"
cp "$build/base/core.so" "$dest/usr/lib/ucode/luci/"
cp "$build/base/version.uc" "$uc/"
cp "$build/lua/parser.so" "$lua/template/"
cp "$build/lua/version.lua" "$lua/"
cp "$build/base.zh-cn.lmo" "$lua/i18n/"
cp "$feed/LICENSE" "$feed/NOTICE" "$dest/usr/share/licenses/openwrt-panel-plugin-ui/"
find "$lua" -name '*.luadoc' -delete
mkdir -p "$dest/usr/libexec"
install -m 0755 "$feed/modules/luci-mod-network/root/usr/libexec/luci-peeraddr" "$dest/usr/libexec/"
install -m 0755 "$assets/luci" "$assets/plugin-session" "$dest/www/cgi-bin/"
install -m 0644 "$assets/panelplugin.uc" "$dest/usr/share/ucode/"
install -m 0644 "$assets/openwrt-panel-plugin-ui.json" "$dest/usr/share/rpcd/acl.d/"
