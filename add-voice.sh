#!/usr/bin/env bash
# Add a local voice to the Collective page: talk instead of type, and have it read things out to you.
# Everything runs on this computer. Downloads the speech library (npm, about 250 MB) and two small models
# (huggingface.co): one that listens (about 100 MB) and one that speaks (about 250 MB), into ./voice, nothing
# else. About 600 MB in all; about 350 MB with --no-speak.
# To leave out the speaking voice: ./add-voice.sh --no-speak
# Safe to run twice. Restart DSH afterwards. To undo: ./add-voice.sh --remove
set -euo pipefail
# --remove wins wherever it stands, so "--no-speak --remove" removes and never installs
for word in "$@"; do if [ "$word" = "--remove" ]; then set -- --remove; break; fi; done
if [ "$#" -gt 1 ]; then echo "Give one option only: --no-speak or --remove."; exit 2; fi
case "${1:-}" in
  ""|--no-speak|--remove) ;;
  -h|--help) echo "Usage: ./add-voice.sh              listening and speaking (about 600 MB to download)"; echo "       ./add-voice.sh --no-speak   listening only (about 350 MB)"; echo "       ./add-voice.sh --remove     take it out again"; exit 0 ;;
  *) echo "Unknown option: $1. Use --no-speak, --remove or no option."; exit 2 ;;
esac
here="$(cd "$(dirname "$0")" && pwd)"
voice="$here/voice"
if [ "${1:-}" = "--remove" ]; then
  rm -rf "$voice/node_modules" "$voice/models"
  echo "Removed. Restart DSH."
  exit 0
fi
command -v node >/dev/null || { echo "Node.js is needed but was not found."; exit 1; }
command -v npm >/dev/null || { echo "npm is needed but was not found."; exit 1; }

