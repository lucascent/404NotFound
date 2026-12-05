#!/bin/sh
# Check a freshly generated, offline root image before it is put in a disk.
set -eu
[ "$#" = 2 ] && [ -f "$2" ] || exit 2
checker=$1
image=$2
result=0
"$checker" -pf "$image" || result=$?
# e2fsck returns 1 when its automatic consistency repairs succeeded.
[ "$result" -le 1 ] || exit "$result"
"$checker" -fn "$image"
