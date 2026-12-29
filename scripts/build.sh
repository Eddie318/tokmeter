#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/upstream.env
export APP_VERSION
root=$PWD
bash scripts/prepare.sh
(
 cd .work/t3
 "$root/node_modules/.bin/pnpm" --filter '@t3tools/web...' install --frozen-lockfile --ignore-scripts
 cd apps/web
 ../../node_modules/.bin/vp build --outDir dist-tokmeter
)
build=.work/t3/apps/web/dist-tokmeter
test -s "$build/index.html"
mkdir -p dist
# Write the entry point last so desktop reloads only after every hashed asset exists.
rsync -a --exclude=/index.html "$build/" dist/
cp "$build/index.html" dist/index.html.next
mv -f dist/index.html.next dist/index.html
echo "Local frontend ready at $root/dist"
