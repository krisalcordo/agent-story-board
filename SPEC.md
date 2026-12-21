# Agent Story Board: Spec v0.2

A pixel-art view of your coding agents at work, running entirely on the developer's own computer. The orchestrator is the lead character, each sub agent is a little character with a personality, and each feature is a ticket. You glance at the screen and know who's doing what, what's being built, and what's on fire.

The product is the **framework** that turns agent activity into animated scenes. The first scene, **Agent Kitchen** (an Overcooked-style kitchen where the orchestrator is the head chef and sub agents are chef bots), ships as the default theme, with its pixel art included. Developers can build their own themes, characters and adapters on top.

## What changed from v0.1

- **Local only.** Nothing is hosted: no website, no cloud server, no accounts, no API keys required. Everything runs on the developer's machine.
- **The framework is the product.** The animation engine and theme API are the core. The kitchen is the bundled default theme and the reference example.
- **Narrator is local-first.** It's off by default. When on, it prefers a local model (e.g. Ollama). A cloud provider is opt-in, using the developer's own key.
- **Live and replay.** Watch agents live as they work, or open the viewer later and play back what happened like a video, with a timeline, rewind and speed controls.
- **Hooks write to disk, not to a server.** Adapters append events straight to a log file, so everything is recorded even when the viewer isn't running.

## Goals

- **See intent, not files.** Show features, the agents working on them, and what each agent is doing right now.
- **Zero token cost to the working agents.** Agents never report anything themselves. Events come from hooks or telemetry the tools already emit.
- **Agent agnostic.** Claude Code, Codex, Gemini CLI, and others plug in through small adapters.
- **Local and decoupled.** Installs on the developer's machine, not in any project. Nothing to commit, nothing leaves the machine.
- **Extensible.** Developers can add themes, characters, animations and adapters without touching the core.
- **Fun.** It should feel like a toy you want to leave open on a second monitor.

## Non-goals (for v1)

