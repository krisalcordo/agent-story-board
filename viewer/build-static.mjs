#!/usr/bin/env node
// Build a self-contained replay page: one HTML file with the engine, every built-in
// theme and the given stories or event logs embedded. No server needed.
//   node viewer/build-static.mjs <out.html> <story-or-events.jsonl>...
import { readFileSync, writeFileSync } from 'node:fs';
import { join, basename, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseStory } from './public/core/story.js';
import { BUILTIN_THEMES } from './public/themes/index.js';

const pub = join(dirname(fileURLToPath(import.meta.url)), 'public');
const [out, ...files] = process.argv.slice(2);
if (!out || !files.length) { console.error('usage: build-static.mjs <out.html> <story-or-events.jsonl>...'); process.exit(1); }

const events = {}, sessions = [];
for (const f of files) {
  const { header, events: evs } = parseStory(readFileSync(f, 'utf8'), basename(f));
  const id = basename(f);
  events[id] = evs;
  sessions.push({
    id, project: header.project || evs[0]?.project || '', first: evs[0]?.ts, last: evs.at(-1)?.ts, count: evs.length,
    firstPrompt: header.type === 'agent-story' ? header.title : (evs.find(e => e.kind === 'task_start')?.label || ''), live: false,
  });
}

// Core modules share one module scope (their top-level names don't collide); imports/exports are stripped.
const strip = (s) => s.replace(/^import [\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '').replace(/^export (?=(const|let|function|async|class))/gm, '');
const core = ['core/pixel.js', 'core/pricing.js', 'core/scene.js', 'core/theme-api.js', 'core/story.js', 'themes/index.js'];
// Each theme gets its own function scope, so themes can't clash with each other.
const themes = BUILTIN_THEMES.map(t => {
  const src = strip(readFileSync(join(pub, t.url.replace(/^\//, '')), 'utf8')).replace(/^export default\s+/m, 'return ');
  return `// ---- theme ${t.id}\nwindow.AK_THEMES[${JSON.stringify(t.id)}] = (() => {\n${src}\n})();`;
});
const code = [
  ...core.map(f => `// ---- ${f}\n` + strip(readFileSync(join(pub, f), 'utf8'))),
  'window.AK_THEMES = {};',
  ...themes,
  '// ---- core/app.js\n' + strip(readFileSync(join(pub, 'core/app.js'), 'utf8')),
].join('\n');

const data = JSON.stringify({ sessions, events }).replace(/</g, '\\u003c');
let html = readFileSync(join(pub, 'index.html'), 'utf8');
const tag = '<script type="module" src="core/app.js"></script>';
if (!html.includes(tag)) throw new Error('index.html no longer loads core/app.js; update build-static.mjs');
html = html.replace(tag, () => `<script>window.AK_STATIC = ${data};</script>\n<script type="module">\n${code.replace(/<\/script/gi, '<\\/script')}\n</script>`);
html = html.replace(/^<!doctype html>/i, '<!DOCTYPE html>');
writeFileSync(out, html);
console.log(`wrote ${out} (${(html.length / 1024).toFixed(0)} KB, ${sessions.length} stories, ${BUILTIN_THEMES.length} themes)`);
