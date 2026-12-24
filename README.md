# The Collective

An add-on for DeepSeek Harness (DSH) that gives it a team of agents, the way Paperclip has one. You stay in DSH; **The Collective** appears in its sidebar.

Agents can run on **any model your DSH knows** (local models included), or on the Claude, Codex, Kimi, Grok or Google Antigravity (`agy`) command-line tools. You can mix them in one collective.

- **Say it or type it.** One line on every screen takes an order in plain words, typed or spoken: "tell Tester to run the tests again", "open inbox", "stop everything". It shows what it will do before it does it.
- **Simple or full.** A simple view with a few screens and tips for people new to this, and a full view with every screen, every setting and keyboard shortcuts.
- **Org chart.** Named agents, each with a role, a boss, what it runs on, standing instructions and an optional monthly budget.
- **Tasks with threads.** Give a task to an agent and it starts right away. Everything said about the task stays on its thread.
- **Delegation.** An agent hands subtasks to the agents that report to it, and is woken when they finish. Results travel back up the chart.
- **Talk to agents.** Comment on a task and the agent is woken with what you wrote, in the same session, so it remembers.
- **Inbox.** What needs you: questions from agents, work ready to check, stuck tasks, paused agents.
- **Goals and projects.** Say what you are trying to achieve; agents are told the goal behind each task.
- **Routines.** The same task given to an agent on a schedule.
- **Costs and budgets.** Spend per agent this month; an agent that reaches its budget is paused.
- **Collectives.** Separate teams, tasks and goals, with a switcher.
- **Live runs.** Every run of every agent, as a tree, with live activity and a Stop button.
- **The Collective.** The whole collective as a live picture: who reports to whom, and who is working right now.
- **Large collectives stay quick.** Looking at the page does not rebuild every task when nothing has changed.
- **DSH 0.3.** It works on DSH 0.3 as well as 0.2.
- **Switch after this run.** From the Agents page (**Org** in the full view) you can move an agent to another model. A busy agent finishes its current run first, and you can cancel the switch while it waits.
- **Health drawer.** Press **Health** at the top to see stalled workers, failed runs and why, spend, paperwork and who is on each tool, over the last hour, day or week. Copy a summary, download a report, or back up the board there. See [Check its health](#6-check-its-health).
- **Usage-limit notice.** When a tool has hit its usage limit, the page names it, with a button that opens the Agents page showing only the agents on that tool, so you can move them to another in one go.
- **Copies and disk.** See how much disk the task copies use, and clear idle build folders. A task that is still running, or was built in the last 10 minutes, is left alone.

## What it looks like

**Video: eighteen agents, twelve working at once**

[![The live map with 12 of 18 agents working](docs/screenshots/live-map-video.png)](docs/live-map.mp4)

Click the picture to play it (one minute, about three times real speed). An 18-agent collective audits this very project: the chief hands the job to three leads, the leads hand it to their teams, and within 45 seconds twelve agents on five different models are working side by side, with the rest waiting their turn.

The pictures below show a small demo collective. There are nine looks, chosen in **Settings**.

Right under **Look** in Settings there is a second choice, **Layout**, with two buttons: **Original** and **New**. It is on Original unless you turn it on, and on Original the page is exactly as in these pictures. New gives bigger text and buttons, puts what needs you first on Home, and keeps one main button on each card. It works with all nine looks, and you can switch back at any time.

**Ice look**

![Home, Ice look](docs/screenshots/ice-home.png)

![The live map, Ice look](docs/screenshots/ice-map.png)

![Tasks, Ice look](docs/screenshots/ice-tasks.png)

**Plain look** (follows your DSH colours; here with DSH in its dark theme)

![Home, plain look](docs/screenshots/plain-home.png)

![The live map, plain look](docs/screenshots/plain-map.png)

![Tasks, plain look](docs/screenshots/plain-tasks.png)

**The other looks**

| | |
|---|---|
| **Borg**, the dark green original<br>![Borg](docs/screenshots/borg.png) | **Amber**, an old amber terminal<br>![Amber](docs/screenshots/amber.png) |
| **Red alert**<br>![Red alert](docs/screenshots/alert.png) | **Neon**, purple night with pink lights<br>![Neon](docs/screenshots/neon.png) |
| **Midnight**, dark and calm with ordinary lettering<br>![Midnight](docs/screenshots/midnight.png) | **Paper**, light and warm<br>![Paper](docs/screenshots/paper.png) |
| **High contrast**, for the easiest reading<br>![High contrast](docs/screenshots/contrast.png) | Pick one in **Settings**<br>![The look picker](docs/screenshots/settings-looks.png) |

## What you need

- DSH installed and working (`dsh` 0.2 or newer; 0.3 works too), with at least one model set up.
- Node 22 or newer (DSH already needs it; DSH 0.3 asks for 24.22.3 or newer), plus `git` and `bash`. Linux and macOS; on Windows use WSL.
- DSH must have been started once, so that its profile exists: `web` for `dsh web`, `desktop` for the DSH desktop app. The Collective installs into whichever of the two you have.
- To install: a connection to github.com. For voice also `npm`, and connections to registry.npmjs.org and huggingface.co.
- Optional: the `claude`, `kimi`, `grok`, `codex` or `agy` command-line tools, signed in, if you want agents to run on those. Without them, agents can run on DSH itself.
- Optional: a microphone, for voice. See "Voice" below.

It is built to run on an ordinary computer. The page is plain HTML and CSS with light animation that pauses when you are not looking at it, and voice uses a small speech model that runs on a normal processor, with no graphics card.

## Install

If you have never started DSH, start it once and close it again: run `dsh web` (in DSH 0.3, plain `dsh` asks for a profile), or open the DSH desktop app and quit it. Then:

    curl -fsSL https://raw.githubusercontent.com/Colnb83/The-Collective/main/install.sh | bash

It downloads The Collective to `~/the-collective` and adds it to each DSH you have: the browser version (`dsh web`) and the desktop app. Quit the desktop app before you run it. Then start DSH again (`dsh web`, or open the app). **The Collective** is now in the sidebar.

Want an AI agent to do it for you? Give it [INSTALL-FOR-AI.md](INSTALL-FOR-AI.md).

The same, step by step: `git clone https://github.com/Colnb83/The-Collective.git ~/the-collective`, then `~/the-collective/add-to-web.sh` (for the desktop app: `COLLECTIVE_PROFILE=desktop ~/the-collective/add-to-web.sh`).

To see what the installer would do without changing anything, run `~/the-collective/add-to-web.sh --check`. It prints **This would change one file and make one link. Nothing has been changed.**, then the file it would change, the link it would make and where the backup would go, and finally says to run it again without `--check` to go ahead. It writes nothing, makes no backup or link, and downloads nothing. A normal install prints the same plan first and does not ask you to answer anything. If the `node` found on your path is older than version 22, the installer prints a note saying so and carries on rather than stopping. Removal with `--remove` works exactly as before.

The script adds the add-on to your normal DSH profile (`~/.dsh/profiles/web`) and keeps a backup of the file it changes next to it (`package.json.bak-crew`). To take it out again:

    ~/the-collective/add-to-web.sh --remove

To update later: stop DSH, run the install command again (or `cd ~/the-collective && git pull`), then start DSH. On DSH 0.3, stop it first: it reloads add-ons as soon as their files change, which would cut off agents that are working. If the Collective page is open while you update, a notice says **The Collective has been updated** and asks you to copy anything you are typing before you restart DSH. **Reload** reloads the page; **Not now** puts the notice away for that update only, so the next update appears again, and nothing reloads by itself. Your agents and tasks are kept. The notice cannot stop DSH closing its panel when you restart, and the version that first brings the notice cannot warn about its own installation, so that first time you may still have to open the page again from the sidebar.

## Finding your way around

The page is called **the Collective**, and it looks the part: dark green, square, and alive when your agents are working.

**Home** is the first screen. It has one big box: say or type what you want done and press Enter. Under it is what needs you, who is working right now, and what just finished. If you have no agents yet, Home walks you through the three steps to get going.

**Simple and full view.** The first time, Home asks how much you want to see.

- *Simple* shows five screens (Home, Needs you, Work, Team, Build collective), explains each one, and tucks the less common settings away.
- *Full* shows everything: Inbox, Tasks, Collective, Org, Goals, Routines, Runs and the Builder, with every setting.

Switch any time with **Show more / Show less** at the bottom of the list on the left, or under **Settings**.

**The command line.** Every screen has a line at the top (on Home it is the big box). Type or say what you want. It shows what it will do, and nothing happens until you press Enter:

| You say or type | What happens |
| --- | --- |
| `open inbox`, `show tasks`, `go to the team` | Opens that screen. |
| `tell Tester to run every test again` | Gives that agent the task. `task for Tester: …` and `Tester, …` work too. |
| anything else | Becomes a task for the top agent, who hands it down the team. |
| `open T-3`, `accept T-3` | Opens that task, or marks it as done. |
| `find the python decision`, `what did we decide about tests` | Searches past work. |
| `switch to Reverse Works` | Changes collective. |
| `pause work`, `pause everything`, `stop work`, `stop everything` | Stops every running agent in this collective and holds its waiting tasks. |
| `resume work` | Asks before letting held work run again. Only work held by **Stop everything** or a pause you made can start; a task you stopped on its own stays stopped. |
| `new task`, `new agent`, `new goal`, `new collective` | Starts one. |
| `simple view`, `full view`, `help` | Shows less, more, or this list. |

**Stop or pause at once.** Type `pause` or `pause work` (or `pause everything`, `stop work`, `stop everything`) in the line at the top and press Enter, or say it to Hands-free: every running agent in the collective you are looking at stops and its waiting tasks are held at once. Nothing is deleted or added to your project. It acts only on that collective; switch to another first if that is the one you mean. In the Queen's chat on Home, `pause work` makes her say what she would do and wait for you; type `yes` to stop everything, or `cancel` or `no` to leave it as it is. These are exact short phrases: the page recognises them itself and no AI model is asked.

**Carry on.** Type `resume` or `resume work` to let the Queen answer again after a stop. If **Stop everything** held any work, she first says how many held tasks would start again and waits for your yes. Saying no leaves all of it held. Saying yes lets work held by **Stop everything** or by a pause you made start again; a task you stopped on its own, work held by a spending limit, or work stopped with all its attempts stays held until you say something on it. Saving the Queen's settings does not lift her stop either; only an explicit resume does.

**Keys** (when you are not typing in a box): `/` jumps to search on the tasks screen, `1`–`9` switch screen, `n` starts a new task, `m` starts or stops the microphone, `?` shows help, `Esc` closes or leaves a text box.

**Settings** (top right) are kept in your browser: simple or full view, the look (Ice, which it starts with, Borg, Amber, Red alert, Neon, Midnight, Paper, High contrast, or Plain, which follows your DSH colours), movement on or off, and spoken updates.

## Voice

Every box you can type in has a microphone button. Press it, talk, and it stops by itself when you go quiet. What you said appears as text for you to check before anything is sent.

Voice works in one of two ways:

- **On this computer (recommended).** Run this once, then restart DSH:

      ~/the-collective/add-voice.sh

  It installs two small models into `~/the-collective/voice/` (a one-time download of about 600 MB in all: the speech library, about 250 MB, and the two models, about 350 MB; about 350 MB in all with `--no-speak`): one that listens and one that speaks. Your voice is turned into words on your own machine by an ordinary processor; nothing is sent anywhere. `~/the-collective/add-voice.sh --remove` takes it out again.
- **The browser's own voice typing.** If you have not run the script and your browser has voice typing built in (Chrome does), that is used instead. Be aware that the browser may send what you say to its maker.

The microphone only works when DSH is open on the same computer (`127.0.0.1` or `localhost`) or over https; browsers do not allow it otherwise.

### Hearing it talk back

The page can also read things out to you:

- **Listen.** Every message in a task has a **Listen** button that reads it out loud. Press it again to stop.
- **Spoken updates** (off by default, under Settings) make the page say out loud when an agent has a question or work is ready for you.

**Settings → Voice output** has three choices: *Off* (the page never talks), *Listen buttons* (the default) and *Buttons and spoken updates*.

Both models are downloaded from one fixed, tested version, so a later change to a model's page cannot reach your install.

If you ran `add-voice.sh`, the voice is made on this computer by a small speaking model (about 250 MB on disk, about 600 MB of memory while it talks, no graphics card needed), and nothing is sent anywhere. On four processor cores it makes five seconds of speech in about one second. It unloads itself after ten minutes of silence. Without the script, the browser's built-in voice is used.

`~/the-collective/add-voice.sh --no-speak` installs only the listening half. There are ten voices, five women (`F1` to `F5`) and five men (`M1` to `M5`). It starts on `M5`. Pick your own under **Settings → Voice output**; pressing a voice plays a sample. `CREW_SPEAK_SPEED`, set before starting DSH, changes how fast it talks (1 is normal).

## The quick way: the Collective Builder

**The Collective → Build collective** (called **Builder** in the full view). Say what the collective should do (or pick an example, such as "Reverse Works", a collective that takes software apart and rebuilds it) and press **Start**. It asks you a few questions, one at a time: what the collective is for, its goals, how it should be organised, anything that should repeat. You can answer by voice. Then it shows a plan: the agents and who reports to whom, goals, projects, routines and first tasks.

The builder makes a collective run as a **chain of command**: a Commander at the top, Captains over groups of departments, Sergeants leading each department, Specialists doing the hands-on work, and Privates helping a specialist. Testing gets the most hands.

**What each rank runs on** is a table on the same page (under **More choices** in the simple view), and it is your choice: for example a free local model for privates and specialists, something stronger for sergeants and captains, and your best model for the commander. A rank you leave alone uses your DSH default. The plan shows what every agent will run on before you create anything.

- Ask for changes in the chat until the plan is right.
- **Create this collective** makes it as a new collective. Nothing is created before you press it.
- Routines are created switched off, so nothing runs on a schedule until you turn it on.
- First tasks are only given out if you tick the box, because that starts the agents working.
- **Start over** throws the conversation away.

## First steps

These use the full view (press **Show more** at the bottom left if you only see five screens).

### 1. Add your agents

**The Collective → Org → Add agent.** Fill in:

| Field | What to put |
| --- | --- |
| Name | What you will call it, for example `Builder`. |
| Role | A few words on what it is for. |
| Reports to | You, or another agent. This is what builds the hierarchy: an agent can hand work to the agents that report to it. |
| Runs on | `claude`, `kimi`, `grok`, `codex` (OpenAI Codex), `agy` (Google Antigravity: Gemini models, and Claude models on Google's allowance), `cursor-agent`, `hermes`, or `dsh` (DSH itself, on any of its models). A session can add another command-line tool with the `runner_add` tool. **If you leave this at "nothing", tasks will not start the agent by themselves.** |
| Model | For `dsh`: pick from the list of models your DSH knows, or leave it on your DSH default. For the others: the model name that tool expects, or empty for its default. |
| What it may do without asking | The agent's access, chosen once by you and saved on the agent: **the tool's own default**, **routine work** (edits files and runs builds and tests in its own copy; the tool still refuses what it judges risky) or **full access** (everything, without asking). Only the levels a tool has are offered: Claude, Kimi and agy have them; tools that always run without asking say so instead. The team list shows each agent's choice. |
| Extra flags | Extra options for the command-line tool, for example permission flags. |
| Standing instructions | How this agent should always work. Added to every task it gets. |
| Rules from your corrections | When you correct an agent on a task it can suggest a rule for itself. It shows here for you to **Adopt** or **Turn down**; adopted rules are added to every run. Untick the box to stop an agent suggesting rules. |
| Token price | For `dsh` and `codex` agents: what its model costs per million input, cached input and output tokens. Leave empty for a free local model. |
| Monthly budget | In dollars. When the agent's spend this month reaches it, the agent is paused. |

In Simple view, the same form asks everyday questions: **What is this agent for?**, **Who does it answer to?**, **Which tool should it use?**, **Which model? (optional)** and **Extra options for the tool**. When a screen is empty, it names the screen you are actually looking at, and a failure reason ends with **Then press Try again** when that button is there. These are only words: nothing you saved changes and every choice stays where it was.

A simple start: one manager that reports to you, and one or two workers that report to the manager.

### 2. Give one a task

**The Collective → Tasks → New task.** Write a title and the details, and choose who gets it. The agent starts straight away.

Click the task to see its thread: what the agent did, what it said, and any subtasks it handed out.

Every task has a **What now?** strip directly under its title, in both simple and full views. It says where the task stands and who must act. Its buttons let you give the task to someone, stop the work, accept it as done, start it again, or reply to the agent. **Cancel this task** asks you first, and cancelling also stops work on its parts. On a task stuck after a failed run, the first button is **Try again**, with the reason above it, and the agent's settings and what the tool said just below.

- **Comment** on the thread to steer it. The agent is woken with your comment.
- **Accept as done** when you are happy with work that is "in review".
- A comment on a finished task opens it again. A comment on a task that is in review or blocked sends it back to the agent.
- **Add a note** leaves your words on the task without waking anyone: the task stays where it is, and the agent reads the note the next time it works on it.

### 3. Keep an eye on the Inbox

**The Collective → Inbox** lists what is waiting for you:

- a question from an agent — **Approve** or **Deny**, with a note if you like
- work ready for you to check
- tasks that are stuck, and why
- agents that are paused

The **Needs you** number counts only work that is yours to act on. A stuck piece of work that its boss is already handling no longer adds to the number or appears in the main **Stuck** list; it sits under **Being handled by their boss** instead, still one press from opening. It still counts as needing you when its parent task is closed, or when its boss is paused, missing or unable to run. Home, the Inbox and notifications all use this same rule.

**Running cheaper, learned from a real audit.** A collective's agents re-read their whole conversation on every turn, so three things keep the bill down, each one a setting on the collective:
- **A long conversation starts fresh.** After 10 runs, or 40 million tokens read, on one task, an agent's next run starts a fresh conversation. Its brief carries the task's whole thread, so nothing is lost (`freshAfterRuns`; 0 turns it off).
- **A boss is woken once for several hand-ins.** While its other parts are still working, hand-ins are gathered for up to 10 minutes (`gatherMinutes`; 0 turns it off). A stuck part, or the last part finishing, wakes it at once.
- **Fewer agents in DeepSeek's double-price hours**, if you choose (`peakMaxRunning`): 01:00-04:00 and 06:00-10:00 UTC, Monday to Friday. Off unless you set it.

Claude reports the cost of its whole conversation so far on every run. Each run is now charged only what it added, and runs saved before this are corrected when they load.

A stuck or finished task that waits on something you cannot do yet (a machine test, say) can be **set aside until you are ready**. It leaves the inbox and the count and goes into a folded list at the bottom. Nothing wakes it while it is there: not an agent's comment, not a part finishing, not a routine. **Bring back** returns it to the inbox without starting anything, and a comment from you brings it back and wakes its agent.

Work that is ready to check now shows as a card: the task, the agent, and **Tester says:** followed by the agent's latest words, cut to a few lines; **Show all of it** opens the rest on the task. **Accept** marks it done, **Send back…** opens a one-line box for what is wrong (the agent is woken with what you write), and **Open** shows the whole task. A stuck task gets the same kind of card, with the reason it stopped and a box to reply. Home shows the same cards. Accepting is one task at a time; nothing is accepted for you.

Open a task that is ready to check and its agent's newest words appear in full straight under **What now?**, headed **Tester says** and showing how long ago they were written; this can be a progress note, not the final answer. A stuck task shows **Why the task stopped** with the reason, or the agent's newest words if there is no reason. Nothing appears while the agent is working, or when the work failed and the existing help and **Try again** already explain what to do. Messages over 1,500 characters show only the start, with **Show the rest** to read everything and **Show less** to shorten it again; **Show all of it** on an Inbox card opens the task with the whole message showing. The message also stays in its place in the conversation below.

### 4. Watch the work live

**The Collective → Runs** shows every run as a tree: which session or agent started which. Click one for its live activity. **Stop** ends it and anything it started.

### Finding earlier work

The **Tasks** screen has a search box at the top: type a few words and it lists the tasks and goals where they appear, quoting the place and saying who wrote it. It reads the task itself, every message on it, and the questions agents asked you with your answers. You can also say or type `find …` on the command line.

Agents can search too, with `crew search "words"`, so they can check whether something was already done or decided before starting again. A DSH session has the same thing as the `task_search` tool.

It is plain word matching, ranked so that rarer words count for more: no model is used and nothing leaves the computer. It finds the words you type, not other words that mean the same, so if nothing comes up, try different words. (The ranking idea comes from [dsh-docindex-lite](https://github.com/benjiyaya/dsh-docindex-lite).)

### 5. Or watch the Collective

The **Collective** screen (called **Team** in the simple view) draws the collective as a live map. Each agent is a node joined to its boss. An agent that is working lights up and spins, the line to its boss flows, and what it is doing shows under its name. Click an agent to open it on the Org page; the list on the right shows what every working agent is doing as it happens; click a line to open its task.

A team of more than 24 agents opens folded down to the top agent and its leads. Each lead carries a count of the agents under it, and says how many of them are working or stuck; press the count to open that branch, or use **Open all** and **Fold all**. Zoom with the mouse wheel or the **+** and **−** buttons, drag the map to move it, and press **Fit** to see it all again. An agent that is stuck is drawn with a broken red outline.

Every list where you pick an agent for a task follows the chain of command: the top agent first, then each lead followed by its own agents. Removing an agent asks first.

### 6. Check its health

Press **Health** at the top of the page. Only you can see it; an agent is refused.

- **1h / 24h / 7d** chooses how far back the figures look. Your choice is remembered in this browser for each collective, and so is the filter you last used on the Tasks screen.
- **Stalled workers** lists every run that has been at work for 90 minutes or more, or silent for 30 minutes or more. Press one to open its task. It is only a warning: nothing is stopped.
- **Paperwork** compares finished, stuck, cancelled and handed-in tasks that only changed notes or tests with those that changed the product. Only tasks with a saved list of changed files are sorted. The drawer warns you when at least five tasks were sorted and more than 60% were paperwork.
- **Failed runs and cost** shows what failed and why (a usage limit, a sign-in, a full disk and so on), how many runs succeeded on each tool, and what was spent.
- **Copy summary** copies the figures as a few plain sentences. **Download health report** saves them as a JSON file.

The **Health** button carries a warning dot when a worker looks stalled, or when most of the last day's sorted work was paperwork.

The same summary in a terminal of your own, not an agent's:

    ~/the-collective/bin/collective health [--hours N] [--json]

`--hours` takes 1 to 168 (24 if left out). `--json` prints the whole answer on one line, for a script. It asks `http://127.0.0.1:3080`; set `CREW_URL` for another address. Set `CREW_COOKIE` to the cookie that signs you in, or, where DSH has no sign-in, to `crew_owner_token=` and the secret described under [Safety rails](#safety-rails).

**Move many agents at once.** When a tool hits its limit, press **Show … agents** in the notice, then use the switch control on the Agents page to move them to another tool or model. In a terminal:

    ~/the-collective/bin/collective switch-tool [--from <cli>] [--agents a,b] --to <cli> [--model <m>] [--dry-run] [--json]

Say which agents with `--from`, `--agents` or both. `--dry-run` only says who would move. Idle agents switch at once; a busy one switches when its run ends. Scripts can use `POST /crew/api/agents/switch-tool`, for the owner only, with `fromCli` and/or `names`, then `cli` and optionally `model`, `extraArgs` and `dryRun`. It answers with `switched`, `pending` and `skipped`.

#### Health figures for scripts

`GET /crew/api/health?c=<collective>&hours=<1 to 168>` needs your sign-in and the header `x-crew-request: 1`. Without `c` it answers for Main. A number of hours outside the range is moved to the nearest end; anything else means 24.

| Field | What it holds |
| --- | --- |
| `tasksByStatus` | Number of tasks in each status: `todo`, `in_progress`, `in_review`, `blocked`, `done`, `cancelled`. |
| `running`, `maxRunning` | Runs going now, and the most allowed at once. |
| `queued`, `blocked` | Tasks waiting for a place, and tasks that are stuck. |
| `toolLimits` | For each tool that hit a usage limit in the last two hours: `count`, `at` (the latest) and `message`. |
| `stateFiles` | Size in bytes of `board.json` and `workers.json`. |
| `uptimeSeconds` | How long DSH has been running. |
| `recent24h` | Runs that ended in the window: `windowMs`, `runs`, `done`, `failed`, `stopped`, `costUsd`, `byReason` (failures counted by reason) and `byTool` (the same figures for each tool, without `windowMs`). |
| `stalled` | Each stalled run: `member`, `taskId` (left out when it has no task), `runMinutes` and `quietMinutes`. |
| `workHealth` | `stalled` again, and `workRatio24h`: tasks last changed in the window, as `total`, `done`, `cancelled`, `blocked`, `inReview`, `docOrTestOnly` and `productCode`. |
| `teamBalance` | `byTool`, the agents on each tool as `total`, `active`, `idle`, `paused` and `pendingSwitch`; and `pendingSwitches` in all. |
| `activeCopies` | Tasks that have a copy of their project on record. |
| `backups` | `count`, and `newestAt` (`null` when there are none). |

`recent24h` and `workRatio24h` keep their names whatever `hours` you ask for; the other fields do not depend on it. The reasons in `byReason` are `disk`, `sign-in`, `limit`, `session`, `not-found`, `model`, `connection`, `unknown` and `other`. `GET /crew/api/health/export` sends the same fields as a file, plus `exportedAt` and `company`.

## Using it from a normal DSH session

You do not have to use the Collective page. In any DSH session just say what you want in plain words. The examples below use a collective called "Reverse Works" with a Manager and specialists under it; swap in your own collective and agent names.

**Start a job for a collective**

> Switch to the Reverse Works collective, then give the Manager a task: reverse-engineer and rebuild the program in /path/to/program, rebuilt in Python. Tell me when it is done.

The session switches collective, creates the task, and the Manager starts straight away and hands work down to its team. The session is told when the task is finished, in review or stuck, and passes that on to you.

- A session starts in the collective called "Main". Name the collective first, or the task lands in Main.
- Once switched, the session stays on that collective, also after DSH is restarted. A new session starts in Main again.

**Lock a session to one collective**

A session you start from DSH's own "New Session" button knows nothing about your collectives, so it works in Main until told otherwise. If the session is going to work for one collective for a long time, lock it there with your first message:

> Lock this session to the Reverse Works collective. Then tell me which collective you are in and whether it is locked.

It should answer that it is in Reverse Works and locked. From then on:

- every task, goal and worker the session makes or changes belongs to Reverse Works
- if the session tries to switch to another collective, the switch is refused and nothing is changed
- the lock is kept when DSH restarts

You can do it in one go with the first order:

> Lock this session to the Reverse Works collective, then give the Manager a task: rebuild the program in /path/to/program in Python. Tell me when it is done.

Other things you can say:

| Say | What happens |
|---|---|
| *Which collective is this session in?* | It tells you the collective and whether it is locked. Nothing changes. Worth asking before a big order in an old session. |
| *Lock this session to where it is now.* | Locks it to the collective it is already in. |
| *Unlock this session.* | Lifts the lock. The session stays where it is until you tell it to switch. |
| *Unlock this session and switch to Main.* | Lifts the lock and moves it. |

The lock is there to stop mistakes: a session drifting into the wrong collective and changing the wrong board. It is not a security wall. The session is told to unlock only when you ask, but a model that ignores that could unlock itself.

**Tie the job to a goal**

> In Reverse Works, give the Dissector a task for the goal "Dissect software": take apart the installer in /path/to/installer and write up how it works.

The agent is told the goal behind the task, and the task counts towards that goal on the Goals page.

**Check on progress**

> What is the team working on in Reverse Works right now?

> Show me the thread on task T-3.

**Steer a task that is running**

> Add a comment on T-3: skip the installer, only do the main program.

The agent on that task is woken with your comment and carries on from where it was.

**Accept or send back finished work**

> Mark T-3 as done.

> T-3 is not right: the rebuilt program does not start. Put it back in progress and tell the Rebuilder.

**Quick one-off helpers, no collective needed**

> Start a Kimi worker to review this file and tell me what it finds.

> Start three workers, one per folder in /path/to/project, each to list what is in its folder, and wait for all of them.

These are not tasks on the board; they are single runs that show under your session on the Runs page.

**See what there is**

> Which collectives, goals and agents do I have?

The session has these tools:

| Tool | Does |
| --- | --- |
| `task_create`, `task_update`, `task_get`, `task_list` | Put work on the board for the team, comment on it, follow it. The session is told when a task it created is finished, in review or blocked. |
| `worker_start`, `worker_wait`, `worker_output`, `worker_stop`, `worker_list` | Quick one-off workers without a task: a tool plus a prompt, or any shell command. |
| `goal_list`, `goal_create` | See and add goals. |
| `company_use` | Switch this session to another collective, or say which one it is in. The choice is remembered across restarts. Say "lock this session to Reverse Works" and it stays there until you say to unlock it. |

Whatever a session starts shows up on the Collective page under that session.

Adding agents, projects and routines is done on the Collective page.

### Hands-free

On Home, under the big box, press **Hands-free**. The page then keeps listening: say what you want done and it does it and answers out loud. When an agent asks you something it reads the question and you answer with "approve" or "deny" (anything you say after "deny" is passed on as your reason). "What needs me" gives a spoken report, and "stop listening" ends it. It needs voice input to be working, and it uses the voice you picked.

## Notifications

- **On this computer.** Settings → Notifications → On. When an agent has a question, work is ready for you or a task is stuck, and you are looking at something else, a notification pops up. The Collective page has to be open in a tab.
- **On your phone.** Settings → This collective → *Send a message to your phone*. Put in an address and one line is sent there each time something needs you. It works with the free [ntfy](https://ntfy.sh) app: make up a name that is hard to guess, enter `https://ntfy.sh/that-name`, subscribe to the same name in the app and press **Send a test**. The line holds the task title or the question and leaves your computer, so leave this empty for private work.

## While you were away

When you open a collective you have not looked at for twenty minutes or more, Home starts with a short note: how long you were gone, what was finished, what is ready for you to check, what is stuck, how many times the agents ran and what that cost. Press **Listen** to have it read out, and **Got it** to put it away.

## The Queen: one helper for all your collectives

**The Queen's box.** On the home page, the Queen is a DSH session in a box: press **Open the Queen** and you talk to her
exactly as you would to any DSH session, with DSH's own chat view. Her session works in her desk folder (by default
`queen-desk` inside The Collective's state folder; set `queenDesk` in the add-on's settings to use another). The first
time it is opened, the desk gets an `AGENTS.md` with her instructions; nothing already in the folder is overwritten. Keep
her rulebook and diary there, and add links to your projects inside it so she can read them. Every page opens the same
conversation; **Start a new conversation** begins another. Her list of what she did is folded to the newest few.

The first Queen is a chat helper for the whole hive: she can see what is happening across every collective and answer you in plain language, without you opening each task. She is not a team member, cannot be given a task as an assignee, and is not part of any chain of command. No agent reports to her.

Her tool and model start empty, and the away switch starts off. You decide which tool and model she uses and what prices to record; no tool, model or price is assumed.

You also choose **what she may do without asking**, the same three levels as any agent: her tool's own default, routine work, or full access. **Full access** is recommended for the Queen, so she can run your collectives from her chat the way you would; the page shows it selected until you save a choice. It applies whichever tool or model she runs on.

### She comes first

On a fresh hive, you must choose an actually available tool and model for the Queen before you can use any other page action or start a collective. Neither is chosen or assumed for you.

When you start a collective, its tool and model are filled in with your hive choices. Keep them with one click, or explicitly choose a different tool and model for that collective. The builder cannot be used to bypass this setup.

The existing team-building conversation is the Queen, shown under her own name, not Builder or a second assistant. It still asks questions, shows the team plan for you to change or approve, and creates nothing until you say so.

### Her instruction book

You can read and edit the Queen's full instruction book. Your changes are saved in full and used by the Queen and team-building chats, with no silent shortening. **Put back the original** restores the shipped text exactly.

The shipped `lib/queen-playbook.md` is a placeholder because the owner's original `QUEEN-PLAYBOOK.md` is absent. It must be replaced with the owner's original text; the placeholder is not that missing text.

### Ask what is going on

Type or speak in the Queen's chat on the page. For example:

> **What is happening?**
>
> Two agents are working in Reverse Works. T-12 is ready for you to check, and Main has nothing waiting.

> **Why is T-12 stuck?**
>
> Its tool could not start because it is not signed in. That is a set-up problem, not a problem with the work. You can sign in and try again.

> **What did you decide overnight?**
>
> I accepted a routine report on T-8 because your away setting allowed it. The morning list shows what was asked, what I answered, why, and how to undo it. T-11 is still waiting for your answer.

The Queen watches for five known set-up problems: a run fails immediately, a copy cannot be made, there is no free place, the tool is not found, or an agent is waiting for something under **Runs on**. She explains these set-up problems separately from problems with the work itself. When a run failed for one of these reasons, she can retry it once, never again and again. When a fixed problem has left a lead's task blocked, she can safely nudge that lead to look again. Before acting, she says what she is about to do.

### One continuing conversation

The Queen remembers the conversation you are having with her, one conversation for each tool and model you choose. When you ask her something next, she picks up where she left off instead of reading the whole hive again. She is told only what has changed since her last answer: tasks that opened, moved or closed, agents that started or stopped, and new morning notes. If nothing has changed, she is told exactly that. If your chosen tool cannot carry a conversation on, she simply starts again from the whole picture and says nothing about it.

Your earlier words and her answers stay in the chat. She begins from the whole picture again when you change the tool or model she uses, when your tool cannot carry a conversation on, or when you start a new conversation.

### Start a new conversation

Use **Start a new conversation** in her chat to begin again with a clean page in her memory. Your earlier chat stays where it is, and the next thing you say is answered from a fresh look at every collective. She adds a short note, "A new conversation started.", so you can see where the new conversation begins.

### Carry on after a stop

**Stop everything** holds every waiting task and stops every run. When you type `resume` or `resume work`, or use **Resume** on the page, the Queen first tells you how many held tasks would start again and asks you to say yes or no. Nothing starts until you say yes. Saying no leaves all of it held, and the Queen can answer you again. Saying yes lets work held by **Stop everything** or by a pause you made start again. A task you stopped on its own, work held by a spending limit, or work stopped with all its attempts stays held until you say something on it. Released work starts only as places come free, so some of it may wait for a free place.

### Choose what she may do while you are away

The switch **While I am away, decide for me** starts off. While it is off, the Queen changes nothing and leaves decisions for you. If you turn it on, choose one limit:

- **Nothing: keep everything for me.** She makes no decisions for you.
- **Accept routine reports.** She may accept ordinary progress reports.
- **Also answer questions that only ask whether to carry on.** She may accept routine reports and answer only these simple carry-on questions.

Anything outside your chosen limit waits for you. Only you can turn the switch on or change its limit; an agent cannot.

### Check the morning list

When there is anything to show, the morning list is the first thing on the page, newest first. Each decision says what was asked, what the Queen answered, why, and how to undo it. It also lists what is waiting that only you can do. Only you can clear the list. Every action the Queen takes is visible both on the task she touched and in this list: there are no hidden decisions. If a tool hits a usage limit, the morning list says so once, and nothing is changed for you.

### What she never does

Whatever limit you choose, the Queen never:

- does project work, changes project files, or runs project commands;
- acts outside your limits, widens them, or lets herself do more;
- spends above a budget or overrides one;
- deletes, drops, or merges work;
- publishes or pushes anything;
- hides a decision.

Her own controls give her no team pass and no way to merge, delete, change settings or run project commands. Her instructions also forbid project work. An external AI tool is not inside a universal file-system sandbox, however: choose a tool you trust to follow those instructions.

Designing a team from a project or its documents and clearing space are not included in this first version.

Your usual **stop everything** command stops every running agent, blocks Queen chats and builder runs, and prevents waiting attempts from starting. The Queen does not use a collective's place for a working agent. To let held work run again, type `resume` or `resume work`, or use **Resume**: she says how many held tasks would start and waits for your yes. Only work held by **Stop everything** or a pause you made is released; a single-task stop or work held by a spending limit stays held.

## Goals and projects

**The Collective → Goals → New goal.** A goal says what you are trying to achieve. A goal can sit under a bigger goal.

- When you create a task, choose a goal or project under **It is for**. The agent is then told why the task matters, all the way up the chain of goals.
- A **project** belongs to a goal and can have a folder. Tasks in the project run in that folder.
- The Goals page shows how many of each goal's tasks are done.

### Agents that work on the same files

By default every agent of a project works in the project's one folder, so two agents busy at the same time can overwrite each other. To stop that, tick **own copy per task** when you add a project (or press **Own copy per task** on an existing one). The folder has to be a git repository.

- Each task then gets its own copy of the folder, on its own git branch (`collective/T-3`). An agent sees only its own files until its work is merged.
- A subtask starts from its boss's copy and is merged back into it. The boss does that with `crew merge T-n` once the work has been handed in and checked. An agent cannot merge its own work: merging is the review.
- The top task is merged into the project itself by you: open the task and press **Merge into the project**.
- If two pieces of work changed the same lines, the merge is refused, nothing is changed, and you are told which files clash.
- Your project folder is never touched until you press Merge. If it has changes of your own that are not committed in the same files, you are asked to commit them first.

A big project can leave folders out of every copy, to save disk space: give the project a `leaveOut` list of top-level folder names through the projects API (for example `{"leaveOut": ["evidence"]}`). Each copy then starts without those folders. They are still in git, and every agent's brief tells it how to read them: `git show HEAD:<path>` for a file, or `git archive` to export one sub-folder into its scratch folder. Work merges back as usual, and the project keeps those folders whole. It uses git's sparse checkout, switched on with one plain setting, so the copy guard stays as strict as before.

The copies are kept in `~/.dsh/state/crew/…/copies/`. A copy is removed when its task is closed and everything in it has been merged; work added after a merge keeps the copy until it is merged too. If a closed task is reopened, its copy is made again from its merged work. The copy of a cancelled task is removed after a week. The branch always stays.

A copy belongs to the agent working in it, so its git set-up is not trusted: git hooks and helpers are switched off whenever The Collective runs git there, and a copy whose git set-up was changed beyond the basics is refused with a message saying what was changed.

On **New task** you can choose **Try with several agents** and tick two to four agents, or let the page suggest two ready ones. This needs a project set to **own copy per task**. Each agent uses its own run, so it may cost about that many times as much as giving the task to one agent, and more if an agent gives work to its own team; your existing budgets and limits apply to each attempt. Every attempt works in its own separate copy, so the project stays unchanged. The starting task shows **Compare attempts** side by side, with each attempt's state, latest words, time, cost and changed files. The time and cost include work the attempt gave to its own team. When every attempt and all the work it gave its team have finished, press **Keep this one** and confirm: that attempt is added to the project, and the others are cancelled and their copies removed. Their work stays saved separately in the project and is not added to your work. Nothing is ever chosen for you automatically, and **Stop all attempts** and **Drop all attempts** are there too.

You cannot accept an attempt on its own. Keeping it is what adds its work to the project. If an attempt could not start, the page shows why. After you keep one or drop them all, you cannot restart any of those attempts. Create a new task to do more work. **Stop all attempts** also stops work the attempt gave to its team. Typing or saying "stop everything" also prevents waiting attempts from starting.

An attempt that has finished waits for you. If you add a new task beneath it, that one attempt stops waiting, so when the new work is handed in the attempt's agent is woken to check it; the other attempts keep waiting. If you comment on a finished attempt whose agent cannot start yet (for example because it is paused, or has nothing set under "Runs on"), the attempt is not moved: it stays in review and can still be kept, and the task says what it is waiting for, in words such as "has not started on this yet" and "it starts on what you said as soon as it can". It moves back to work only once its agent really starts.

A group of attempts made by an older version of The Collective may have an attempt that finished but whose own copy was removed. When The Collective starts, or the group is opened again, the copy is made again from the attempt's work saved in the project folder, so you can still keep it without running it again; the task then says "Nothing was run and nothing was added to your project." If nothing can be kept, the page says truthfully which attempts finished and why there is nothing more to keep, for example that their work is already in your project, instead of saying that none finished.

### What changed

Every task with a folder has a **What changed** button: the list of files it touched, with the lines added and removed, and the before and after of each. For a task with its own copy this is exactly that task's work. For a shared folder it shows everything in the folder that is not committed yet, whoever changed it, and says so.

## Routines

**The Collective → Routines.** A routine gives the same task to an agent again and again:

- every so many minutes, or every day at a set time
- **Run now** makes one straight away
- **Turn off** pauses it without deleting it
- a round is skipped while the task from the last round is still being worked on

## Costs and budgets

- Claude reports its own cost, which is used as it is.
- For an agent that runs on `dsh` or `codex`, enter the **token price** of its model (dollars per million input, cached input and output tokens) and the cost of each run is worked out from the tokens it used. Leave the prices empty for a free local model.
- Kimi does not report tokens or cost, so its runs show no cost. Grok reports the tokens each run used but no cost.
- `agy` reports the tokens each run used but no cost: it draws on your Google Antigravity allowance, not a per-token bill. `agy usage` shows what is left this week and in the current five hours.
- Set a **monthly budget** on an agent and it is paused when it gets there. A run that goes over in the middle is stopped. The pause lifts by itself when a new month starts or you raise the budget. Resume does not lift a budget pause.
- Because Kimi, Grok and `agy` report no cost, a money budget cannot hold them. Set **Most runs in a month** on such an agent instead.
- **Settings → This collective** has a limit for the whole collective. When it is reached every agent waits and running work is stopped, until you raise it or the month ends.

## Cheap first, strong when needed

Most work does not need the strongest model you have. So you can write down a ladder of the tools and models you
already use, cheapest first, once for the whole hive. If you like, one collective can have its own different ladder.
The order is yours, because you know what each one costs you; higher steps usually cost more. Nothing is filled in
for you, and with no ladder every task runs exactly as it does now, on what its agent has under **Runs on**.

An empty collective ladder is a real choice, not a missing one: it switches escalation off for that collective while
the hive ladder stays exactly as it was. Choosing to use the hive ladder again puts escalation back on.

Each agent also has two places on that ladder: **Starts on** (the first step unless you choose another) and
**May go up to** (the top unless you cap it). A collective can have a cap too. A task never goes above the agent's
top or the collective's cap.

A task moves up one step, only for that agent and only on that task, when either:

- its work is sent back twice by you, by a session, or by the lead whose own task this one sits under; or
- two of its runs hand in an explicit "I cannot do this" answer. An agent does that with its own
  `crew outcome cannot-do` command, or `crew outcome failed` when the work broke in its hands. The answer is tied
  to that real run. Ordinary comments, reports and prose are never read as this answer, and a tool or agent that
  does not use the command has no such signal.

Send-backs count only when they come from you, from a session, or from the lead whose own task this one sits under
(its direct parent). A comment or status change from anyone else, including the Queen or another agent, counts
nothing. A task blocked by a recognised set-up problem does not count a send-back even when you reopen it: set-up
trouble is never treated as the work being too hard.

One step at a time. A move happens between runs, never in the middle of one. After a move the task starts clean:
the old conversation is forgotten, and the old tool's extra options are not passed on.

A run that simply fails for a reason the product does not recognise is not counted as "I cannot do this"; it says
so and waits for you. Only a clear answer handed in for a real run counts. The product does not guess it from
words.

Set-up trouble never moves a task up. If a tool is missing, a sign-in has run out, the saved session is gone,
the tool does not know the model, there is no free place, the project copy could not be made, the disk or a usage
limit is full, or the service cannot be reached, the task says so and waits for you; it does not quietly spend
more. The product also cannot read minds: an ordinary comment is not labelled "this is a send-back", and no
comment or report is read as "I cannot do this". Only the clear answer an agent hands in for its own real run
counts; a tool or agent that does not use the command has no signal. The note in `round-4/ESCALATION.md` says
exactly what can and cannot be told apart.

The task's history gets a plain line each time: "Moved from A to B because ...". The agent's page keeps a count of
the moves. Your budgets, spending limits and run limits are not changed by a move; every run is still checked
against them.

Giving a task to another agent clears any waiting move and starts the pending send-back and cannot-do counts again
for the new agent. The moves already written in the history and the earlier agent's move count stay as they are. A
signal from before the change cannot pair with one from after it, and the new agent's next run starts on that
agent's own **Starts on** step.

If the Queen is watching while you are away, she may make a move only when the away switch is on and the limit lets
her help with set-up. Otherwise she writes the move she would make in her morning list and waits for you. A move
the board has already made is not made or written up a second time.

Before a bulk start would begin two or more tasks above their first step, the page says in one line how many
agents that affects and which choices they start on, then asks once. The same check is on all three bulk starts:
Resume, creating several attempts at once, and the builder's first tasks. Each uses one `bulkApproval` token tied to
the exact batch; a direct "yes" that skips the one confirmation is refused, a matching token creates once, and a
changed batch needs a fresh confirmation. A builder plan made today always starts its first tasks on the first
step, so that route asks for no token until plans can carry a higher starting step. The builder plans this version makes do not give their first tasks a
higher starting step, so the builder route honestly asks for no token; the same check applies if a plan can start
higher.

When a task is closed, the agent goes back to its **Starts on** step for its next task.

## Your models

The first time you open The Collective, Home asks two questions: which AI tools you have (the ones found on this computer are ticked for you) and which of their models you want to use. For the second question each tool you ticked is asked, there and then, which models it has, so the choices are always today's; a tool that is not installed is not asked, and for one that cannot list its models you can type the names. Your answers become the list on the Models page. Nothing is assumed about what you have, and no agent is put on a model for you. You can run it again any time with **Walk me through it** on the Models page.

Home also offers **Set up or check my tools**, including after you skipped setup in Simple view. It reopens the same setup screen with the tools and models you saved still there. Opening it starts nothing and sends nothing; tools are checked only when you press **Check these tools**.

On that setup screen, **Check these tools** sends each tool you ticked one tiny request ("Reply with READY and nothing else.") and tells you which ones answered, which were not found on this computer, and which were found but did not answer. A tool that does not answer may need signing in or setting up: fix it and press **Check again**. This may use a small amount of your allowance, and it does not create an agent or a task. A tool that fails is not unticked and does not stop you carrying on; which tools to use stays your choice.

The **Models** page (full view) is your own notebook about the models you have. Nothing on it is filled in for
you, and nothing on it picks a model for an agent.

- **The models you have.** Add them yourself, or press the button that adds every model your agents already use.
  For each one you can write down a score (any measure you trust, the same for all), its prices per million
  tokens (fresh input, cached input, output) and a note.
- **Your ranking, by use.** Name the kinds of work you care about, such as planning, writing code or checking
  work, and put your models in your order for each. Smart, cheap and fast pull in different directions; how to
  weigh them is your call, so one model can be first for one use and last for another.

Where you pick what an agent runs on, your ranking is offered as a list to choose from, your figures for the
chosen model are shown, and a step-up list whose next step is no stronger by your own scores is pointed out.

## Collectives

The picker next to the page title switches collective; choose **New collective…** to add one. Each collective has its own agents, tasks, goals, routines and runs. Sessions start in "Main".

Each collective with work waiting also shows where it is waiting, in plain words such as **Reverse Works — 2 need you**. That number matches the collective's own Inbox, including questions an agent has asked you, and nothing is added when it is zero. An agent working in one collective never sees the counts for another.

**Delete collective** (next to the picker) removes the collective you are looking at, after asking once. Anything it has running is stopped. Its files are moved to `~/.dsh/state/crew/companies/.deleted/` rather than destroyed, so a mistake can be undone by hand. "Main" cannot be deleted.

**Save and share.** Settings → *Keep or share this collective* → **Save as a file** writes the team, its instructions, goals, projects and routines to one small file. **Load from a file** makes a new collective from such a file. The file holds no tasks, conversations, costs or folder names, so it is safe to pass on.

**Renaming an agent.** Change the name on the agent's page and save. Its tasks, costs, rules and the agents under it follow the new name.

**On a phone.** The page folds into one column on a narrow screen, with buttons big enough for a thumb. Home and the Inbox are the screens meant for it.

## Chain of command

Every collective works like a military chain of command, whether the builder made it or you did:

- Orders go down one level at a time and reports come back up one level at a time. An agent can give tasks only to the agents directly under it; the board refuses anything else. You, as owner, can give a task to anyone.
- An agent with a team splits the job and hands out every independent part at once, so the team works at the same time.
- Orders are written as MISSION, WHY, LIMITS and REPORT BACK. Reports come back as RESULT, DONE, PROBLEMS and NEXT.
- Only the top agent can put a question in your Inbox. Anyone lower sets its task to blocked with the question, and its commanding officer decides or passes it up.

Vary the models along a chain where you can. A boss checks its reports' work, and a model checking its own kind of work tends to miss the same mistakes it made. The Agents page marks every agent that runs on the same model as its boss; which model goes where stays your choice.

## What an agent can do while it works

Inside an agent's run these shell commands are available. Agents are told about them; you do not need to type them.

    crew comment "progress note"
    crew status done|in_review|blocked --note "why"
    crew task new --to Builder "title" --body "details"    # hand a subtask to a report
    crew task show T-3        crew tasks        crew goals
    crew ask "question for the owner"                      # shows in your Inbox
    crew run kimi "one-off helper task"                    # a helper under this run

For Claude agents the add-on allows the `crew` command by default. Without more, a Claude agent in the hive cannot edit files or run builds, because its tool would ask first and nobody is there to answer: choose **Routine work** or **Full access** under "What it may do without asking".

## Safety rails

- One run per task at a time, and at most 12 runs at once in a collective. Change that number under **Settings → This collective → Most agents working at once**; it applies straight away, and there is no upper limit, so the number is yours to choose. A task that finds every place taken waits its turn and starts by itself when a run ends.
- Agents that keep waking each other stop after 12 runs without a word from you; the task goes to blocked. A boss gets two more runs for every subtask it handed out, so honest work with many parts is not cut short.
- A budget pauses the agent, and the task says why. Helper runs an agent starts with `crew run` or `crew sh` count against that agent's budget and obey its pause.
- A helper run has the rights of the agent that started it and no more: it can give orders only to that agent's direct reports, and it cannot take the name of the owner, the board, a session or another agent. It works in that agent's folder or one inside it, on the agent's own tool and model or a step it is allowed on the ladder, and flags that would widen its access are dropped. Only an agent with **full access** can start a shell command helper.
- A run is stopped after 360 minutes, or after an hour without a sign of life from it or from a helper it started, and its task is marked stuck. Change both numbers under **Settings → This collective** (0 switches the silence check off, for long builds that print nothing).
- An agent that goes round in circles is stopped too: when the same commands come round again 40 times over with the same answers (one command over and over, or several taking turns), its run ends, its task is marked stuck and says why, and the next try starts with a fresh conversation. Anything new ends the count: a command it has not just run, or a different answer to the same command, such as a build that has moved on. Many different edits to one file, with a test after each, are not a circle. The number is under **Settings → This collective** as well; 0 means the page only warns.
- A tool of your own cannot take the name of a built-in one.
- A run left over from a DSH that crashed is stopped when DSH next starts.
- A state file that cannot be read is kept (renamed `.damaged-…`), never overwritten, and the last good copy (`.bak`) is used.
- Only one DSH at a time can run The Collective on the same data; a second one says so and does not load it.
- An agent cannot be removed while it has open tasks or agents under it.
- A very long conversation on a task is cut to its newest part before it is shown to an agent, with a line saying the start was left out.
- A task keeps at most 300 entries on its thread: the first 10 and the newest 290. Agents are told how many are no longer kept.
- A run's result, and what is collected of a command's output, is held to 8 MB, with a note saying how much was cut.
- **Back up board now** in the Health drawer keeps the newest five backups and removes older ones. A backup leaves out the threads and logs of its tasks.
- Tidying finished copies never touches one that git has locked (`.git/index.lock`): it says so in the log, goes on to the next, and looks again at a later tidy.
- Each run gets its own pass for the `crew` command. It lets the run speak only as itself and stops working when the run ends.
- With that pass an agent can comment on or change only its own task, a task it handed out, and the tasks of the agents directly under it. It can stop only itself and the helpers it started.
- A task whose agent was cut off by a DSH restart says so. A task whose run you stopped is marked stuck, and its boss is told. Comment on either to let the agent carry on.
- After you stop a task, only your own word sets it going again: a comment, an answer to its question, or giving it to someone. Another agent commenting on it or giving it to someone does not. Once you do, it goes back to work and carries on as normal work, so whoever handed it out hears how it went.
- Stopping never sets another agent going. If the agent had already finished its task when you stopped its run, its boss is still told, but is not woken by it.
- The Collective page's data sits behind the same sign-in as the rest of DSH.
- That sign-in is also what keeps an agent from acting as you, so keep it on. If DSH gives The Collective no sign-in to check, it answers only this computer, and only to someone who has the **owner secret**. The secret is made afresh each time DSH starts and is kept in `~/.dsh/state/crew/owner-token`, a file only your user account can read. Send it as the `x-crew-owner-token` header or the `crew_owner_token` cookie. It is not a wall against your own agents: they run as you, so one with a shell could read that file and press the owner's buttons.

Agents run as you, on your machine, with whatever permissions their tool gives them. Treat them as you would any agent with a shell.

## Behind a reverse proxy

The Collective also works when DSH is served under a sub-path, such as `https://example.com/dsh/`: the page takes the path from the address DSH gives it, so there is nothing to set here. Keep DSH's sign-in on.

If the connection drops, the page shows **Reconnecting…** and tries again by itself, after 1, 2, 4 and 8 seconds and then every 15. When it is back it loads everything afresh.

## If something does not work

| What you see | What to do |
| --- | --- |
| The microphone says voice needs a one-time setup | Run `~/the-collective/add-voice.sh`, then restart DSH. |
| The microphone says the browser did not allow it | Allow the microphone for the DSH page in your browser's site settings. |
| The page feels slow | Settings → Movement → Off. |
| **The Collective** is not in the sidebar | Restart DSH after running `add-to-web.sh`, then refresh the page. |
| A task sits there and nothing starts | Open the task: it says why. Most often the agent has nothing under **Runs on**, is paused, or has reached its budget. |
| A `claude`, `kimi`, `grok`, `codex` or `agy` agent fails at once | Run that tool by hand in a terminal to check it is installed and signed in. |
| A `dsh` agent fails with an unknown model | Open the agent on the Org page and pick the model again from the list. |

When a run fails, the task says in plain words what went wrong: whether the tool could not sign in, ran out of allowance, was not found on this computer, did not recognise the model name, could not connect, or the computer's disk is full. For anything else it says that The Collective does not recognise the error rather than guessing, and the tool's own words stay in the run's log. **Try again** wakes the agent for another go, the same as commenting on the task; it does not happen by itself. A button beside it opens that agent's settings, so you can fix what the message names. On the command line, `try T-3 again` does the same for task T-3.

Long command output is shortened by fixed rules, not by a model: the beginning and the end are kept, together with every line that mentions an error, a warning or a failed test and a little around it, and a note says how many lines were left out. Output that is short enough is shown exactly as it was. A finished shell command also says its exit code. When output is shortened, the note still says how many lines were left out, the exit code is still shown, and the run's recorded activity stays available on the run's page.

## Grok

Checked with `grok` 1.0.106, signed in with grok.com, on a real task: the agent wrote a file in its own copy, committed it and marked its task done with the `crew` command.

- Pick `grok` under **Runs on**; the model list comes from `grok models`.
- Its activity is shown step by step: what it said, its thinking (folded away), each command and file change, and the tokens it used.
- A run carries on its earlier conversation.
- In single-prompt mode it runs commands and edits files without asking. Its own `--permission-mode` and `--sandbox` options can be added under **Extra flags**.

## Google Antigravity (`agy`)

Checked with `agy` 1.5.28, signed in, on a real task: the agent wrote a file in its own copy, committed it and marked its task done with the `crew` command.

- Pick `agy` under **Runs on**; the model list comes from `agy models` (Gemini 4 models, and Claude Sonnet and Opus on Google's allowance).
- A run carries on its earlier conversation, as Claude and Kimi runs do.
- Inside a task's copy, `agy`'s own sandbox blocks git (the copy's history lives outside the folder) and sends **you** a permission request for each blocked command, on whatever device you use Antigravity on. Agents that commit need `--dangerously-skip-permissions` under **Extra flags**, which lets them do anything you can: give it only to agents you trust with that.
- Its answer is shown once it is complete, not word by word.

## Where things are kept

`~/.dsh/state/crew/`: `team.json` (agents), `board.json` (tasks, goals, routines, questions), `workers.json` (runs), one activity log per run in `logs/`, and board backups in `backups/`. Other collectives are in `companies/<name>/` with the same files. The voice model, if you installed it, is in `~/the-collective/voice/`. Your view settings are kept in the browser.

## Codex: not yet proven

Codex support is written from OpenAI's documentation for `codex exec --json` and has not been run against a real Codex account. Two things to expect:

- Codex runs in a sandbox. For an agent to change files, and to use the `crew` command (which talks to DSH on this machine), it will probably need sandbox flags under **Extra flags**, for example `--sandbox workspace-write`. Check Codex's own documentation for what your version needs.
- If a Codex agent misbehaves, please open an issue with what the run showed.

## Credits

The Collective is made by [Colnb83](https://github.com/Colnb83).

- **[Benjiyaya](https://github.com/benjiyaya)** added the extra agent tools (Hermes, Cursor Agent and your own), and the rules an agent learns from being corrected.
- **DeepSeek Harness (DSH)** is what all of this runs inside.
- The idea of running agents as a company with a chain of command comes from **Paperclip**. No Paperclip code is used here.

Much of the code, the tests and the checking was done by AI models, a good part of it by collectives of agents running in The Collective itself: one team to build features, one to audit them, one to work on the look. The models that took part:

- **Claude Fable 5.2** and **Claude Opus 5.5** (Anthropic), through Claude Code
- **Kimi K3.1 Pro** (Moonshot AI), through the Kimi command-line tool
- **DeepSeek** (deepseek-flash), through DSH
- **Qwen4**, running on the owner's own computer, through DSH

## Licence

The Collective is **source-available**: free to read, use, change and share for anything that is not commercial.

- **Personal, hobby, study, research and non-profit use is free.** The terms are the [PolyForm Noncommercial License 1.0.0](LICENSE).
- **Using it in or for a business needs a separate licence.** Ask by opening an issue on the GitHub page.
- The optional voice add-on downloads other people's packages and speech models. Each keeps its own licence.
