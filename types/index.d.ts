/** A picture of the project: its file, when it was made, and its own size. */
export type Photo = { path: string; at: number; width: number; height: number }

/** One stretch of the project's road map, with the hours of work it is estimated at. */
export type Stretch = {
  name: string
  state: 'fertig' | 'läuft' | 'abnahme' | 'offen'
  hours?: [number, number]
  steps: { name: string; isDone: boolean }[]
}
export type Roadmap = { /** What the percentage is of, where it is not the whole project. */ scope?: string; goal: string; stretches: Stretch[] }

/** The cards of the panel, by what they show. */
export type CardId = 'limits' | 'ask' | 'agents' | 'ideas' | 'photo' | 'way'

export type Phase = 'bereit' | 'wartet' | 'denkt' | 'schreibt' | 'tool' | 'freigabe'

export type Call = {
  id: string
  tool: string
  detail: string
  agentId?: string
  startedAt: number
  endedAt?: number
  state: 'läuft' | 'ok' | 'fehler' | 'abgelehnt'
}

export type Step = {
  content: string
  status: 'pending' | 'in_progress' | 'completed'
  startedAt?: number
  endedAt?: number
  // Finished before the person's newest task: no longer listed.
  isPast?: true
  // Its number in the terminal's task list.
  taskId?: string
}

/** The subject an agent works in, which dresses its figure. */
export type Role =
  | 'chef' | 'suche' | 'code' | 'test' | 'plan' | 'design' | 'grafik' | 'ton' | 'text' | 'daten' | 'spiel' | 'technik' | 'allround'

// The optional fields are absent in what an earlier version stored.
export type Agent = {
  id: string
  description: string
  model: string
  startedAt: number
  endedAt?: number
  state: 'läuft' | 'fertig' | 'fehler'
  last: string
  type?: string
  role?: Role
  // Its number among those of the same trade in this task, from 1.
  nr?: number
  // What it says of itself: how far it is, since when, and what it is doing.
  percent?: number
  percentAt?: number
  doing?: string
  // The task as given, and the first line of the report it handed in.
  task?: string
  report?: string
  // Finished before the person's newest task: no longer listed.
  isPast?: true
}

/** A next step an agent proposed, for the person to pick. */
export type Suggestion = { id: string; text: string; from: string; role: Role; isPicked: boolean }

export type Mood = 'arbeitet' | 'denkt' | 'kaffee' | 'fragt' | 'fertig' | 'fehler' | 'schläft'

/** One line of the panel: somebody at work, with what is drawn of them. */
export type Row = {
  id: string
  role: Role
  mood: Mood
  // Its trade, what it is doing right now, and what that is for.
  name: string
  doing: string
  note: string
  clock: string
  // How long it has been at it, in milliseconds, while its clock runs.
  ticks?: number
  rest: { ms?: number; share?: number }
}

/** A line beneath those at work: an agent or a step of the plan, through or still to come. */
export type Item = {
  id: string
  title: string
  state: 'fertig' | 'fehler' | 'offen'
  clock: string
  // Set where a click has something to show.
  agentId?: string
}

export type Status = {
  phase: Phase
  prompt: string
  turnStartedAt: number
  turnEndedAt?: number
  calls: number
  outcome: string
  // The plan's finished steps as the turn began, and when one was last finished.
  stepsBefore?: number
  stepAt?: number
  // The agent whose call waits for approval; absent for the main conversation's.
  askedBy?: string
}

export type Limit = { kind: string; percentUsed: number; resetsAt?: string }

export type Usage = {
  model: string
  // Absent in what an earlier version stored.
  limits?: Limit[]
}

// --- What this edition adds for the terminal (hooks/extras.ts) -----------------

/** The model and effort a loop last asked with: the main conversation's under `main`, an agent's under its id. */
export type Loop = { model: string; effort?: string }
/** A command left running in the background, and whose it is: `main` or an agent's id. */
export type Background = { id: string; owner: string; label: string; match: string; since: number; endedAt?: number }
/** One of the person's cloud sessions; `since` is when it was first seen in this state. */
export type CloudSession = { id: string; name: string; state: string; since: number; facts?: CloudFacts }
/** A picture the session worked on, and when the file was last written. */
export type Picture = { path: string; at: number }
/** What is remembered of a cloud session by its name: its full id, when it was made, what is
 * known of its work, and the id of the session on this computer that started it. */
