#!/bin/sh
set -eu

if [ "$#" -ne 1 ]; then
    printf 'Usage: %s build-directory\n' "$0" >&2
    exit 2
fi
root=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)
cd "$1"
if [ ! -f include/panel-preload.tsv ] || [ ! -x scripts/feeds ]; then
    printf 'Use a build directory created by prepare-firmware.sh.\n' >&2
    exit 1
fi

./scripts/feeds update -a
while read -r type name source; do
    [ "$type" = src-git ] || continue
    expected=${source##*^}
    actual=$(git -C "feeds/$name" rev-parse HEAD)
    if [ "$actual" != "$expected" ]; then
        printf 'Feed %s is at %s. Expected %s.\n' "$name" "$actual" "$expected" >&2
        exit 1
    fi
done < feeds.conf.default

patch_file="$root/firmware/patches/packages.patch"
if ! git -C feeds/packages apply --reverse --check "$patch_file" 2>/dev/null; then
    git -C feeds/packages apply "$patch_file"
fi
./scripts/feeds update -i packages
./scripts/feeds install -a
