#!/usr/bin/env node
// Build a self-contained replay page (one HTML file, sessions embedded, no server).
//   node viewer/build-static.mjs <out.html> <events.jsonl>...
import { readFileSync, writeFileSync } from 'node:fs';
import { join, basename, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const pub = join(dirname(fileURLToPath(import.meta.url)), 'public');
const [out, ...files] = process.argv.slice(2);
if (!out || !files.length) { console.error('usage: build-static.mjs <out.html> <events.jsonl>...'); process.exit(1); }

const events = {}, sessions = [];
for (const f of files) {
  const evs = readFileSync(f, 'utf8').split('\n').filter(l => l.trim()).map(l => JSON.parse(l)).sort((a, b) => a.ts.localeCompare(b.ts));
  const id = basename(f);
  events[id] = evs;
  sessions.push({ id, project: evs[0]?.project || '', first: evs[0]?.ts, last: evs.at(-1)?.ts, count: evs.length, firstPrompt: evs.find(e => e.kind === 'task_start')?.label || '', live: false });
}
// Modules are concatenated into one inline module (top-level names don't collide).
const strip = (s) => s.replace(/^import .*$/gm, '').replace(/^export /gm, '');
const code = ['reducer.js', 'themes/kitchen.js', 'app.js'].map(f => `// ---- ${f}\n` + strip(readFileSync(join(pub, f), 'utf8'))).join('\n');
const data = JSON.stringify({ sessions, events }).replace(/</g, '\\u003c');
let html = readFileSync(join(pub, 'index.html'), 'utf8');
html = html.replace('<script type="module" src="app.js"></script>',
  `<script>window.AK_STATIC = ${data};</script>\n<script type="module">\n${code.replace(/<\/script/gi, '<\\/script')}\n</script>`);
if (!html.startsWith('<!DOCTYPE')) html = html.replace(/^<!doctype html>/i, '<!DOCTYPE html>');
writeFileSync(out, html);
console.log(`wrote ${out} (${(html.length / 1024).toFixed(0)} KB, ${sessions.length} sessions)`);
