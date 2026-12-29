#!/bin/sh
set -eu
# Only watch the selected local build while the desktop app is running.
pid=$(/bin/ps -U "$(/usr/bin/id -un)" -o pid=,ppid=,comm= | /usr/bin/awk '
  $2 == 1 && /\/T3 Code( \(Nightly\))?\.app\/Contents\/MacOS\/T3 Code( \(Nightly\))?$/ {print $1; exit}')
[ -n "$pid" ] || exit 0
target=$(/usr/bin/plutil -extract customFrontend.directory raw "$HOME/.t3/userdata/desktop-settings.json" 2>/dev/null) || exit 0
[ "$target" = "$1" ] && [ -f "$target/index.html" ] || exit 0
export TOKMETER_PARENT_PID="$pid"
exec "$2" "$3" "$target" --watch
