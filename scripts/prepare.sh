#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/upstream.env
mkdir -p .work
archive=".work/$REVISION.tar.gz"
if [[ ! -f "$archive" ]]; then
  curl --fail --location --retry 3 --proto '=https' "https://codeload.github.com/pingdotgg/t3code/tar.gz/$REVISION" -o "$archive.part"
  mv "$archive.part" "$archive"
fi
node --input-type=module - "$archive" "$ARCHIVE_SHA256" <<'JS'
import {createReadStream} from "node:fs";
import {createHash} from "node:crypto";
const hash=createHash("sha256");
for await(const chunk of createReadStream(process.argv[2])) hash.update(chunk);
if (hash.digest("hex")!==process.argv[3]) throw Error("Upstream archive checksum mismatch. Stop and inspect the pinned source.");
JS
stage=$(mktemp -d .work/source.XXXXXXXX)
trap 'rm -rf "$stage"' EXIT
tar -xzf "$archive" -C "$stage" --strip-components 1
# Isolate upstream source discovery from the parent checkout ignoring .work/.
git -C "$stage" init -q
git -C "$stage" apply --check "$PWD/patches/integration.patch"
git -C "$stage" apply "$PWD/patches/integration.patch"
grep -rq "import { TurnSpeed }" "$stage/apps/web/src/components/chat"
for name in localClock.ts labels.ts tokenSpeed.ts Tokmeter.tsx SpeedViews.tsx; do
  cp "src/$name" "$stage/apps/web/src/components/chat/$name"
done
cp src/tokenWindows.ts "$stage/packages/client-runtime/src/state/tokenWindows.ts"
# Only replace the generated scratch tree after verification and patching.
rm -rf .work/t3
mv "$stage" .work/t3
trap - EXIT
