#!/usr/bin/env bash
# Install or update The Collective in one step.
#
#   curl -fsSL https://raw.githubusercontent.com/Colnb83/The-Collective/main/install.sh | bash
#
# It downloads The Collective to ~/the-collective (or updates it there), then adds it to
# every DSH profile it finds: "web" (dsh web, in a browser) and "desktop" (the DSH desktop app).
# Safe to run again at any time. To take it out: ~/the-collective/add-to-web.sh --remove
# (and COLLECTIVE_PROFILE=desktop ~/the-collective/add-to-web.sh --remove for the desktop app).
set -euo pipefail
repo="${COLLECTIVE_REPO:-https://github.com/Colnb83/The-Collective.git}"
dir="${COLLECTIVE_DIR:-$HOME/the-collective}"

for tool in git node; do
  command -v "$tool" >/dev/null || { echo "$tool is needed but was not found. Install it, then run this again."; exit 1; }
done

# 1. Get the code, or update it.
if [ -d "$dir/.git" ]; then
  echo "Updating The Collective in $dir"
  if [ -n "$(git -C "$dir" status --porcelain --untracked-files=no)" ]; then
    echo "$dir has files you changed, so it was not updated. Keep or undo those changes, then run this again. Nothing else was changed."
    exit 1
  fi
  git -C "$dir" checkout --quiet main 2>/dev/null || true
  git -C "$dir" pull --ff-only --quiet origin main || { echo "Could not update $dir from GitHub (no connection, or it has commits of its own). Nothing else was changed."; exit 1; }
elif [ -e "$dir" ]; then
  echo "$dir already exists and is not a copy of The Collective. Move it away, or set COLLECTIVE_DIR to another folder. Nothing was changed."
  exit 1
else
  echo "Downloading The Collective to $dir"
  git clone --quiet "$repo" "$dir"
fi

# 2. Add it to each DSH profile that exists. Where DSH keeps them is worked out in one place, add-to-web.sh.
home="$(bash "$dir/add-to-web.sh" --home)"
added=""; skipped=""
for profile in web desktop; do
  [ -f "$home/profiles/$profile/package.json" ] || continue
  if [ "$profile" = desktop ] && pgrep -i '^(deepseek[ ._-]?harnes|dsh-desktop)' >/dev/null 2>&1; then
    skipped="desktop"
    echo
    echo "The DSH desktop app seems to be open, so the desktop profile was left alone."
    echo "Quit the app fully, then run this again."
    continue
  fi
  echo
  echo "== DSH $profile profile"
  [ "$profile" = desktop ] && echo "(The DSH desktop app must be fully closed while this runs.)"
  COLLECTIVE_PROFILE="$profile" bash "$dir/add-to-web.sh"
  added="$added $profile"
done

echo
if [ -z "$added" ] && [ -z "$skipped" ]; then
  echo "No DSH profile was found in $home/profiles."
  echo "Start DSH once first: run 'dsh web' (browser), or open the DSH desktop app and quit it. Then run this again."
  exit 1
fi
[ -n "$added" ] || exit 1
echo "Done. The Collective was added to:$added"
case " $added " in *" web "*) echo "  web: restart DSH with 'dsh web', then open the link it prints." ;; esac
case " $added " in *" desktop "*) echo "  desktop: open the DSH desktop app." ;; esac
echo "Then click The Collective in the sidebar."
