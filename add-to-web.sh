#!/usr/bin/env bash
# Add The Collective to your normal DSH (the "web" profile, port 3080).
# Safe to run twice. Restart DSH afterwards. To undo: ./add-to-web.sh --remove
# To see what it would change without changing anything: ./add-to-web.sh --check
# It either finishes or leaves the profile exactly as it was.
set -euo pipefail
# One option at a time: a second one is refused, so that "--remove --check" can never be read as plain "--remove".
if [ "$#" -gt 1 ]; then echo "Give one option only: nothing to add, --check to see what it would change, or --remove to take it out. Nothing was changed."; exit 2; fi
case "${1:-}" in
  ""|--remove|--check|--home) ;; # --home is for install.sh: it prints DSH's home folder and stops
  -h|--help) echo "Usage: ./add-to-web.sh            add The Collective to DSH's web profile"; echo "       ./add-to-web.sh --check    show what it would change, and change nothing"; echo "       ./add-to-web.sh --remove   take it out again"; exit 0 ;;
  *) echo "Unknown option: $1. Use no option to add, --check to see what it would change, or --remove to take it out."; exit 2 ;;
esac
# Where this copy is. When the script was started through a link to it, the link is followed first: the folder the
# link happens to sit in is not The Collective, and must never be what DSH is pointed at. Each link is read from the
# real folder it is in (cd -P), so that a ".." in it means what the link's maker meant, also inside a linked folder.
self="$0"; hops=0
while [ -L "$self" ]; do
  hops=$((hops + 1))
  if [ "$hops" -gt 40 ]; then echo "$0 is a link that leads round in a circle, so this copy could not be found. Nothing was changed."; exit 1; fi
  target="$(readlink "$self")"
  case "$target" in /*) self="$target" ;; *) self="$(cd -P "$(dirname "$self")" && pwd -P)/$target" ;; esac
done
if [ "$hops" -gt 0 ]; then here="$(cd -P "$(dirname "$self")" && pwd -P)"; else here="$(cd "$(dirname "$self")" && pwd)"; fi
# Which DSH profile: web by default; install.sh also passes desktop, for the DSH desktop app.
profile_name="${COLLECTIVE_PROFILE:-web}"
case "$profile_name" in *[!a-zA-Z0-9_-]*|"") echo "COLLECTIVE_PROFILE must be a plain profile name such as web or desktop. Nothing was changed."; exit 2 ;; esac
command -v node >/dev/null || { echo "Node.js is needed but was not found." >&2; exit 1; }
# DSH's home folder by DSH's own rule: a blank DSH_HOME counts as not set, a leading ~ is your home folder, and the
# result is a full path. The same rule as dshHome() in lib/crew.js, so the add-on looks where this script puts it.
home="$(node -e '
const { homedir } = require("os"), { join, resolve } = require("path"), named = process.env.DSH_HOME
const home = named && named.trim() ? named : "~/.dsh"
console.log(resolve(home === "~" ? homedir() : /^~[/\\]/.test(home) ? join(homedir(), home.slice(2)) : home))')"
if [ "${1:-}" = "--home" ]; then echo "$home"; exit 0; fi
profile="$home/profiles/$profile_name"
manifest="$profile/package.json"
link="$profile/node_modules/dsh-crew"
lock="$manifest.lock"
# An old Node.js is only worth a note: DSH may use a newer one of its own. Never a stop.
if [ "${1:-}" != "--remove" ]; then
  version="$(node --version 2>/dev/null || true)"; version="${version#v}"; major="${version%%.*}"
  if [[ "$major" =~ ^[0-9]+$ ]] && [ "$major" -lt 22 ]; then
    echo "Note: the Node.js found here is version $version. The Collective needs 22 or newer. If DSH uses a newer one, you can ignore this."
  fi
fi
[ -f "$manifest" ] || { if [ "$profile_name" = desktop ]; then echo "No DSH desktop profile at $profile. Open the DSH desktop app once, quit it fully, then run this again."; else echo "No DSH $profile_name profile at $profile. Start DSH once (dsh $profile_name), then run this again."; fi; exit 1; }
# One change at a time: the same lock DSH takes while it changes a profile's plugins (package.json.lock, made in one step
# that fails if it is there, with the number of the program holding it). Held from the first look to the last change.
changing="" made_backup="" made_modules="" made_link="" before="" had_link=""
undo() {
  if [ -n "$before" ]; then cp "$before" "$manifest"; rm -f "$before" "$manifest.new"; fi
  if [ -n "$made_link" ]; then rm -f "$link"; fi
  if [ -n "$had_link" ] && [ ! -L "$link" ]; then ln -s "$had_link" "$link"; fi
  if [ -n "$made_modules" ]; then rmdir "$profile/node_modules" 2>/dev/null || true; fi
  if [ -n "$made_backup" ]; then rm -f "$manifest.bak-crew"; fi # only the one made just now, never an earlier one
  echo "Something went wrong, so the profile was put back as it was."
}
if [ "${1:-}" != "--check" ]; then
  tries=0
  until (umask 077; set -C; echo "$$" > "$lock") 2>/dev/null; do
    tries=$((tries + 1))
    if [ ! -e "$lock" ] && [ "$tries" -ge 3 ]; then echo "$profile cannot be written to, so nothing was changed."; exit 1; fi
    if [ "$tries" -ge 15 ]; then
      echo "Something else is changing this DSH profile right now (process $(cat "$lock" 2>/dev/null || true)), so nothing was changed. Try again in a moment."
      echo "If nothing is, the lock was left behind: delete $lock, then run this again."
      exit 1
    fi
    sleep 0.2
  done
  # Runs however this script ends, also when it is interrupted.
  trap 'if [ -n "$changing" ]; then undo || true; fi; rm -f "$lock"' EXIT
fi
# Look before touching anything.
if [ -e "$link" ] && [ ! -L "$link" ]; then
  echo "$link is a real folder, not a link, so it was left alone and nothing was changed."
  echo "Move or delete that folder yourself, then run this again."
  exit 1
fi
# A link that leads anywhere but here belongs to another install (or to a folder that is gone): not this script's to touch.
if [ -L "$link" ] && [ "$(cd -P "$link" 2>/dev/null && pwd -P)" != "$(cd -P "$here" && pwd -P)" ]; then
  echo "$link already points at another copy, $(readlink "$link"), so it was left alone and nothing was changed."
  echo "To use this copy instead, run add-to-web.sh --remove in that other folder (or delete the link yourself if that folder is gone), then run this again."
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
changing=1
# Keep the copy from before the add-on was first added; a second run must not replace it with a changed file.
if [ ! -e "$manifest.bak-crew" ]; then made_backup=1; cp "$manifest" "$manifest.bak-crew"; fi
copy="$(mktemp "$manifest.before-crew.XXXXXX")"
cp "$manifest" "$copy" || { rm -f "$copy"; exit 1; }
before="$copy"
if [ -L "$link" ]; then had_link="$(readlink "$link")"; fi
if [ "${1:-}" = "--remove" ]; then rm -f "$link"
elif [ -z "$had_link" ]; then
  if [ ! -d "$profile/node_modules" ]; then made_modules=1; mkdir -p "$profile/node_modules"; fi
  made_link=1; ln -s "$here" "$link"
fi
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
changing=""
rm -f "$before"
if [ "${1:-}" = "--remove" ]; then echo "Removed. Restart DSH."; else echo "Added. Restart DSH, then look for The Collective in the sidebar."; echo "Its collectives, tasks and logs are kept in $home/state/crew."; fi
