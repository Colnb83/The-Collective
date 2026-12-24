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
# Where it goes: COLLECTIVE_DIR as it would be typed. Spaces round it are dropped, blank counts as not set, a leading ~
# is your home folder (in quotes the shell leaves a ~ alone, and it must never become a folder called ~), and the result
# is a full path.
dir="${COLLECTIVE_DIR:-}"
dir="${dir#"${dir%%[![:space:]]*}"}"; dir="${dir%"${dir##*[![:space:]]}"}"
[ -n "$dir" ] || dir="$HOME/the-collective"
case "$dir" in "~") dir="$HOME" ;; "~/"*) dir="$HOME/${dir#"~/"}" ;; esac
case "$dir" in /*) ;; *) dir="$PWD/$dir" ;; esac
case "$dir" in *[!/]*) dir="${dir%"${dir##*[!/]}"}" ;; esac # no / at the end: names are made from it below

for tool in git node; do
  command -v "$tool" >/dev/null || { echo "$tool is needed but was not found. Install it, then run this again."; exit 1; }
done

# 1. Get the code, or update it. A copy is a folder with git's own .git in it (a file, in a git worktree) and
# add-to-web.sh beside it; the folder may be reached through a link. Anything else that is there is never written to.
if [ -e "$dir/.git" ] && [ -f "$dir/add-to-web.sh" ] && git -C "$dir" rev-parse --git-dir >/dev/null 2>&1; then
  echo "Updating The Collective in $dir"
  if [ -n "$(git -C "$dir" status --porcelain --untracked-files=no)" ]; then
    echo "$dir has files you changed, so it was not updated. Keep or undo those changes, then run this again. Nothing else was changed."
    exit 1
  fi
  git -C "$dir" checkout --quiet main 2>/dev/null || true
  git -C "$dir" pull --ff-only --quiet origin main || { echo "Could not update $dir from GitHub (no connection, or it has commits of its own). Nothing else was changed."; exit 1; }
elif [ -L "$dir" ] && [ ! -e "$dir" ]; then
  echo "$dir is a link to a folder that is gone ($(readlink "$dir")). Delete the link, or set COLLECTIVE_DIR to another folder. Nothing was changed."
  exit 1
elif [ -e "$dir" ]; then
  echo "$dir already exists and is not a copy of The Collective. Move it away, or set COLLECTIVE_DIR to another folder. Nothing was changed."
  exit 1
else
  # Downloaded beside where it goes and moved there in one step: a download that stops half-way leaves nothing at $dir.
  echo "Downloading The Collective to $dir"
  mkdir -p "$(dirname "$dir")"
  fresh="$dir.download.$$"
  if [ -e "$fresh" ] || [ -L "$fresh" ]; then echo "$fresh is in the way. Move it away, then run this again. Nothing was changed."; exit 1; fi
  trap 'rm -rf "$fresh"' EXIT
  git clone --quiet "$repo" "$fresh" || { echo "Could not download The Collective (no connection?). Nothing was changed."; exit 1; }
  # Never over something that appeared meanwhile.
  if [ -e "$dir" ] || [ -L "$dir" ] || ! mv "$fresh" "$dir"; then
    echo "$dir appeared while The Collective was being downloaded, so it was left alone. Run this again. Nothing was changed."
    exit 1
  fi
  trap - EXIT
fi

# 2. Add it to each DSH profile that exists. Where DSH keeps them is worked out in one place, add-to-web.sh.
home="$(bash "$dir/add-to-web.sh" --home)"
added=""; skipped=""; failed=""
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
  # One profile that cannot be changed (add-to-web.sh says why, and leaves it as it was) must not stop the other.
  if COLLECTIVE_PROFILE="$profile" bash "$dir/add-to-web.sh"; then added="$added $profile"; else failed="$failed $profile"; fi
done

echo
if [ -z "$added" ] && [ -z "$skipped" ] && [ -z "$failed" ]; then
  echo "No DSH profile was found in $home/profiles."
  echo "Start DSH once first: run 'dsh web' (browser), or open the DSH desktop app and quit it. Then run this again."
  exit 1
fi
[ -z "$failed" ] || echo "The Collective was not added to:$failed. The reason is above, and that profile is as it was."
[ -n "$added" ] || exit 1
echo "Done. The Collective was added to:$added"
case " $added " in *" web "*) echo "  web: restart DSH with 'dsh web', then open the link it prints." ;; esac
case " $added " in *" desktop "*) echo "  desktop: open the DSH desktop app." ;; esac
echo "Then click The Collective in the sidebar."
[ -z "$failed" ] || exit 1