# A download that hangs must not hang this script for ever: each step gets twenty minutes.
limit() { if command -v timeout >/dev/null; then timeout 1200 "$@"; elif command -v gtimeout >/dev/null; then gtimeout 1200 "$@"; else perl -e 'alarm shift; exec @ARGV' 1200 "$@"; fi; } # macOS has no timeout of its own; perl is on every Mac
# While a model is being fetched its folder holds a marker. The page does not count a model as installed while the
# marker is there, so a download that was cut off (a lost connection, Ctrl-C, a closed window) is never mistaken for one.
model_dir() { case "$1" in ""|*..*|/*) return 1 ;; *) printf '%s/models/%s' "$voice" "$1" ;; esac; }
# A model that was already whole (it has its record of files, .complete) is left as it is, whatever happens in this run.
begin() { local at; at="$(model_dir "$1")" || return 0; [ -f "$at/.complete" ] && return 0; mkdir -p "$at" && : > "$at/.downloading"; }
# Once a model has been tried and works, every file it has is written down with its size. The page counts the model
# as installed only while every one of those files is still there, whole.
finish() {
  local at; at="$(model_dir "$1")" || return 0
  node -e 'const fs = require("fs"), path = require("path"), at = process.argv[1], files = {}
    const walk = dir => { for (const entry of fs.readdirSync(dir, { withFileTypes: true })) { if (entry.name.startsWith(".")) continue; const full = path.join(dir, entry.name); if (entry.isDirectory()) walk(full); else files[path.relative(at, full)] = fs.statSync(full).size } }
    walk(at); fs.writeFileSync(path.join(at, ".complete"), JSON.stringify({ files, dtype: String(process.env.CREW_VOICE_DTYPE || "").trim().toLowerCase() }))' "$at" && rm -f "$at/.downloading"
}
discard() { local at; at="$(model_dir "$1")" || return 0; [ -f "$at/.complete" ] && return 0; rm -rf "$at"; }
failed=0

echo "Step 1 of 3: installing the speech library (about 250 MB)..."
# The speech runs on the processor, so skip the optional download for NVIDIA graphics cards.
(cd "$voice" && ONNXRUNTIME_NODE_INSTALL=skip limit npm install --no-audit --no-fund --loglevel=error) || { echo "The speech library could not be installed (no connection, or it took more than twenty minutes). Nothing else was done. Run this again to retry."; exit 1; }
# The library ships programs for every kind of computer. Keep only the ones for this computer.
node - "$voice/node_modules/onnxruntime-node/bin" <<'JS'
const fs = require('fs'); const path = require('path'); const [bin] = process.argv.slice(2)
for (const napi of fs.existsSync(bin) ? fs.readdirSync(bin) : []) {
  for (const platform of fs.readdirSync(path.join(bin, napi))) {
    for (const arch of fs.readdirSync(path.join(bin, napi, platform))) {
      const dir = path.join(bin, napi, platform, arch)
      if (platform !== process.platform || arch !== process.arch) { fs.rmSync(dir, { recursive: true, force: true }); continue }
      for (const file of fs.readdirSync(dir)) if (/providers_(cuda|tensorrt)/.test(file)) fs.rmSync(path.join(dir, file), { force: true })
    }
  }
}
JS

echo "Step 2 of 3: downloading the listening model and trying it out..."
listen_model="$(cd "$voice" && node -p 'require("./package.json").crew.model')"
begin "$listen_model"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
head -c 32000 /dev/zero > "$tmp/silence.pcm" # one second of silence
reply="$(cd "$voice" && printf '{"id":1,"file":"%s"}\n' "$tmp/silence.pcm" | limit node worker.mjs)" || true
if ! grep -q '"ready":true' <<<"$reply" || ! grep -q '"id":1,"text":""' <<<"$reply"; then
  echo "The speech model did not start. It said:"
  echo "${reply:-nothing}"
  discard "$listen_model"
  echo "Nothing half-downloaded was kept (a model that already worked is left as it was). Run this again to retry."
  exit 1
fi
finish "$listen_model"
model="$(sed -n 's/.*"ready":true,"model":"\([^"]*\)".*/\1/p' <<<"$reply")"
echo "Listening model: $model"

if [ "${1:-}" = "--no-speak" ]; then
  echo "Step 3 of 3: skipped. The page will use the browser's own voice to speak."
else
  echo "Step 3 of 3: downloading the speaking voice and trying it out..."
  speak_model="$(cd "$voice" && node -p 'require("./package.json").crew.speak.model')"
  begin "$speak_model"
  reply="$(cd "$voice" && printf '{"id":1,"text":"Voice is ready.","file":"%s"}\n{"id":2,"voices":%s}\n' "$tmp/hello.wav" "$(node -p 'JSON.stringify(require("./package.json").crew.speak.voices)')" | limit node speaker.mjs)" || true
  if ! grep -q '"ready":true' <<<"$reply" || ! grep -q '"id":1,"seconds":' <<<"$reply" || [ ! -s "$tmp/hello.wav" ]; then
    echo "The speaking voice did not start. It said:"
    echo "${reply:-nothing}"
    echo "Listening still works. The page will use the browser's own voice to speak. Run this again to retry the speaking voice."
    failed=1
    discard "$speak_model" # what was fetched so far goes, so a half download is never mistaken for a working voice
  else
    finish "$speak_model"
    if ! grep -q '"id":2,"voices"' <<<"$reply"; then echo "The usual voice works, but not every other voice could be fetched. Run this again to fetch the rest."; failed=2; fi
    echo "Speaking voice: $(sed -n 's/.*"ready":true,"model":"\([^"]*\)".*/\1/p' <<<"$reply")"
  fi
fi
echo "On disk: $(du -sh "$voice/models" | cut -f1)"
if [ "$failed" = 1 ]; then echo "Listening is ready; speaking is not. Restart DSH."; exit 3; fi
if [ "$failed" = 2 ]; then echo "Voice is ready, but some of the other voices are missing. Restart DSH."; exit 3; fi
echo "Voice is ready. Restart DSH."
