#!/usr/bin/env node
// Agent Story Board: Claude Code transcript adapter (fallback / backfill).
// Turns a session transcript (~/.claude/projects/<dir>/<session>.jsonl, plus its
// subagents/*.jsonl) into the same common events the hook adapter writes, by
// synthesizing hook-like payloads and reusing toEvent(). With --follow it keeps
// tailing the files, so a session that started before hooks were installed can
// still be watched live.
//
//   node transcript.mjs <session.jsonl> [--follow] [--out <dir>]

import { readFileSync, existsSync, readdirSync, statSync, openSync, readSync, closeSync, mkdirSync, writeFileSync, appendFileSync } from 'node:fs';
import { join, basename, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { toEvent, homeDir, usageEvent } from './hook.mjs';

function textOf(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.filter(b => b.type === 'text').map(b => b.text).join(' ');
  return '';
}

function stripReminders(s) {
  return s.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, ' ').replace(/<[^>]+>/g, ' ').trim();
}

// Stateful converter: feed records in file order, get common events out.
export class TranscriptConverter {
  constructor() {
    this.tools = new Map();      // tool_use_id -> { name, input }
    this.started = false;
    this.subStarted = new Set();
    this.subMeta = new Map();    // agentId -> meta.json contents
    this.usageSeen = new Set();  // message ids already counted
  }

  setSubagentMeta(agentId, meta) { this.subMeta.set(agentId, meta); }

  // Returns an array of events for one transcript record.
  convert(rec) {
    const out = [];
    const sid = rec.sessionId;
    if (!sid || !rec.timestamp || (rec.type !== 'user' && rec.type !== 'assistant')) return out;
    const ts = new Date(rec.timestamp);
    if (Number.isNaN(ts.getTime())) return out;
    const base = { session_id: sid, cwd: rec.cwd || '' };
    const agentId = rec.isSidechain && rec.agentId ? rec.agentId : undefined;
    const meta = agentId ? this.subMeta.get(agentId) : undefined;
    if (agentId) { base.agent_id = agentId; if (meta?.agentType) base.agent_type = meta.agentType; }
    const push = (p) => { const e = toEvent({ ...base, ...p }, ts); if (e) out.push(e); };

    if (!this.started && !agentId) {
      this.started = true;
      push({ hook_event_name: 'SessionStart', source: 'startup' });
    }
    if (agentId && !this.subStarted.has(agentId)) {
      this.subStarted.add(agentId);
      push({
        hook_event_name: 'SubagentStart',
        description: meta?.description,
        spawned_by_tool_use_id: meta?.toolUseId,
      });
    }

    const content = rec.message?.content;
    if (rec.type === 'user') {
      if (!agentId && rec.origin?.kind === 'human' && !(Array.isArray(content) && content.some(b => b.type === 'tool_result'))) {
        const prompt = stripReminders(textOf(content));
        if (prompt) push({ hook_event_name: 'UserPromptSubmit', prompt });
      }
      if (Array.isArray(content)) {
        for (const b of content) {
          if (b.type !== 'tool_result') continue;
          const t = this.tools.get(b.tool_use_id);
          if (!t) continue;
          push({
            hook_event_name: b.is_error ? 'PostToolUseFailure' : 'PostToolUse',
            tool_name: t.name, tool_input: t.input, tool_use_id: b.tool_use_id,
            tool_response: t.name === 'Agent' || t.name === 'Task' ? (typeof rec.toolUseResult === 'object' ? rec.toolUseResult : {}) : {},
          });
        }
      }
    } else {
      if (Array.isArray(content)) {
        for (const b of content) {
          if (b.type !== 'tool_use') continue;
          this.tools.set(b.id, { name: b.name, input: b.input || {} });
          push({ hook_event_name: 'PreToolUse', tool_name: b.name, tool_input: b.input || {}, tool_use_id: b.id });
        }
      }
      const u = usageEvent(rec, sid, rec.cwd, agentId);
      if (u && !this.usageSeen.has(u.meta.message_id)) { this.usageSeen.add(u.meta.message_id); out.push(u); }
      const mid = rec.message?.id || rec.requestId;
      if (rec.message?.stop_reason === 'end_turn' && !agentId && mid !== this.lastStopId) {
        this.lastStopId = mid;
        push({ hook_event_name: 'Stop' });
      }
    }
    return out;
  }

  finishSubagent(agentId, sid, cwd, ts) {
    const e = toEvent({ hook_event_name: 'SubagentStop', session_id: sid, cwd, agent_id: agentId }, ts);
    return e ? [e] : [];
  }
}

