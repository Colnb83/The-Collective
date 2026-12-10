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

## What it looks like

**Video: eighteen agents, twelve working at once**

[![The live map with 12 of 18 agents working](docs/screenshots/live-map-video.png)](docs/live-map.mp4)

Click the picture to play it (one minute, about three times real speed). An 18-agent collective audits this very project: the chief hands the job to three leads, the leads hand it to their teams, and within 45 seconds twelve agents on five different models are working side by side, with the rest waiting their turn.

The pictures below show a small demo collective. There are nine looks, chosen in **Settings**.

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

- DSH installed and working (`dsh` 0.2 or newer), with at least one model set up.
- Node 22 or newer (DSH already needs it), plus `git` and `bash`. Linux and macOS; on Windows use WSL.
- DSH must have been started once, so that its `web` profile exists. The Collective installs into that profile.
- To install: a connection to github.com. For voice also `npm`, and connections to registry.npmjs.org and huggingface.co.
- Optional: the `claude`, `kimi`, `grok`, `codex` or `agy` command-line tools, signed in, if you want agents to run on those. Without them, agents can run on DSH itself.
- Optional: a microphone, for voice. See "Voice" below.

It is built to run on an ordinary computer. The page is plain HTML and CSS with light animation that pauses when you are not looking at it, and voice uses a small speech model that runs on a normal processor, with no graphics card.

## Install

If you have never started DSH, start it once and close it again. Then:

    git clone https://github.com/Colnb83/The-Collective.git ~/the-collective
    ~/the-collective/add-to-web.sh

Restart DSH. **The Collective** is now in the sidebar.

To see what the installer would do without changing anything, run `~/the-collective/add-to-web.sh --check`. It prints **This would change one file and make one link. Nothing has been changed.**, then the file it would change, the link it would make and where the backup would go, and finally says to run it again without `--check` to go ahead. It writes nothing, makes no backup or link, and downloads nothing. A normal install prints the same plan first and does not ask you to answer anything. If the `node` found on your path is older than version 22, the installer prints a note saying so and carries on rather than stopping. Removal with `--remove` works exactly as before.

The script adds the add-on to your normal DSH profile (`~/.dsh/profiles/web`) and keeps a backup of the file it changes next to it (`package.json.bak-crew`). To take it out again:

    ~/the-collective/add-to-web.sh --remove

To update later: `cd ~/the-collective && git pull`, then restart DSH. If the Collective page is open while you update, a notice says **The Collective has been updated** and asks you to copy anything you are typing before you restart DSH. **Reload** reloads the page; **Not now** puts the notice away for that update only, so the next update appears again, and nothing reloads by itself. Your agents and tasks are kept. The notice cannot stop DSH closing its panel when you restart, and the version that first brings the notice cannot warn about its own installation, so that first time you may still have to open the page again from the sidebar.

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
| `stop everything` | Stops every running agent. |
| `new task`, `new agent`, `new goal`, `new collective` | Starts one. |
| `simple view`, `full view`, `help` | Shows less, more, or this list. |

**Keys** (when you are not typing in a box): `/` jumps to the command line, `1`–`9` switch screen, `n` starts a new task, `m` starts or stops the microphone, `?` shows help, `Esc` closes.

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

The copies are kept in `~/.dsh/state/crew/…/copies/`. A copy is removed when its task is closed and everything in it has been merged; work added after a merge keeps the copy until it is merged too. If a closed task is reopened, its copy is made again from its merged work. The copy of a cancelled task is removed after a week. The branch always stays.

A copy belongs to the agent working in it, so its git set-up is not trusted: git hooks and helpers are switched off whenever The Collective runs git there, and a copy whose git set-up was changed beyond the basics is refused with a message saying what was changed.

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
- Set a **monthly budget** on an agent and it is paused when it gets there. A run that goes over in the middle is stopped. The pause lifts by itself when a new month starts or you raise the budget; Resume also works.
- Because Kimi, Grok and `agy` report no cost, a money budget cannot hold them. Set **Most runs in a month** on such an agent instead.
- **Settings → This collective** has a limit for the whole collective. When it is reached every agent waits and running work is stopped, until you raise it or the month ends.

## Cheap first, strong when needed

