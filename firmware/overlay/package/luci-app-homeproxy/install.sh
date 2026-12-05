#!/bin/sh
set -eu
src=$1 dest=$2
mkdir -p "$dest/www" "$dest/usr/lib/lua/luci/i18n" "$dest/usr/share/licenses/luci-app-homeproxy"
cp -R "$src/root/." "$dest/"
cp -R "$src/htdocs/." "$dest/www/"
# cgi-io reports a missing file as a download denial. Preserve the upstream
# empty-log message on a fresh or stopped service by checking its existence first.
status="$dest/www/luci-static/resources/view/homeproxy/status.js"
sed -i "s/return fs.read_direct(String.format('%s\/%s.log', hp_dir, filename), 'text')/const path = String.format('%s\/%s.log', hp_dir, filename); return fs.stat(path).then(() => fs.read_direct(path, 'text'))/" "$status"
grep -q 'return fs.stat(path)' "$status"
cp "$src/homeproxy.zh-cn.lmo" "$dest/usr/lib/lua/luci/i18n/"
cp "$src/LICENSE" "$dest/usr/share/licenses/luci-app-homeproxy/"
