# Agent Story Board

A pixel-art view of your coding agents at work, running entirely on your own computer. The orchestrator is the head chef, each sub agent is a chef who walks in, works at stations (pantry = reading, chopping board = editing, stove = tests, oven = commands, delivery door = web) and leaves through the serving window when done. Failed tests set the pan on fire.

Watch it **live**, or open it later and **replay** a session like a video: timeline, scrub, rewind, 1×–16× speed, markers for new orders, chefs joining, failures and "needs you" moments.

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

## Layout

```
adapters/claude-code/hook.mjs        hook payload -> common event, appended to the log
adapters/claude-code/transcript.mjs  same events from a transcript (backfill / fallback)
viewer/server.mjs                    localhost viewer: session list, history, live stream (SSE)
viewer/public/reducer.js             pure scene state (who, where, status); powers seek/rewind
viewer/public/themes/kitchen.js      the kitchen theme: layout + pixel art
viewer/public/app.js                 renderer + timeline (theme-agnostic)
test/                                npm test
```

## Verified against real Claude Code payloads

- Tool calls inside a sub agent carry `agent_id` and `agent_type`, so `parent_agent_id` is the session.
- `SubagentStart` / `SubagentStop` carry `agent_id` and `agent_type`.
- The `Agent` tool's `tool_response` includes `agentId`, linking a sub agent to the exact call that spawned it.
- Bash failures hidden behind a pipe (`npm test | tail`) arrive as `tool_response.hiddenRunFailure` and count as failed tests.

Set `AGENT_KITCHEN_DEBUG_RAW=1` on the hook command to also keep raw payloads in `~/.agent-kitchen/raw/` for checking fields.