- Controlling agents from the board (it's read-only).
- Replacing logs, diffs or debugging tools.
- Hosting, team or multi-machine sync.

## Architecture

Everything below runs on the developer's computer.

```
[Claude Code hooks] ─┐
[Codex adapter]     ─┼─► append ─► event log (~/.agent-kitchen/events/*.jsonl)
[Gemini adapter]    ─┘                         │  (always recording)
                                               ▼
[OTel receiver] ──────────────────► local viewer process (localhost)
                                    tails the log, serves the UI
                                               │
                                               ▼
                                 Scene state at time t (pure reducer)
                                               │
                                               ▼
                                   Renderer + Theme (pixel art)
                                               │
                                               ▼
                    Browser tab on localhost (or desktop app later)
                    live mode ◄──── timeline ────► replay mode
```

The event log is the source of truth. Adapters append to it directly, so recording works whether or not the viewer is running.

The **local viewer process** is a small program started with `npx agent-kitchen start`. It is not a hosted server. It reads the log, follows new events as they're appended, and streams them to the browser tab, which can't read files on its own.

### Layers

1. **Event format + adapters.** Tiny per-tool scripts that turn native hook or telemetry payloads into the common event format. Fast, fire-and-forget, and they never block or fail the agent.
2. **Scene state.** A pure reducer from events to state: which agents exist, their parent/child tree, their current activity and status, open tickets, errors. It knows nothing about art. Because it's pure, the state at any moment is "replay events up to time t". This is what makes rewind and seeking possible.
3. **Renderer + theme API.** Draws scene state using a theme. A theme maps activities to stations, agents to characters, and states (working, waiting, error, done) to animations and effects. This is the core of the product.
4. **Themes.** The kitchen theme ships by default with its pixel art and doubles as the example for theme authors.

Developers can extend any layer: a new theme (space station, construction site), new characters for an existing theme, or a new adapter.

## The common event format (the heart of it)

Everything downstream depends only on this. Adapters are the only code that knows about specific tools.

```json
{
  "v": 1,
  "ts": "2026-12-21T17:04:12.331Z",
  "source": "claude-code",
  "project": "/Users/kris/code/workout-tracker",
  "session_id": "abc123",
  "agent_id": "abc123:sub-2",
  "parent_agent_id": "abc123",
  "kind": "tool_end",
  "activity": "edit",
  "label": "Edit src/auth/login.tsx",
  "status": "ok",
  "meta": {}
}
```

### Fields

| Field | Required | Notes |
|---|---|---|
| `v` | yes | Schema version. |
| `ts` | yes | ISO timestamp. |
| `source` | yes | `claude-code`, `codex`, `gemini-cli`, `otel`, etc. |
| `project` | yes | Working directory. Each project = its own scene. |
| `session_id` | yes | Native session id. |
| `agent_id` | yes | Stable id for this agent. Orchestrator uses the session id. |
| `parent_agent_id` | no | Set for sub agents. This builds the lead → helper tree. |
| `kind` | yes | See below. |
| `activity` | no | Normalized category; the theme decides where it happens on screen. |
| `label` | no | Short human-readable summary. Never full file contents. |
| `status` | no | `ok`, `error`, `blocked`. |
| `meta` | no | Adapter-specific extras. UI must work without it. |

### `kind` values

- `session_start`, `session_end`
- `task_start`: a new goal/feature/prompt (becomes or updates a ticket)
- `agent_spawn`: orchestrator started a sub agent
- `tool_start`, `tool_end`
- `agent_waiting`: needs human input or permission
- `agent_done`
- `agent_error`
- `usage`: one model response's token counts (`meta.model`, `meta.tokens` = input, output, write5m, write1h, read). Read from the transcript, since hooks don't carry them. Powers the cost till.

### `activity` values

Activities are theme-neutral. Each theme maps them to places on screen. The kitchen mapping:

| activity | Kitchen station | Detected from |
|---|---|---|
| `read` | Pantry (gathering ingredients) | read/grep/glob/search tools |
| `edit` | Chopping board | write/edit tools |
| `test` | Stove | shell commands matching test runners (`jest`, `vitest`, `pytest`, `phpunit`, `npm test`...) |
| `run` | Oven | other shell commands, builds |
| `web` | Delivery door | web fetch/search |
| `review` | Plating counter | review/diff steps |
| `think` | Standing at the ticket rail | no tool activity for a while |
| `fix` | Sink | edit following a failed test |

Kitchen error states: a failed `test` sets the pan **on fire**. `agent_waiting` makes the chef wave with a speech bubble.

Adapters do the best mapping they can; unknown tools default to `run`.

## Theme API

Implemented in `viewer/public/core/theme-api.js`; the full guide is THEMES.md. Recordings are exported as theme-free **stories** (`.story.jsonl`: a header line plus events), so one story can be told by any theme.

### Original sketch

A theme is a folder with a manifest plus assets:

- **Stations:** a position and sprite for each `activity`, plus entry/exit points (the kitchen door, the serving window).
- **Characters:** sprite sheets for the lead and helper characters, with animations for `idle`, `walk`, `work`, `wait`, `error`, `celebrate`.
- **Effects:** sprites or particles for states such as error (fire), waiting (speech bubble) and done (checkmark).
- **Tickets:** how tasks are drawn (order tickets in the kitchen).
- **Optional:** sounds and a personality list for the narrator.

The renderer handles pathing, timing and state transitions, so a theme is mostly data and art.

## Live and replay

Two ways to watch, both from the same event log:

- **Live:** open the viewer while agents work. New events appear as they're appended, and characters move in real time.
- **Replay:** open the viewer later, even days after, and pick a session. It plays back like a video.

The timeline UI (both modes):

- A progress bar for the session, with markers for key moments: tickets started, sub agents spawned, failed tests, waiting for input, done.
- Play/pause, scrub, rewind, and speed (1×, 2×, 4×, 8×). Long idle gaps are compressed during playback.
- In live mode, scrubbing back pauses the live view. A "Live" button jumps back to now. A session that's still running keeps growing at the end of the bar.
- Click a marker to jump to it.

How seeking works: the reducer replays events from the start (or from the nearest saved snapshot) up to the chosen time. Snapshots every N events keep seeking instant on long sessions. Animations are derived from state changes, so a jump simply places characters where they should be.

## Event log

- One JSONL file per session: `~/.agent-kitchen/events/<source>-<session_id>.jsonl`. Sub agents write into their parent session's file.
- Adapters append one line per event. Keep each line small (well under 4 KB) so concurrent appends from parallel sub agents don't interleave.
- A small index (`~/.agent-kitchen/sessions.json`, or derived on startup) lists sessions by project, start time and status for the session picker.
- Retention setting (e.g. keep 30 days) so the folder doesn't grow forever.

## Adapters

Each adapter is ~50 lines, reads the native payload, emits the common event, and appends it to the session's log file. No network call, no dependency on the viewer running. Swallow all errors, exit 0. An adapter must never break or slow the agent.

### Claude Code (reference adapter, build first)

Use hooks configured in the user-level settings (`~/.claude/settings.json`), not project settings. Hook events to wire:

- `SessionStart` → `session_start`
- `UserPromptSubmit` → `task_start` (prompt text truncated to a short label)
- `PreToolUse` / `PostToolUse` → `tool_start` / `tool_end`
  - When the tool is the sub agent tool (`Task`/`Agent`), emit `agent_spawn` with the sub agent's description as the label
- `Notification` → `agent_waiting`
- `SubagentStop` → `agent_done` for the sub agent
- `Stop` → `agent_done` for the orchestrator
- `SessionEnd` → `session_end`

Verify current payload fields against the Claude Code hooks docs, especially how sub agent identity is exposed so `agent_id` and `parent_agent_id` can be set correctly.

### Codex CLI, Gemini CLI, others

Check each tool's current hook, notify or telemetry support. Preference order:

1. Native hooks if available → direct adapter.
2. OpenTelemetry output → handled by the OTel receiver.
3. Transcript/log file tailing as a last resort.

### OTel receiver

The local process optionally accepts OTLP traces/logs and maps spans to events (span = tool call, parent span = parent agent).

## Local viewer process

- Node (or Bun), started with `npx agent-kitchen start`, listening on `localhost:7777` only.
- Watches `~/.agent-kitchen/events/` and tails files as they grow.
- `GET /projects`, `GET /sessions?project=...`: list scenes and recorded sessions.
- `GET /sessions/:id/events`: the full event history, for replay and seeking.
- `WS /stream?session=...`: live events as they're appended, plus narrator lines.
- `POST /events`: optional, for sources that can't write files (e.g. the OTel receiver). Writes into the same log.
- Serves the UI and the bundled theme assets.

## Narrator (optional)

- Off by default. The board is fully usable without it.
- Runs in the local viewer process, never in any agent. Narrator lines are saved to the log too, so they replay with the session.
- Every ~5–10 seconds, if there are new events, batches them (labels only, no code) and asks a model for 1–3 short lines in each character's voice.
- Each agent gets a name and personality from the theme's list (e.g. Bolt, eager; Sprocket, grumpy; Pixel, anxious perfectionist). Deterministic from `agent_id` so names stay stable.
- Provider pluggable: local (Ollama) preferred; Anthropic, OpenAI or Gemini only if the developer opts in with their own key.
- Hard cap on calls per minute.

## UI (kitchen theme)

- Browser tab on localhost, canvas-based pixel art (e.g. Phaser or PixiJS).
- **Top rail:** tickets, one per active feature/task, with a timer and how many chefs are on it.
- **Floor:** stations. Chefs walk between them as `activity` changes.
- **Head chef:** the orchestrator, near the ticket rail, points at chefs when it spawns them.
- **Chefs:** enter through the kitchen door on `agent_spawn`, leave through the serving window on `agent_done` (ticket gets a check).
- **Hover a chef:** name, current label, parent, time on task.
- **Speech bubbles:** narrator lines, plus a red "!" bubble on `agent_waiting`.
- **Fire:** failed tests. Clears when the next test passes.
- **Project switcher:** each project directory is its own scene.
- **Sound:** optional, muted by default.

## Install & decoupling

```
npx agent-kitchen init        # writes hooks into global, user-level config, backing up originals
npx agent-kitchen start       # runs the local process and opens the browser tab
npx agent-kitchen uninstall   # removes hooks and restores backups
```

Nothing is ever written to a project repo. Every repo you open just appears as a new scene.

## Privacy

- Everything stays on the developer's machine.
- Events store labels and paths, never file contents or full prompts (prompts truncated).
- If a cloud narrator is turned on, it only sees labels, and the docs state clearly which provider gets what.

## Milestones

1. **Spike:** Claude Code hooks → log events to a JSONL file. Confirm sub agent ids and parent links work.
2. **Viewer + plain UI + timeline:** the viewer tails the log, and a localhost page shows the agent tree with current activity (no art yet), live or replayed, with the progress bar, scrubbing and speed controls.
3. **Renderer + theme API + kitchen v1:** pixel art, stations, chefs walking, tickets, fire on failed tests.
4. **Narrator:** names, personalities, speech bubbles (local model first).
5. **Second adapter:** Codex or Gemini CLI, proving the format is truly agnostic.
6. **Second theme:** proves the theme API is truly separate from the kitchen.
7. **OTel receiver.**
8. **Packaging:** `npx` install/uninstall, docs for theme and adapter authors, demo GIF.

## Open questions

- How reliably can each tool expose sub agent identity and parent links?
- What counts as a "feature/ticket"? First prompt of a session, or something the orchestrator names?
- How does this interact with Orca specifically (does it run agents in a way that hooks still fire)?
- Art for the kitchen theme: commission a sprite pack, use a free pixel-art asset pack, or generate?
- Browser tab vs desktop app wrapper for the viewer?
