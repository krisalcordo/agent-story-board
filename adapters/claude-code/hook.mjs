#!/usr/bin/env node
// Agent Story Board: Claude Code hook adapter.
// Reads one hook payload on stdin, turns it into a common event, appends it to
// ~/.agent-kitchen/events/claude-code-<session_id>.jsonl. Never prints, never
// fails: any error is swallowed and the process exits 0, so the agent is unaffected.
// Set AGENT_KITCHEN_DEBUG_RAW=1 to also keep the raw payloads (for checking fields).

import { appendFileSync, mkdirSync, openSync, closeSync, readSync, statSync, readFileSync, writeFileSync, unlinkSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, relative, isAbsolute, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const MAX_LABEL = 80;
const MAX_LINE = 3800; // keep appends under 4 KB so parallel writers don't interleave

const READ_TOOLS = new Set(['Read', 'Grep', 'Glob', 'LS', 'NotebookRead']);
const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const WEB_TOOLS = new Set(['WebFetch', 'WebSearch']);
const AGENT_TOOLS = new Set(['Agent', 'Task']);
const TEST_RE = /(^|[\s;&|(])(npx\s+|pnpm\s+|yarn\s+|bunx?\s+)?(jest|vitest|pytest|phpunit|mocha|ava|tap|playwright\s+test|cargo\s+test|go\s+test|rspec|(npm|pnpm|yarn|bun)\s+(run\s+)?test|node\s+--test|python3?\s+-m\s+(pytest|unittest))\b/;

export function truncate(s, n = MAX_LABEL) {
  if (typeof s !== 'string') return undefined;
  const one = s.replace(/\s+/g, ' ').trim();
  return one.length > n ? one.slice(0, n - 1) + '…' : one;
}

function shortPath(p, cwd) {
  if (typeof p !== 'string') return '';
  if (cwd && isAbsolute(p)) {
    const r = relative(cwd, p);
    if (r && !r.startsWith('..')) return r;
  }
  return p;
}

export function activityFor(toolName, toolInput = {}) {
  if (READ_TOOLS.has(toolName)) return 'read';
  if (EDIT_TOOLS.has(toolName)) return 'edit';
  if (WEB_TOOLS.has(toolName)) return 'web';
  if (AGENT_TOOLS.has(toolName)) return 'delegate';
  if (toolName === 'Bash') return TEST_RE.test(toolInput.command || '') ? 'test' : 'run';
  return 'run';
}

export function labelFor(toolName, input = {}, cwd) {
  switch (true) {
    case READ_TOOLS.has(toolName) && toolName !== 'Grep' && toolName !== 'Glob':
    case EDIT_TOOLS.has(toolName):
      return `${toolName} ${shortPath(input.file_path || input.notebook_path || input.path, cwd)}`.trim();
    case toolName === 'Grep':
    case toolName === 'Glob':
      return `${toolName} ${input.pattern || ''}`.trim();
    case toolName === 'Bash':
      return input.description || input.command;
    case toolName === 'WebFetch':
      try { return `Fetch ${new URL(input.url).host}`; } catch { return 'Fetch'; }
    case toolName === 'WebSearch':
      return `Search ${input.query || ''}`.trim();
    case AGENT_TOOLS.has(toolName):
      return `Delegate: ${input.description || input.subagent_type || 'sub agent'}`;
    default:
      return toolName;
  }
}

// Tool responses vary by tool; treat explicit error markers and non-zero exits as errors.
export function statusFromResponse(resp) {
  if (resp && typeof resp === 'object') {
    if (resp.is_error === true || resp.isError === true || resp.success === false) return 'error';
    const code = resp.exit_code ?? resp.exitCode ?? resp.returnCode;
    if (typeof code === 'number' && code !== 0) return 'error';
    if (resp.interrupted === true) return 'error';
    // Claude Code flags failures hidden behind a pipe (e.g. `npm test | tail`).
    if (resp.hiddenRunFailure) return 'error';
  }
  return 'ok';
}

// Map one Claude Code hook payload to zero or one common events.
export function toEvent(p, now = new Date()) {
  const sid = p.session_id;
  if (!sid || !p.hook_event_name) return null;
  const sub = p.agent_id ? `${sid}:${p.agent_id}` : null;
  const base = {
    v: 1,
    ts: now.toISOString(),
    source: 'claude-code',
    project: p.cwd || '',
    session_id: sid,
    agent_id: sub || sid,
    ...(sub ? { parent_agent_id: sid } : {}),
  };
  const meta = {};
  if (p.agent_type) meta.agent_type = p.agent_type;
  if (p.tool_use_id) meta.tool_use_id = p.tool_use_id;

  const ev = (kind, extra = {}) => {
    const out = { ...base, kind, ...extra };
    if (out.label !== undefined) out.label = truncate(out.label);
    if (out.label === undefined) delete out.label;
    out.meta = { ...meta, ...(extra.meta || {}) };
    return out;
  };

  switch (p.hook_event_name) {
    case 'SessionStart':
      return ev('session_start', { meta: { start_source: p.source } });
    case 'SessionEnd':
      return ev('session_end', { meta: { reason: p.reason } });
    case 'UserPromptSubmit': {
      // Turns injected by the harness (sub agent reports, task notifications) are not new orders.
      if (typeof p.prompt === 'string' && /^\s*<(agent-message|task-notification|system-reminder)\b/.test(p.prompt)) return null;
      return ev('task_start', { label: truncate(p.prompt, 60) });
    }
    case 'SubagentStart':
      return ev('agent_spawn', {
        agent_id: `${sid}:${p.agent_id}`,
        parent_agent_id: sid,
        label: p.description || p.agent_type || 'sub agent',
        meta: p.spawned_by_tool_use_id ? { spawned_by_tool_use_id: p.spawned_by_tool_use_id } : {},
      });
    case 'SubagentStop':
      return ev('agent_done', {
        agent_id: `${sid}:${p.agent_id}`,
        parent_agent_id: sid,
        status: 'ok',
      });
    case 'Stop':
      if (sub) return null; // only the orchestrator's Stop ends the head chef's turn
      return ev('agent_done', { status: 'ok' });
    case 'Notification': {
      const t = p.notification_type;
      if (t && t !== 'permission_prompt' && t !== 'idle_prompt') return null;
      return ev('agent_waiting', { status: 'blocked', label: p.message, meta: { notification_type: t } });
    }
    case 'PreToolUse':
    case 'PostToolUse':
    case 'PostToolUseFailure': {
      const tool = p.tool_name || 'unknown';
      const input = p.tool_input || {};
      const extraMeta = { tool };
      if (AGENT_TOOLS.has(tool)) {
        if (input.subagent_type) extraMeta.subagent_type = input.subagent_type;
        if (input.description) extraMeta.description = truncate(input.description);
        const r = p.tool_response;
        const spawned = r && typeof r === 'object' ? r.agentId || r.agent_id : undefined;
        if (spawned) extraMeta.spawned_agent_id = `${sid}:${spawned}`;
      }
      if (typeof p.duration_ms === 'number') extraMeta.duration_ms = p.duration_ms;
      const common = { activity: activityFor(tool, input), label: labelFor(tool, input, p.cwd), meta: extraMeta };
      if (p.hook_event_name === 'PreToolUse') return ev('tool_start', common);
      const status = p.hook_event_name === 'PostToolUseFailure' ? 'error' : statusFromResponse(p.tool_response);
      return ev('tool_end', { ...common, status });
    }
    default:
      return null;
  }
}

// ---------- token usage (for the cost "till") ----------
// Hooks don't carry token counts, but the transcript does: every assistant response has
// message.usage. One response spans several records with the same message id and the
// same usage, so count each id once.
function tokensOf(u = {}) {
  const cc = u.cache_creation || {};
  const w1h = cc.ephemeral_1h_input_tokens || 0;
  const w5m = cc.ephemeral_5m_input_tokens ?? Math.max(0, (u.cache_creation_input_tokens || 0) - w1h);
  return { input: u.input_tokens || 0, output: u.output_tokens || 0, write5m: w5m, write1h: w1h, read: u.cache_read_input_tokens || 0 };
}

// One usage event from one transcript record, or null if it carries no billable usage.
export function usageEvent(rec, sid, cwd, agentId) {
  const m = rec?.message;
  if (rec?.type !== 'assistant' || !m?.usage || !m.id || !m.model || m.model.startsWith('<')) return null;
  const tokens = tokensOf(m.usage);
  if (!tokens.input && !tokens.output && !tokens.write5m && !tokens.write1h && !tokens.read) return null;
  const ts = new Date(rec.timestamp);
  if (Number.isNaN(ts.getTime())) return null;
  return {
    v: 1, ts: ts.toISOString(), source: 'claude-code', project: cwd || rec.cwd || '', session_id: sid,
    agent_id: agentId ? `${sid}:${agentId}` : sid, ...(agentId ? { parent_agent_id: sid } : {}),
    kind: 'usage', meta: { model: m.model, message_id: m.id, tokens },
  };
}

export function subagentTranscript(transcriptPath, agentId) {
  return join(dirname(transcriptPath), basename(transcriptPath, '.jsonl'), 'subagents', `agent-${agentId}.jsonl`);
}

// Read the part of a transcript not seen yet and append usage events for it.
// A per-transcript lock keeps parallel hooks from counting the same bytes twice;
// a hook that finds it locked just skips, and a later hook catches up.
export function scanUsage(transcriptPath, sid, cwd, agentId, dir = homeDir()) {
  if (!transcriptPath || !existsSync(transcriptPath)) return 0;
  const stateDir = join(dir, 'state');
  mkdirSync(stateDir, { recursive: true });
  const key = safeName(`${sid}${agentId ? '-' + agentId : ''}`);
  const lock = join(stateDir, key + '.lock'), stateFile = join(stateDir, key + '.json');
  let fd;
  try { fd = openSync(lock, 'wx'); }
  catch {
    try { if (Date.now() - statSync(lock).mtimeMs > 10000) unlinkSync(lock); } catch {}
    return 0;
  }
  let n = 0;
  try {
    let st = { offset: 0, seen: [] };
    try { st = JSON.parse(readFileSync(stateFile, 'utf8')); } catch {}
    const size = statSync(transcriptPath).size;
    if (size < st.offset) st = { offset: 0, seen: [] };
    if (size > st.offset) {
      const f = openSync(transcriptPath, 'r');
      const buf = Buffer.alloc(size - st.offset);
      readSync(f, buf, 0, buf.length, st.offset);
      closeSync(f);
      const cut = buf.lastIndexOf(0x0a) + 1;
      const seen = new Set(st.seen);
      for (const line of buf.subarray(0, cut).toString('utf8').split('\n')) {
        if (!line.includes('"usage"')) continue;
        let rec; try { rec = JSON.parse(line); } catch { continue; }
        const ev = usageEvent(rec, sid, cwd, agentId);
        if (!ev || seen.has(ev.meta.message_id)) continue;
        seen.add(ev.meta.message_id);
        appendEvent(ev, dir); n++;
      }
      st.offset += cut;
      st.seen = [...seen].slice(-500);
      writeFileSync(stateFile, JSON.stringify(st));
    }
  } finally {
    closeSync(fd);
    try { unlinkSync(lock); } catch {}
  }
  return n;
}

export function homeDir() {
  return process.env.AGENT_KITCHEN_HOME || join(homedir(), '.agent-kitchen');
}

function safeName(s) {
  return String(s).replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 120);
}

export function appendEvent(event, dir = homeDir()) {
  const eventsDir = join(dir, 'events');
  mkdirSync(eventsDir, { recursive: true });
  let line = JSON.stringify(event);
  if (Buffer.byteLength(line) > MAX_LINE) {
    line = JSON.stringify({ ...event, meta: { truncated: true } });
  }
  appendFileSync(join(eventsDir, `claude-code-${safeName(event.session_id)}.jsonl`), line + '\n');
}

function appendRaw(raw, sid, dir = homeDir()) {
  const rawDir = join(dir, 'raw');
  mkdirSync(rawDir, { recursive: true });
  let line = raw.replace(/\n/g, ' ');
  if (line.length > 3800) {
    // Debug only: keep the field names, drop big bodies.
    try {
      const o = JSON.parse(raw);
      for (const k of ['tool_input', 'tool_response']) {
        if (o[k] && typeof o[k] === 'object') o[k] = { _keys: Object.keys(o[k]) };
        else if (typeof o[k] === 'string') o[k] = { _string_length: o[k].length };
      }
      line = JSON.stringify(o).slice(0, 3800);
    } catch { line = line.slice(0, 3800); }
  }
  appendFileSync(join(rawDir, `claude-code-${safeName(sid || 'unknown')}.jsonl`), line + '\n');
}

async function main() {
  let raw = '';
  for await (const chunk of process.stdin) raw += chunk;
  const payload = JSON.parse(raw);
  if (process.env.AGENT_KITCHEN_DEBUG_RAW === '1') {
    try { appendRaw(raw, payload.session_id); } catch {}
  }
  const event = toEvent(payload);
  if (event) appendEvent(event);
  // Pick up token usage written since the last scan (main session or this sub agent).
  const h = payload.hook_event_name;
  if (payload.transcript_path && (h === 'PostToolUse' || h === 'PostToolUseFailure' || h === 'Stop' || h === 'SubagentStop' || h === 'SessionEnd')) {
    const sid = payload.session_id;
    if (payload.agent_id) {
      const sub = payload.agent_transcript_path || subagentTranscript(payload.transcript_path, payload.agent_id);
      try { scanUsage(sub, sid, payload.cwd, payload.agent_id); } catch {}
    }
    if (!payload.agent_id || h === 'SubagentStop') { try { scanUsage(payload.transcript_path, sid, payload.cwd, null); } catch {} }
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const bail = setTimeout(() => process.exit(0), 3000); // safety net; hooks run async anyway
  main().catch(() => {}).finally(() => { clearTimeout(bail); process.exit(0); });
}