// Incremental line reader for a growing file.
class Tail {
  constructor(path) { this.path = path; this.pos = 0; this.rest = Buffer.alloc(0); }
  read() {
    if (!existsSync(this.path)) return [];
    const size = statSync(this.path).size;
    if (size <= this.pos) return [];
    const fd = openSync(this.path, 'r');
    const chunk = Buffer.alloc(size - this.pos);
    readSync(fd, chunk, 0, chunk.length, this.pos);
    closeSync(fd);
    this.pos = size;
    // Split on newline bytes before decoding, so multi-byte characters never break across reads.
    const all = Buffer.concat([this.rest, chunk]);
    const cut = all.lastIndexOf(0x0a) + 1;
    this.rest = all.subarray(cut);
    const lines = all.subarray(0, cut).toString('utf8').split('\n');
    const recs = [];
    for (const l of lines) { if (l.trim()) { try { recs.push(JSON.parse(l)); } catch {} } }
    return recs;
  }
}

export function run(mainPath, { follow = false, outDir = homeDir(), onEvents } = {}) {
  const conv = new TranscriptConverter();
  const subDir = join(dirname(mainPath), basename(mainPath, '.jsonl'), 'subagents');
  const tails = new Map([[mainPath, new Tail(mainPath)]]);
  const subDone = new Set();
  let sid = basename(mainPath, '.jsonl');
  let cwd = '';
  const eventsDir = join(outDir, 'events');
  mkdirSync(eventsDir, { recursive: true });
  const outFile = join(eventsDir, `claude-code-transcript-${sid}.jsonl`);
  writeFileSync(outFile, ''); // rebuilt from the transcript on every start

  const emit = (events) => {
    if (!events.length) return;
    events.sort((a, b) => a.ts.localeCompare(b.ts));
    appendFileSync(outFile, events.map(e => JSON.stringify(e)).join('\n') + '\n');
    onEvents?.(events);
  };

  const tick = () => {
    if (existsSync(subDir)) {
      for (const f of readdirSync(subDir)) {
        if (!f.endsWith('.jsonl')) continue;
        const p = join(subDir, f);
        if (!tails.has(p)) {
          tails.set(p, new Tail(p));
          const id = f.replace(/^agent-/, '').replace(/\.jsonl$/, '');
          const mp = join(subDir, `agent-${id}.meta.json`);
          if (existsSync(mp)) { try { conv.setSubagentMeta(id, JSON.parse(readFileSync(mp, 'utf8'))); } catch {} }
        }
      }
    }
    const batch = [];
    const lastTs = new Map();
    for (const [p, t] of tails) {
      for (const rec of t.read()) {
        try {
        if (rec.sessionId) sid = rec.sessionId;
        if (rec.cwd) cwd = rec.cwd;
        if (rec.isSidechain && rec.agentId && rec.timestamp) lastTs.set(rec.agentId, rec.timestamp);
        batch.push(...conv.convert(rec));
        } catch {} // one bad record must never stop the follower
      }
    }
    // Close finished sub agents (their meta.json says finished).
    for (const [p] of tails) {
      if (p === mainPath) continue;
      const id = basename(p, '.jsonl').replace(/^agent-/, '');
      if (subDone.has(id)) continue;
      const mp = join(subDir, `agent-${id}.meta.json`);
      try {
        const meta = JSON.parse(readFileSync(mp, 'utf8'));
        conv.setSubagentMeta(id, meta);
        if (meta.finished) {
          const last = lastTs.get(id) || conv.lastSeen?.get(id);
          subDone.add(id);
          batch.push(...conv.finishSubagent(id, sid, cwd, new Date(last || Date.now())));
        }
      } catch {}
      if (lastTs.has(id)) (conv.lastSeen ??= new Map()).set(id, lastTs.get(id));
    }
    emit(batch);
  };

  tick();
  if (follow) setInterval(tick, 500);
  return outFile;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  const path = args.find(a => !a.startsWith('--'));
  const outIdx = args.indexOf('--out');
  if (!path) { console.error('usage: transcript.mjs <session.jsonl> [--follow] [--out dir]'); process.exit(1); }
  const out = run(path, { follow: args.includes('--follow'), outDir: outIdx >= 0 ? args[outIdx + 1] : undefined });
  console.error(`writing ${out}${args.includes('--follow') ? ' (following)' : ''}`);
}