Most tasks do not need your most expensive model. Give an agent a small, cheap one under **Runs on**, and list
stronger ones under **If it gets stuck, step up to** on the same form. The list is yours: it is empty until you
fill it in, and nothing picks a model for you.

A task then starts on the cheap one, and moves one step up the list, for that task only, when:


- its run fails (out of credit, signed out, crashed): the next step tries again by itself,
- its work is sent back by you or by its boss.

The task says each time it steps up and why, and the task page shows what it is running on now. The next task
starts on the cheap one again.

For a task you already know is difficult, tick **This is a hard one** when you create it and it starts on the
last step. A boss can do the same for a part it hands out: `crew task new --hard --to Coder "..."`.

An agent that sets its task to blocked is asking its boss something, so that does not step it up: the boss is told at once.

Costs: the budget is set once for the agent. A run on a step is priced with the prices you wrote down for that model on the Models page, if you did; otherwise with the agent's own.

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

For Claude agents the add-on allows the `crew` command by default; add your own permission flags under "Extra flags" if the agent needs more.

## Safety rails

- One run per task at a time, and at most 12 runs at once in a collective. Change that number under **Settings → This collective → Most agents working at once**; it applies straight away, and there is no upper limit, so the number is yours to choose. A task that finds every place taken waits its turn and starts by itself when a run ends.
- Agents that keep waking each other stop after 12 runs without a word from you; the task goes to blocked. A boss gets two more runs for every subtask it handed out, so honest work with many parts is not cut short.
- A budget pauses the agent, and the task says why. Helper runs an agent starts with `crew run` or `crew sh` count against that agent's budget and obey its pause.
- A helper run has the rights of the agent that started it and no more: it can give orders only to that agent's direct reports, and it cannot take the name of the owner, the board, a session or another agent.
- A run is stopped after 360 minutes, or after an hour without a sign of life from it or from a helper it started, and its task is marked stuck. Change both numbers under **Settings → This collective** (0 switches the silence check off, for long builds that print nothing).
- An agent that goes round in circles is stopped too: when the same commands come round again 40 times over with the same answers (one command over and over, or several taking turns), its run ends, its task is marked stuck and says why, and the next try starts with a fresh conversation. Anything new ends the count: a command it has not just run, or a different answer to the same command, such as a build that has moved on. Many different edits to one file, with a test after each, are not a circle. The number is under **Settings → This collective** as well; 0 means the page only warns.
- A tool of your own cannot take the name of a built-in one.
- A run left over from a DSH that crashed is stopped when DSH next starts.
- A state file that cannot be read is kept (renamed `.damaged-…`), never overwritten, and the last good copy (`.bak`) is used.
- Only one DSH at a time can run The Collective on the same data; a second one says so and does not load it.
- An agent cannot be removed while it has open tasks or agents under it.
- A very long conversation on a task is cut to its newest part before it is shown to an agent, with a line saying the start was left out.
- Each run gets its own pass for the `crew` command. It lets the run speak only as itself and stops working when the run ends.
- With that pass an agent can comment on or change only its own task, a task it handed out, and the tasks of the agents directly under it. It can stop only itself and the helpers it started.
- A task whose agent was cut off by a DSH restart says so. A task whose run you stopped is marked stuck, and its boss is told. Comment on either to let the agent carry on.
- The Collective page's data sits behind the same sign-in as the rest of DSH.
- That sign-in is also what keeps an agent from acting as you. If DSH is run with its sign-in turned off, The Collective answers only this computer, but any program on this computer, an agent's shell included, can then press the owner's buttons: delete a collective, change a budget, accept work. Keep DSH's sign-in on.

Agents run as you, on your machine, with whatever permissions their tool gives them. Treat them as you would any agent with a shell.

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
- In print mode `agy` runs commands and edits files without asking. To restrict its terminal, add `--sandbox` under **Extra flags**.
- Its answer is shown once it is complete, not word by word.

## Where things are kept

`~/.dsh/state/crew/`: `team.json` (agents), `board.json` (tasks, goals, routines, questions), `workers.json` (runs), and one activity log per run in `logs/`. Other collectives are in `companies/<name>/` with the same files. The voice model, if you installed it, is in `~/the-collective/voice/`. Your view settings are kept in the browser.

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
