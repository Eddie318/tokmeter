#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
name="tokmeter-$(node -p 'require("./package.json").version')"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
files=(README.md README.zh-CN.md LICENSE NOTICE .gitignore package.json package-lock.json
 .github/workflows/ci.yml scripts/{autostart.mjs,start.sh,clocks.mjs,prepare.sh,build.sh,bundle.sh,upstream.env}
 patches/integration.patch src/{localClock.ts,SpeedViews.tsx,Tokmeter.tsx,labels.ts,tokenSpeed.ts,tokenWindows.ts}
 docs/{turn-en.gif,turn-zh.gif,tokmeter.gif} tests/{clocks.test.mjs,boot.mts,fixture.mjs,speed.test.mjs,ui.mjs,demo.mjs})
for f in "${files[@]}"; do
  [[ -f "$f" && ! -L "$f" ]] || { echo "Invalid source: $f"; exit 1; }
  mkdir -p "$tmp/$name/$(dirname "$f")"
  cp "$f" "$tmp/$name/$f"
done
(
 cd "$tmp"
 if LC_ALL=C grep -rEl --exclude=bundle.sh '(/Users/|/home/|BEGIN .*PRIVATE KEY|gh[pousr]_[[:alnum:]]{30,}|sk-[[:alnum:]_-]{32,})' "$name"; then
   echo "Check flagged files before bundling"; exit 1
 fi
 COPYFILE_DISABLE=1 zip -q -X -r "$name.zip" "$name"
 shasum -a 256 "$name.zip" > "$name.zip.sha256"
)
mkdir -p artifacts
mv "$tmp/$name.zip" "$tmp/$name.zip.sha256" artifacts/
cat "artifacts/$name.zip.sha256"