export type CloudFacts = { id: string; name: string; made: number; branch?: string; model?: string; effort?: string; doing?: string; owner?: string }
/** What a tenth of the 5-hour limit and a hundredth of the weekly one last cost in dollars, and when that was written. */
export type Cost = { fiveHour?: number; week?: number; at: number }
/** One step of the project plan file. */
export type PlanStep = { num: number; title: string; text: string; /** The plan file's own mark. */ state: 'done' | 'open' | 'skipped'; /** Reported done in a changelog. */ inChangelog?: boolean; /** Reported done in the todo list. */ inTodo?: boolean }
export type PlanPhase = { title: string; num?: number; steps: PlanStep[] }
/** The project plan the pane found: its file, the changelogs that mark steps done, the todo list that cross-checks, a stamp of their mtimes, its phases. */
export type ProjectPlan = { folder: string; file: string; changelogs: string[]; todo?: string; stamp: string; phases: PlanPhase[] }
/** A run of a non-Claude agent (gemini_agent.sh / codex_agent.sh): who started it, what it is, its log, and how it ended. */
export type ExtRun = { id: string; owner: string; kind: 'gemini' | 'codex'; what: string; task: string; brief: string; log: string; match: string; bg: boolean; since: number; endedAt?: number; verdict?: 'ok' | 'fail' | 'ended' }

// --- Clawd on the message box (hooks/clawd) ----------------------------------

/** The kinds of work he does himself. */
export type OwnWork = 'command' | 'reply' | 'code' | 'read' | 'web'
/** What his screen can show: his own work, how his agents are getting on while he has none, or that he can't get through. */
export type ScreenAct = OwnWork | 'team' | 'stuck'
/** What Clawd is acting out. He ponders on his feet before the work starts, and thinks at his computer after that.
 * Interrupted there, he pauses where he is; `lost` is the same after he never got through. Out of usage, he is `spent`. */
export type Act = 'idle' | 'ponder' | 'think' | 'pause' | 'lost' | 'spent' | 'compact' | 'done' | ScreenAct
/** How an agent ended that didn't finish: something went wrong, or it was stopped. */
export type Cut = 'failed' | 'stopped'
/** The commands he left running in the background, as one: still going, or how the last of them ended. */
export type Shell = 'running' | 'completed' | Cut
/** A message: to the agent of his own that has this number, or else a letter to or from another session. */
export type Mail = { id: number; way: 'out' | 'in'; to?: number }
/**
 * What he is doing, the last work he did himself (which is what he thinks over), which of the five computers he has
 * for this response, and a number for each agent now working for him, oldest first. `born` counts every agent so far,
 * so no two ever share a number. `cut` has the latest agents that didn't finish, and `shell` is there once a command has
 * run in the background. `isCompacted` says whether the last compaction worked, and `mail` has the latest messages,
 * oldest first. An older version may have left them out.
 */
export type Doing = {
  act: Act
  task: OwnWork | null
  computer: number
  helpers: readonly number[]
  born: number
  cut?: readonly { id: number; how: Cut }[]
  shell?: Shell
  isCompacted?: boolean
  mail?: readonly Mail[]
}

/** Which try at drawing him this is, and whether he is away because the last one failed. */
export type Stage = { take: number; isOff: boolean }

declare module 'claude-code' {
  interface PluginState {
    'live-status-console': {
      status: Status
      calls: Call[]
      plan: Step[]
      agents: Agent[]
      suggestions: Suggestion[]
      selected: string
      isWorkWide: boolean
      isNewTask: boolean
      typical: Record<string, number[]>
      usage: Usage
      now: number
      // The newest first; `leafed` names the one shown, and is empty for the newest.
      photos: Photo[]
      leafed: string
      roadmap: Roadmap | null
      isWayWide: boolean
      chimes: boolean
      // The cards from top to bottom, and the one in the person's hand.
      order: CardId[]
      loops: Record<string, Loop>
      backgrounds: Background[]
      others: ExtRun[]
      project: ProjectPlan | null
      planless: boolean
      places: Record<string, number>
      clouds: CloudSession[]
      cost: Cost | null
      lengths: Record<string, number[]>
      pictures: Picture[]
      // Clawd's.
      crew: Doing
      stage: Stage
    }
  }
}
