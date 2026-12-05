#!/bin/sh
set -eu

if [ "$#" -lt 1 ] || [ "$#" -gt 2 ]; then
    printf 'Usage: %s {x86-64|armsr-armv8} [upstream-source.tar.gz]\n' "$0" >&2
    exit 2
fi
case "$1" in
    x86-64|armsr-armv8) target=$1 ;;
    *) printf 'Unknown target %s\n' "$1" >&2; exit 2 ;;
esac

root=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)
firmware="$root/firmware"
destination="$root/build/$target"
if [ -e "$destination" ] || [ -L "$destination" ]; then
    printf 'Build directory already exists at %s\n' "$destination" >&2
    exit 1
fi
test -s "$firmware/overlay/package/openwrt-panel/www/index.html" || {
    printf 'Run npm --prefix panel ci and npm --prefix panel run package first.\n' >&2
    exit 1
}

mkdir -p "$root/build"
work=$(mktemp -d "$root/build/.openwrt.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
trap 'exit 1' HUP INT TERM

if [ "$#" -eq 2 ]; then
    archive=$2
else
    archive="$work/openwrt.tar.gz"
    curl --fail --silent --show-error --location --retry 2 -o "$archive" \
      https://codeload.github.com/openwrt/openwrt/tar.gz/refs/tags/v25.12.6
fi
expected=f5ff8258572a82df960470608ceb025655a42bc94b8e7e2a77a4373db46263d9
python3 - "$archive" "$expected" <<'CHECKSUM'
import hashlib
import sys

with open(sys.argv[1], 'rb') as archive:
    digest = hashlib.file_digest(archive, 'sha256').hexdigest()
if digest != sys.argv[2]:
    raise SystemExit('The OpenWrt source archive SHA-256 does not match.')
CHECKSUM

mkdir "$work/source"
tar -xzf "$archive" --strip-components=1 -C "$work/source"
(
    cd "$work/source"
    patch -s -F 0 -p1 < "$firmware/patches/openwrt.patch"
)
cp -pR "$firmware/overlay/." "$work/source/"
cp "$firmware/configs/$target.config" "$work/source/.config"
# Publish the prepared tree in one rename so incomplete trees cannot be used.
python3 -c 'import os, sys; os.rename(sys.argv[1], sys.argv[2])' "$work/source" "$destination"
printf 'Prepared %s\n' "$destination"
