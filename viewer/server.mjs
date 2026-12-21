#!/usr/bin/env node
// Agent Story Board: local viewer process. Localhost only, no dependencies.
// Reads the event log in ~/.agent-kitchen/events/, serves the UI, the full
// history of each session (for replay), and a live stream of new events (SSE).
//
//   node viewer/server.mjs [--port 7777] [--transcript <session.jsonl> | --latest]
//
// --transcript / --latest also run the transcript adapter in-process, for
// sessions that started before hooks were installed.

import { createServer } from 'node:http';
import { readFileSync, readdirSync, statSync, existsSync, openSync, readSync, closeSync } from 'node:fs';
import { join, extname, basename, dirname } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { homeDir } from '../adapters/claude-code/hook.mjs';
import { run as runTranscript } from '../adapters/claude-code/transcript.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const PUBLIC = join(here, 'public');
const args = process.argv.slice(2);
const arg = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
const PORT = Number(arg('--port') || process.env.AGENT_KITCHEN_PORT || 7777);
const EVENTS = join(homeDir(), 'events');

function latestTranscript() {
  const root = join(homedir(), '.claude', 'projects');
  let best = null;
  if (!existsSync(root)) return null;
  for (const d of readdirSync(root)) {
    const dir = join(root, d);
    if (!statSync(dir).isDirectory()) continue;
    for (const f of readdirSync(dir)) {
      if (!f.endsWith('.jsonl')) continue;
      const p = join(dir, f); const m = statSync(p).mtimeMs;
      if (!best || m > best.m) best = { p, m };
    }
  }
  return best?.p || null;
}

const tp = arg('--transcript') || (args.includes('--latest') ? latestTranscript() : null);
if (tp) console.log(`following transcript ${tp} -> ${runTranscript(tp, { follow: true })}`);

function safeSession(name) {
  if (typeof name !== 'string' || !/^[A-Za-z0-9._-]+\.jsonl$/.test(name)) return null;
  const p = join(EVENTS, name);
  return existsSync(p) ? p : null;
}

function readLines(p, from = 0) {
  const size = statSync(p).size;
  if (size <= from) return { events: [], pos: from };
  const fd = openSync(p, 'r');
  const buf = Buffer.alloc(size - from);
  readSync(fd, buf, 0, buf.length, from);
  closeSync(fd);
  const text = buf.toString('utf8');
  const end = text.lastIndexOf('\n') + 1; // only complete lines
  const events = [];
  for (const l of text.slice(0, end).split('\n')) { if (l.trim()) { try { events.push(JSON.parse(l)); } catch {} } }
  return { events, pos: from + Buffer.byteLength(text.slice(0, end)) };
}

function listSessions() {
  if (!existsSync(EVENTS)) return [];
  return readdirSync(EVENTS).filter(f => f.endsWith('.jsonl')).map(f => {
    const p = join(EVENTS, f);
    const st = statSync(p);
    const { events } = readLines(p);
    const first = events[0], last = events[events.length - 1];
    return {
      id: f, project: first?.project || '', source: first?.source || '',
      first: first?.ts, last: last?.ts, count: events.length,
      firstPrompt: events.find(e => e.kind === 'task_start')?.label || '',
      live: Date.now() - st.mtimeMs < 120000,
    };
  }).filter(s => s.count).sort((a, b) => (b.last || '').localeCompare(a.last || ''));
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };

createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname === '/api/sessions') {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify(listSessions()));
    }
    if (url.pathname === '/api/events') {
      const p = safeSession(url.searchParams.get('session'));
      if (!p) { res.writeHead(404); return res.end(); }
      const { events, pos } = readLines(p);
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ events, pos }));
    }
    if (url.pathname === '/api/stream') {
      const p = safeSession(url.searchParams.get('session'));
      if (!p) { res.writeHead(404); return res.end(); }
      let pos = Number(url.searchParams.get('from') || 0);
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
      res.write(': hi\n\n');
      const timer = setInterval(() => {
        try {
          if (statSync(p).size < pos) pos = 0; // file was rebuilt
          const r = readLines(p, pos);
          pos = r.pos;
          if (r.events.length) res.write(`data: ${JSON.stringify(r.events)}\n\n`);
          else res.write(': ping\n\n');
        } catch {}
      }, 400);
      req.on('close', () => clearInterval(timer));
      return;
    }
    const rel = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    const file = join(PUBLIC, rel);
    if (!file.startsWith(PUBLIC) || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' });
    res.end(readFileSync(file));
  } catch (e) {
    res.writeHead(500); res.end(String(e));
  }
}).listen(PORT, '127.0.0.1', () => console.log(`Agent Story Board viewer: http://localhost:${PORT}  (events: ${EVENTS})`));
