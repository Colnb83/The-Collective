# Installing The Collective: instructions for an AI agent

You are installing **The Collective**, an add-on for DSH (DeepSeek Harness), on the user's computer. Follow these steps in order. Run each command, read its output, and stop and tell the user if a step fails in a way not covered below. Do not change anything outside the paths named here.

## 1. Check what is there

Run:

    dsh --version
    node --version
    git --version
    ls "${DSH_HOME:-$HOME/.dsh}/profiles"

- `dsh` must be 0.2 or newer (0.3 works). If `dsh` is missing but the user has the **DSH desktop app**, that is fine: go on.
- `node` must be 22 or newer. If it is older, tell the user and stop. DSH 0.3 itself asks for 24.22.3 or newer: if `dsh --version` shows 0.3 and `node` is older than that, tell the user to update Node before going on.
- The profiles folder must contain `web` (DSH in a browser) and/or `desktop` (the DSH desktop app). If it has neither:
  - for the browser version, run `dsh web` once, wait for it to print a link, then stop it with Ctrl+C;
  - for the desktop app, ask the user to open the app once and then quit it fully.

  Then check again.

On Windows, do all of this inside WSL.

## 2. If the desktop app is used, make sure it is closed

The desktop profile can only be changed while the app is fully closed. Ask the user to quit it, including from the tray or menu bar, and confirm before going on.

## 3. Install

Run:

    curl -fsSL https://raw.githubusercontent.com/Colnb83/The-Collective/main/install.sh | bash

This does three things:
1. It downloads The Collective to `~/the-collective`, or updates it if it is already there.
2. It adds The Collective to every DSH profile it finds, `web` and `desktop`. For each one it changes one file (`package.json`, with a backup next to it as `package.json.bak-crew`) and makes one link.
3. It ends with `Done. The Collective was added to: ...`.

It is safe to run again.

## 4. Start it and check

- **Browser version:** run `dsh web` and open the link it prints.
- **Desktop app:** open the app.

**The Collective** now appears in the left sidebar. Click it. An empty Collective page means it worked.

## If something goes wrong

| What you see | What to do |
|---|---|
| `No DSH web profile at ...` or `No DSH desktop profile at ...` | Do the "neither" part of step 1, then run the install again. |
| `The DSH desktop app seems to be open` | Quit the app fully, then run the install again. |
| `... already exists and is not a copy of The Collective` | Ask the user what that folder is. Do not delete it. To install somewhere else, put `COLLECTIVE_DIR=/other/folder` before `bash` in the install command. |
| `Could not update ...` | The user has changed files in `~/the-collective`. Ask them before touching it. |
| `... is a real folder, not a link` | A folder named `dsh-crew` is already in the profile. Ask the user before moving it. |
| The Collective is not in the sidebar | DSH was not restarted. Stop it fully and start it again. |
| `error: --profile <name> is required` | That is DSH 0.3. Start it with `dsh web`, not plain `dsh`. |

## Afterwards

- **To update:** stop DSH first (DSH 0.3 reloads add-ons as soon as their files change, which would cut off agents that are working), then run the same install command again, then start DSH.
- **To remove:** run `~/the-collective/add-to-web.sh --remove` for the browser version. For the desktop app (closed), run `COLLECTIVE_PROFILE=desktop ~/the-collective/add-to-web.sh --remove`. The user's collectives and tasks are kept in `~/.dsh/state/crew` and are not deleted.
- **Optional:** agents can run on DSH itself. They can also run on `claude`, `kimi`, `grok`, `codex` or `agy` if those command-line tools are installed and signed in. The README in `~/the-collective` explains the first steps: add agents, then give one a task.
