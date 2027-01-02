# Live Status Console

[Claude Live Status](https://github.com/kromminga15-prog/Claude-Live-Status) for people who run Claude Code in a terminal: a side panel that shows who is working, on what, and how long it will take.

## Credits

**This is a fork of [Claude Live Status](https://github.com/kromminga15-prog/Claude-Live-Status) by Cyberbot (kromminga15-prog).** The idea, the design, the characters and their trades, the time estimates, the road map and most of the code are theirs. Their panel draws its full graphics in the desktop app on Windows and on a Mac; if that is where you work, install the original.

This edition adds a drawn version for the terminal, written with Claude in Claude Code. It is not made or supported by the original author, nor by Anthropic. Please report its faults here, not there.

Also in it, by way of the original: Clawd from [busy-clawd](https://github.com/samyin999/busy-clawd) by samyin999, helper functions from [filetree](https://github.com/data-goblin/claude-code-filetree) by Kurt Buhler, and tones cut from "100 CC0 SFX" by rubberduck (OpenGameArt, CC0).

## Where it works

- **Linux:** made and tested here.
- **Windows with WSL:** should work as on Linux; not tested. Sounds and opening pictures may not.
- **Mac:** not tested. Most of it should work; Gemini and Codex runs that a script starts are not found.
- **Windows without WSL:** not tested, and only the basics are expected to work: usage limits, Claude's agents with figures and time estimates, task steps, sounds, and a `roadmap.json` in the folder you start Claude Code in. Gemini and Codex runs, the end of background commands, plans found by themselves, cloud session details, the list of pictures and the cost meter need Linux commands.

In the desktop app on Windows or a Mac, use [the original](https://github.com/kromminga15-prog/Claude-Live-Status).

## How it differs from the original

The look, the characters and the road map are the original's, redrawn in characters. What this edition adds is for people who let many agents work at once from a terminal:

- **Agents that are not Claude's own**: runs of Gemini and Codex, with figures of their own.
- **Cloud sessions**: each shows in the session it works for, with its task, its state and the time left, and counts as an agent.
- **What the limits cost**: what 10% of the 5-hour limit and 1% of the weekly limit are worth at API prices.
- **A plan document in place of a road map file**, where the project has no `roadmap.json`.
- The terminal's own task list, background commands, model and effort, and the last pictures in your image viewer.

Everything works with nothing but the plugin, except that two small sessions left open add to it if you use cloud sessions: an **Opener** that opens and closes them, and a **Meter** that counts what they cost. See [Two sessions to leave open](#two-sessions-to-leave-open).

## Install

At the prompt of a Claude Code session in a terminal:

```
/plugin install live-status-console --marketplace yafeshan/live-status-console
```

Or from a shell:

```
claude plugin install live-status-console --marketplace yafeshan/live-status-console
```

The panel opens by itself where the terminal is at least 144 columns wide; in a narrower one, type `/live-console`.

## What the terminal shows

- **Usage limits** with bars, when they reset, whether they last at your pace, and, if you switch it on, [what they cost](#what-the-limits-cost).
- **Agents**: one bar with a piece for each agent of the task, those of other makers and cloud sessions included: green for those through, orange for those at work, grey for idle ones and for steps still to come. It always stays on one line; with many agents the pieces get shorter. Beneath it each agent at work has a small moving figure with the first letter of its model and, beside it, its task, whether it is working, testing or waiting, about how long it still needs and its own bar. Claude's own bar, and the percentage at the top while agents work, is the work all of them have done against all they will need, together with Claude's own. Click a name for the full task, the model, the last calls and the result. An agent that did its work leaves the list; one that failed stays until your next message.
- **Trades**, as in the original: an agent gets its name and figure from the words of its task. [Which words make which](#who-gets-which-figure).
- **Steps** of the current task, from the terminal's own task list.
- **Background commands** beneath whoever started them, with the time they have run and about how long they still need.
- **[Non-Claude agents](#non-claude-agents)**: runs of Gemini and Codex while they work, each with a figure of its own, its model, its task and about how long it still needs.
- **[Cloud sessions](#cloud-sessions)**, in the session they work for: what each was given to do, whether it is working, testing or idle, and about how long it still needs.
- **Pictures**: the last 10 image files the session read or made, its agents' included. The newest four are listed. Click one to open it in your image viewer; on Linux and a Mac the folder that opens holds just these 10, newest first, so the viewer's arrow keys go through them.
- **[Road map](#the-projects-plan)**: how much of the whole plan is done and the way to the end, drawn as in the original, from a road map file or a plan document in your git repository.
- The agents' **suggestions**, as in the original.

A card without anything to show is left out. The colours, bars and round marks follow the original's panel; they use 24-bit colour, and the round marks need a terminal or font with Powerline characters. If you see boxes instead, switch `roundMarks` off. The panel is best at about 56 columns: drag its edge, and Claude Code remembers the width.

Not in the terminal: the picture card of the original, the arrows that move the cards, and the large Clawd above the prompt box.

## Settings

| Setting | At first | What it does |
|---|---|---|
| `agentNotes` | on | Adds a short note to each subagent's task that asks for a progress line and optional suggestions. Costs a few extra tokens for each agent. |
| `timeEstimates` | on | Shows about how long each agent, background command and Claude's own turn still needs. See [Time estimates](#time-estimates). |
| `roundMarks` | on | Draws the round marks and pills with Powerline characters. Off, they are plain brackets. |
| `usageMeter` | off | Works out [what the limits cost](#what-the-limits-cost). Needs `python3`. |
| `usageCostFile` | empty | Only if another meter writes the figures: a text file with one line such as `10% 5h $40.00 \| 1% week $25.00`. Used in place of the built-in meter. |

`/live-console` shows or hides the panel; `/live-console plan <folder>` chooses [the project](#the-projects-plan) it shows; `/live-console en`, `de` or `auto` sets the language.

To change a setting, type `/plugin`, choose the plugin and its options, then `/reload-plugins`.

## Time estimates

They are estimates and can be far off, above all at first.

- **Agents**: from the percentage the agent reports itself and from how long agents of its type took before.
- **Claude's own turn, background commands, Gemini and Codex**: from how long the same kind took before. Of those that lasted longer than this one has by now, the middle one counts. The first two of a kind have no estimate; the panel says so (`≈ ?` or "time left unknown"), and "longer than usual" when none ever took this long.

The times are learned on your computer and stay there.

## The project's plan

The card shows how much of the plan is done, each phase, and the next open steps. Which project it shows:

1. The one you named with `/live-console plan <folder>`; a plan file works too. This holds for the session you type it in, also after a restart. `/live-console plan` alone undoes it.
2. Else the git project the session was started in.
3. Else, for a session started outside of any project, the one whose files it works with most.

In that project it takes:

1. A road map file, `roadmap.json`, wherever it lies in the project, in [the original's form](https://github.com/kromminga15-prog/Claude-Live-Status#your-road-map). If it covers only a part of the project, say which with `"scope": "phase 1"` at the top: the card then reads "65% of phase 1". The steps of its phase under way also stand as blocks under the lead's bar.
2. Without one, a plan document: the file named in `.claude/progress-plan`, else the file in git whose name says most clearly that it is the plan, such as `build_plan.md` or `ROADMAP.md`. Phases are headings, steps are list items beneath them, and the changelog decides what is done.

If neither is found, the card says so.

## Who gets which figure

As in the original, the words of the task decide, its short title counting most:

| Figure | Words such as |
|---|---|
| Programmer | implement, refactor, fix, feature, script |
| Technician | build, deploy, install, setup, git |
| Tester | test, check, review, verify, audit |
| Researcher | search, read, research, web; also Explore agents |
| Planner | plan, concept, strategy |
| Designer | design, layout, UI, colour, animation |
| Graphic artist | graphic, logo, icon, drawing, image |
| Sound engineer | sound, audio, music |
| Writer | docs, text, translate, summary |
| Data analyst | data, table, chart, SQL |
| Game developer | game, Unity, Godot, Unreal |
| Assistant | none of these |

So give agents telling titles: "Design the title screen" sends the Designer. The name of a custom agent type counts too: one called `builder` is a Technician unless its title says otherwise, `runner` a Tester and `reader` a Researcher where the title says nothing.

## Cloud sessions

Nothing has to be set up. Once a minute the card looks up your cloud sessions and shows for each:

- a moving figure, at work, waiting for you, or asleep when it is idle;
- its task, taken from the branch name: `cloud/12-rye-bread` shows as "Rye bread", so give branches telling names;
- whether it is working, testing or idle; "testing" goes by the last thing Claude said there, for up to 8 sessions;
- how long it has run and about how long it still needs, from how long your earlier cloud sessions took from their start to their last answer. Sessions numbered in one row (`bakery-11`, `bakery-12`) count as one kind;
- its model and effort, where there is room.

**Each cloud session shows only in the session it works for**: the one that started it, or, where one session opens cloud sessions for others that ask it by message, the one that asked; a session that writes to it, because it goes on with the work, shows it too. If those sessions are closed, or none is known, the cloud session shows in all of them.

All this comes from Claude Code's own logs on this computer, of the last 14 days. A cloud session you started in the browser or on your phone is not in them, so it shows by its name only. An [Opener](#two-sessions-to-leave-open) knows more: ask it to list your cloud sessions and get the details of each.

## Two sessions to leave open

For cloud sessions only. Without them the panel still shows your cloud sessions and your limits. Each is an ordinary Claude Code session on a small model, started with Remote Control in a terminal of its own; it needs this plugin and costs a little of your plan while it is open.

| | Opener | Meter |
|---|---|---|
| What it does | Opens and closes cloud sessions when another session asks. A session in a terminal does not have the tools for it. | Looks up what the cloud sessions cost, which your computer's logs do not tell. |
| What the panel gains | It knows whose each cloud session is, and shows it there. | The figures beneath the limits include cloud work. |
| Works by | Messages from your other sessions | The script `meter/usage_meter.py`, which tells it when to look |

**Set up the Opener**

1. Set up Claude Code on the web first: a cloud environment, and access to your repository.
2. In a new terminal: `claude --model haiku --remote-control Opener`
3. Tell it: "Read `OPENER.md` in the `cloud` folder of the live-status-console plugin and do what it says." It answers with the name other sessions reach it by.
4. In the session you work in, say for example: "Ask the session Opener to open a cloud session: title bakery-12, repository https://github.com/you/bakery, branch cloud/12-rye-bread, model sonnet, effort medium, and this task: …". If you leave out the environment, it answers which there are.

The cloud session then shows in the session that asked. Close it the same way: "Ask Opener to close bakery-12, repository https://github.com/you/bakery". Opening and closing may not ask you for permission, so say clearly what you want. Work that was not pushed is lost when a cloud session is closed.

**Set up the Meter**

1. Switch on `usageMeter`: `/plugin configure live-status-console@live-status-console`.
2. In a new terminal: `claude --model haiku --remote-control Meter`
3. Tell it: "Read `WATCHER.md` in the `meter` folder of the live-status-console plugin and do what it says."

Keep both terminals open; after a restart of the computer do steps 2 and 3 again. Use neither for other work: a short context keeps them cheap.

## What the limits cost

Switch on `usageMeter` and the panel shows, beneath each limit, what 10% of the 5-hour limit and 1% of the weekly limit bought at API list prices. You do not pay this; it tells how much work a limit holds.

**Without an agent (all you need if you do not use cloud sessions).** Claude Code tells the panel the official percentages. Each time the 5-hour limit passes a 10% step or the weekly one a 1% step, the script `meter/usage_meter.py` adds up the price of every message in this computer's Claude Code logs since the step before, and divides. This costs no tokens. The first figure appears at the next step and is rough, as it can rest on less than a whole step; the ones after it rest on whole steps. Only work on this computer is counted: with cloud sessions, other computers or claude.ai on the same plan the real figure is higher, and the table marks each row "this computer only".

**With an agent (adds cloud sessions).** Cloud sessions leave no logs on your computer, so a small session, the [Meter](#two-sessions-to-leave-open), looks up their cost. It reads the percentages once a minute with a tiny Haiku call, and after each step it reads the cost of the cloud sessions and corrects the figures. A cloud session still running is estimated from its tokens; the table shows how much of a row is estimated.

The agent uses a little of your plan all the time it is open. Both ways write to the same place and can run together.

The tables are in `~/.claude/live-status-console/meter` (or in `CLAUDE_CONFIG_DIR`, if you set it): `tables.html` to look at, `table_5h.md`, `table_week.md`, and `line.txt`, which the panel reads. Prices are in `meter/prices.json`. For a model not in it the script asks [ccusage](https://github.com/ryoppippi/ccusage) once, version 20.1.5, through `npx`, which needs Node and downloads it.

## Non-Claude agents

Runs of Gemini and Codex are shown where they are started through scripts named `gemini_agent.sh` and `codex_agent.sh`, called as `<script> <folder> <brief file> <log file> [model] ...`. Without such scripts the card never appears. The star and the flower were drawn for this panel; they are not the makers' logos.

## What it runs on your computer

While the panel is open, every three seconds it calls `ps` to see which background commands still run, and it reads your repository's file list, plan and changelog with `git`. For Gemini and Codex runs it reads the beginning of the brief and the end of the log. The cloud sessions come from Claude Code's own tools `ListAgents` and `list_events`, which ask Anthropic's servers, and from Claude Code's logs in `~/.claude/projects`, searched when a cloud session appears that is not known yet. Opening a picture makes a folder of links among your temporary files. With `usageMeter` on, `python3` reads Claude Code's logs in `~/.claude/projects` at each step, and may run `npx ccusage` for the price of a new model. Nothing else leaves your computer.

## Licence

MIT, see [LICENSE](LICENSE), with the original's copyright notice kept. The notices for the parts taken from busy-clawd and filetree are in [licenses](licenses).
