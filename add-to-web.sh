#!/usr/bin/env bash
# Add The Collective to your normal DSH (the "web" profile, port 3080).
# Safe to run twice. Restart DSH afterwards. To undo: ./add-to-web.sh --remove
# To see what it would change without changing anything: ./add-to-web.sh --check
# It either finishes or leaves the profile exactly as it was.
set -euo pipefail
# One option at a time: a second one is refused, so that "--remove --check" can never be read as plain "--remove".
if [ "$#" -gt 1 ]; then echo "Give one option only: nothing to add, --check to see what it would change, or --remove to take it out. Nothing was changed."; exit 2; fi
case "${1:-}" in
  ""|--remove|--check) ;;
  -h|--help) echo "Usage: ./add-to-web.sh            add The Collective to DSH's web profile"; echo "       ./add-to-web.sh --check    show what it would change, and change nothing"; echo "       ./add-to-web.sh --remove   take it out again"; exit 0 ;;
  *) echo "Unknown option: $1. Use no option to add, --check to see what it would change, or --remove to take it out."; exit 2 ;;
esac
here="$(cd "$(dirname "$0")" && pwd)"
# Which DSH profile: web by default; install.sh also passes desktop, for the DSH desktop app.
profile_name="${COLLECTIVE_PROFILE:-web}"
case "$profile_name" in *[!a-zA-Z0-9_-]*|"") echo "COLLECTIVE_PROFILE must be a plain profile name such as web or desktop. Nothing was changed."; exit 2 ;; esac
profile="${DSH_HOME:-$HOME/.dsh}/profiles/$profile_name"
manifest="$profile/package.json"
link="$profile/node_modules/dsh-crew"
command -v node >/dev/null || { echo "Node.js is needed but was not found."; exit 1; }
# An old Node.js is only worth a note: DSH may use a newer one of its own. Never a stop.
if [ "${1:-}" != "--remove" ]; then
  version="$(node --version 2>/dev/null || true)"; version="${version#v}"; major="${version%%.*}"
  if [[ "$major" =~ ^[0-9]+$ ]] && [ "$major" -lt 22 ]; then
    echo "Note: the Node.js found here is version $version. The Collective needs 22 or newer. If DSH uses a newer one, you can ignore this."
  fi
fi
[ -f "$manifest" ] || { if [ "$profile_name" = desktop ]; then echo "No DSH desktop profile at $profile. Open the DSH desktop app once, quit it fully, then run this again."; else echo "No DSH $profile_name profile at $profile. Start DSH once (dsh $profile_name), then run this again."; fi; exit 1; }
# Look before touching anything.
if [ -e "$link" ] && [ ! -L "$link" ]; then
  echo "$link is a real folder, not a link, so it was left alone and nothing was changed."
  echo "Move or delete that folder yourself, then run this again."
  exit 1
fi
node - "$manifest" <<'JS' || exit 1
const fs = require('fs'); const [file] = process.argv.slice(2)
let pkg
try { pkg = JSON.parse(fs.readFileSync(file, 'utf8')) } catch { console.log(`${file} is not valid JSON, so nothing was changed.`); process.exit(1) }
if (!Array.isArray(pkg?.dsh?.profile?.bundles)) { console.log(`${file} does not look like a DSH profile (no dsh.profile.bundles list), so nothing was changed.`); process.exit(1) }
JS
# Say what is about to change. --check stops here, having changed nothing.
if [ "${1:-}" = "--check" ]; then
  echo "This would change one file and make one link. Nothing has been changed."
  echo "  The file it would change: $manifest"
  echo "  The link it would make: $link, pointing at $here"
  if [ -f "$manifest.bak-crew" ]; then echo "  A backup copy is already at $manifest.bak-crew. It would be kept as it is."
  else echo "  A backup copy of the file would go to $manifest.bak-crew"; fi
  echo "Run it again without --check to go ahead."
  exit 0
fi
if [ "${1:-}" != "--remove" ]; then
  echo "This will change one file and make one link."
  echo "  The file it will change: $manifest"
  echo "  The link it will make: $link, pointing at $here"
  if [ -f "$manifest.bak-crew" ]; then echo "  A backup copy is already at $manifest.bak-crew. It will be kept as it is."
  else echo "  A backup copy of the file will go to $manifest.bak-crew"; fi
fi
# Keep the copy from before the add-on was first added; a second run must not replace it with a changed file.
[ -f "$manifest.bak-crew" ] || cp "$manifest" "$manifest.bak-crew"
cp "$manifest" "$manifest.before-crew"
had_link=""; [ -L "$link" ] && had_link="$(readlink "$link")"
undo() {
  cp "$manifest.before-crew" "$manifest"
  rm -f "$link"; [ -n "$had_link" ] && ln -s "$had_link" "$link"
  rm -f "$manifest.before-crew" "$manifest.new"
  echo "Something went wrong, so the profile was put back as it was."
}
trap undo ERR
mkdir -p "$profile/node_modules"
rm -f "$link"
[ "${1:-}" = "--remove" ] || ln -s "$here" "$link"
node - "$manifest" "$here" "${1:-}" <<'JS'
const fs = require('fs'); const [file, here, flag] = process.argv.slice(2)
const pkg = JSON.parse(fs.readFileSync(file, 'utf8'))
const bundles = pkg.dsh.profile.bundles.filter(name => name !== 'dsh-crew')
pkg.dependencies ??= {}
if (flag === '--remove') delete pkg.dependencies['dsh-crew']
else { pkg.dependencies['dsh-crew'] = `link:${here}`; bundles.push('dsh-crew') }
pkg.dsh.profile.bundles = bundles
fs.writeFileSync(`${file}.new`, JSON.stringify(pkg, null, 2) + '\n')
fs.renameSync(`${file}.new`, file)
JS
trap - ERR
rm -f "$manifest.before-crew"
if [ "${1:-}" = "--remove" ]; then echo "Removed. Restart DSH."; else echo "Added. Restart DSH, then look for The Collective in the sidebar."; echo "Its collectives, tasks and logs are kept in ${DSH_HOME:-$HOME/.dsh}/state/crew."; fi
