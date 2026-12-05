#!/bin/sh
set -eu
src=$1/luci-app-openclash
dest=$2
mkdir -p "$dest/usr/lib/lua/luci/i18n" "$dest/usr/share/licenses/luci-app-openclash"
cp -R "$src/root/." "$dest/"
cp -R "$src/luasrc/." "$dest/usr/lib/lua/luci/"
cp "$1/openclash.zh-cn.lmo" "$dest/usr/lib/lua/luci/i18n/"
cp "$1/LICENSE" "$dest/usr/share/licenses/luci-app-openclash/"
sed -i "s|@OPENCLASH_VERSION@|$3|g" "$dest/usr/lib/lua/luci/openclash.lua" "$dest"/usr/lib/lua/luci/view/openclash/*.htm
chmod 0755 "$dest/etc/init.d/openclash" "$dest/etc/uci-defaults/luci-openclash"
find "$dest/usr/share/openclash" -type f \( -name '*.sh' -o -name '*.lua' \) -exec chmod 0755 {} +
