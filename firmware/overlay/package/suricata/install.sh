#!/bin/sh
set -eu

src=$1
rust_bin=$2
dest=$3
conf=$dest/etc/suricata
install -d "$dest/usr/bin" "$dest/usr/libexec" "$dest/usr/lib/suricata/python" \
	"$dest/usr/share/licenses/suricata" "$dest/usr/share/suricata/rules" \
	"$dest/lib/upgrade/keep.d" "$conf/rules"
install -m 0755 "$src/src/suricata" "$dest/usr/libexec/suricata"
install -m 0755 ./files/suricata "$dest/usr/bin/suricata"
install -m 0755 "$rust_bin/suricatasc" "$dest/usr/bin/"
install -m 0644 "$src/LICENSE" "$src/COPYING" "$dest/usr/share/licenses/suricata/"

# The rule updater is the pure-Python version shipped in this source release.
# Its own launcher adds this private module directory to sys.path.
sed '1c\
#!/usr/bin/python3' "$src/suricata-update/bin/suricata-update" > "$dest/usr/bin/suricata-update"
chmod 0755 "$dest/usr/bin/suricata-update"
cp -R "$src/suricata-update/suricata" "$dest/usr/lib/suricata/python/"

sed -e 's|^default-rule-path:.*|default-rule-path: /etc/suricata/rules|' \
	-e '/^  - suricata\.rules$/a\
  - local.rules' \
	-e 's|^# threshold-file:|threshold-file:|' "$src/suricata.yaml" > "$conf/suricata.yaml"
chmod 0600 "$conf/suricata.yaml"
install -m 0600 "$src/etc/classification.config" "$src/etc/reference.config" "$src/threshold.config" "$conf/"
install -m 0600 ./files/update.yaml "$conf/update.yaml"
printf '%s\n' '/etc/suricata/update/' > "$dest/lib/upgrade/keep.d/suricata"
printf '%s\n' '# Local detection rules, managed separately from downloaded rules.' > "$conf/rules/local.rules"
install -m 0644 "$src"/rules/*.rules "$dest/usr/share/suricata/rules/"
# These four protocol parsers are disabled in the upstream configuration.
# Keep their files available to the updater and load the other events at boot.
for rules in "$src"/rules/*.rules; do
	case ${rules##*/} in
		dnp3-events.rules|enip-events.rules|modbus-events.rules|pgsql-events.rules) continue ;;
	esac
	cat "$rules"
done > "$conf/rules/suricata.rules"
