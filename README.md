# Agent Story Board

A pixel-art view of your coding agents at work, running entirely on your own computer. The orchestrator is the head chef, each sub agent is a chef who walks in, works at stations (pantry = reading, chopping board = editing, stove = tests, oven = commands, delivery door = web) and leaves through the serving window when done. Failed tests set the pan on fire.

Watch it **live**, or open it later and **replay** a session like a video: timeline, scrub, rewind, 1×–16× speed, markers for new orders, chefs joining, failures and "needs you" moments. The art is a swappable **theme**, and any recording can be exported as a **story** that plays in any theme.

See [SPEC.md](SPEC.md) for the design. This is the proof of concept (milestones 1–2 plus a first kitchen).

No dependencies. Node 20+.

## Try it

### 1. Record with hooks (new sessions)

Add the hooks to your **user-level** `~/.claude/settings.json` (back it up first). Replace `/path/to` with where you cloned this repo:

```json
{
  "hooks": {
    "SessionStart":       [{ "hooks": [{ "type": "command", "command": "node /path/to/agent-story-board/adapters/claude-code/hook.mjs", "async": true }] }],
    "UserPromptSubmit":   [{ "hooks": [{ "type": "command", "command": "node /path/to/agent-story-board/adapters/claude-code/hook.mjs", "async": true }] }],
    "PreToolUse":         [{ "matcher": "*", "hooks": [{ "type": "command", "command": "node /path/to/agent-story-board/adapters/claude-code/hook.mjs", "async": true }] }],
    "PostToolUse":        [{ "matcher": "*", "hooks": [{ "type": "command", "command": "node /path/to/agent-story-board/adapters/claude-code/hook.mjs", "async": true }] }],
    "PostToolUseFailure": [{ "matcher": "*", "hooks": [{ "type": "command", "command": "node /path/to/agent-story-board/adapters/claude-code/hook.mjs", "async": true }] }],
    "Notification":       [{ "hooks": [{ "type": "command", "command": "node /path/to/agent-story-board/adapters/claude-code/hook.mjs", "async": true }] }],
    "SubagentStart":      [{ "hooks": [{ "type": "command", "command": "node /path/to/agent-story-board/adapters/claude-code/hook.mjs", "async": true }] }],
    "SubagentStop":       [{ "hooks": [{ "type": "command", "command": "node /path/to/agent-story-board/adapters/claude-code/hook.mjs", "async": true }] }],
    "Stop":               [{ "hooks": [{ "type": "command", "command": "node /path/to/agent-story-board/adapters/claude-code/hook.mjs", "async": true }] }],
    "SessionEnd":         [{ "hooks": [{ "type": "command", "command": "node /path/to/agent-story-board/adapters/claude-code/hook.mjs", "async": true }] }]
  }
}
```

The hooks are `async`, print nothing, never fail, and only append one short line per event to `~/.agent-kitchen/events/`. Recording happens whether or not the viewer is open.

### 2. Watch

```
npm start                 # http://localhost:7777
```

Pick a session from the dropdown. Running sessions open in LIVE mode; finished ones play from the start. Links: `?session=<file>&t=<seconds>` jumps to a moment, `&replay=1` forces replay, `&speed=4` sets speed.

### No hooks yet? Follow a transcript

Sessions that started before the hooks were installed can still be watched, by following Claude Code's own transcript:

```
npm run watch-latest      # follows your most recent session, live
node viewer/server.mjs --transcript ~/.claude/projects/<dir>/<session>.jsonl
```

## The till: what it's costing

Claude Code's transcript records token use for every response. The hook reads the new part of it as the session runs (one `usage` event per response, each counted once) and the viewer shows a running **estimated cost**: the session total, a per-day tally, the split by model, and each character's and ticket's share. It follows the timeline, so rewinding shows the spend at that moment.

Prices are Anthropic API list prices in `viewer/public/core/pricing.js` (dated; edit it when they change). On a subscription plan this is the API-equivalent cost, not your bill. Models not in the table are counted in tokens but not priced.

## Themes: bring your own art

The engine and the art are separate. A theme is one JavaScript file that says where each activity happens, how characters look, and what things are called. The engine does everything else: playback, movement, speech bubbles, the timeline. Built in: **Agent Kitchen** 🍳, **Agent Station** 🚀 and a **Blank Template** to copy.

```
mkdir -p ~/.agent-kitchen/themes/my-theme
cp viewer/public/themes/_template/theme.js ~/.agent-kitchen/themes/my-theme/
npm run theme:check -- ~/.agent-kitchen/themes/my-theme/theme.js
npm start                 # pick "my-theme" in the Theme menu, or add ?theme=my-theme
```

[THEMES.md](THEMES.md) is the full guide: the contract, pixel-grid sprites, PNG sprite sheets, effects.

## Stories: one recording, any theme

A **story** is what the agents did, with no art in it: a `.story.jsonl` file (a header line, then events). Anyone can open a story and play it in any theme, so one base story can be told as a kitchen, a space station, or whatever you make next.

- **Export story** in the viewer saves the current session. Redaction is on by default: prompts, commands, file names and paths become generic labels, so it's safe to share.
- **Open story** plays a story file, or any events log from `~/.agent-kitchen/events/`.
- From the command line: `node tools/export-story.mjs <events.jsonl> <out.story.jsonl> --title "..."` (add `--no-redact` to keep the details).
- [`stories/building-agent-story-board.story.jsonl`](stories/) is the base story: the session that built this project, redacted. Nine tasks, five helpers. Use it to try out a theme.

## Share a replay page

`npm run build:replay -- out.html <story-or-events.jsonl>...` writes one self-contained HTML file with every built-in theme and the given stories inside. Open it anywhere, no server.

## Layout

```
adapters/claude-code/hook.mjs        hook payload -> common event, appended to the log
adapters/claude-code/transcript.mjs  same events from a transcript (backfill / fallback)
viewer/server.mjs                    localhost viewer: sessions, history, live stream, themes
viewer/public/core/scene.js          pure scene state (who, where, status); powers seek/rewind
viewer/public/core/theme-api.js      the theme contract and validator
viewer/public/core/pixel.js          drawing helpers for theme authors
viewer/public/core/story.js          story format: export, redact, parse
viewer/public/core/app.js            engine: timeline, playback, movement, page chrome
viewer/public/themes/<id>/theme.js   built-in themes (index.js lists them)
viewer/build-static.mjs              self-contained replay page
tools/                               theme:check, export-story
stories/                             shareable stories
test/                                npm test
```

## Verified against real Claude Code payloads

- Tool calls inside a sub agent carry `agent_id` and `agent_type`, so `parent_agent_id` is the session.
- `SubagentStart` / `SubagentStop` carry `agent_id` and `agent_type`.
- The `Agent` tool's `tool_response` includes `agentId`, linking a sub agent to the exact call that spawned it.
- Bash failures hidden behind a pipe (`npm test | tail`) arrive as `tool_response.hiddenRunFailure` and count as failed tests.

Set `AGENT_KITCHEN_DEBUG_RAW=1` on the hook command to also keep raw payloads in `~/.agent-kitchen/raw/` for checking fields.
