#!/usr/bin/env node
// Turn a recorded events log into a shareable story file any theme can tell.
//   node tools/export-story.mjs <events.jsonl> <out.story.jsonl> --title "..." [--no-redact]
import { readFileSync, writeFileSync } from 'node:fs';
import { parseStory, toStory } from '../viewer/public/core/story.js';

const args = process.argv.slice(2);
const [src, out] = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--title');
const ti = args.indexOf('--title');
if (!src || !out) { console.error('usage: export-story.mjs <events.jsonl> <out.story.jsonl> [--title "..."] [--no-redact]'); process.exit(2); }
const { events } = parseStory(readFileSync(src, 'utf8'));
const text = toStory(events, { title: ti >= 0 ? args[ti + 1] : 'Untitled story', redact: !args.includes('--no-redact') });
writeFileSync(out, text);
console.log(`wrote ${out}: ${events.length} events${args.includes('--no-redact') ? '' : ' (redacted)'}`);
