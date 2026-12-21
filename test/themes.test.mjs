import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { validateTheme, withDefaults, agentView } from '../viewer/public/core/theme-api.js';
import { initialState, reduce } from '../viewer/public/core/scene.js';
import { BUILTIN_THEMES } from '../viewer/public/themes/index.js';
import { toStory, parseStory } from '../viewer/public/core/story.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

test('every built-in theme is listed, exists and passes the contract', async () => {
  for (const t of BUILTIN_THEMES) {
    const p = join(root, 'viewer/public', t.url);
    assert.ok(existsSync(p), `${t.id}: ${p} missing`);
    const mod = await import(pathToFileURL(p).href);
    assert.deepEqual(validateTheme(mod.default), [], t.id);
    assert.equal(mod.default.id, t.id);
  }
});

test('validator explains what is wrong', () => {
  const errs = validateTheme({ id: 'Bad Id', spots: { read: { x: 999, y: 1 } } });
  assert.ok(errs.some(e => e.startsWith('id:')));
  assert.ok(errs.some(e => e.includes('drawBackground')));
  assert.ok(errs.some(e => e.includes('spots.read') && e.includes('outside')));
  assert.ok(errs.some(e => e.includes('spots.edit')));
  assert.ok(errs.some(e => e.startsWith('entrance')));
});

test('the same scene state is named and worded by each theme', async () => {
  const st = initialState();
  const ev = (o) => ({ v: 1, ts: '2026-12-21T10:00:00.000Z', source: 'x', project: '/p', session_id: 's', agent_id: 's', ...o });
  reduce(st, ev({ kind: 'task_start', label: 'Login page' }));
  reduce(st, ev({ kind: 'agent_spawn', agent_id: 's:a', parent_agent_id: 's' }));
  const kitchen = withDefaults((await import('../viewer/public/themes/kitchen/theme.js')).default);
  const lead = agentView(kitchen, st.agents.s, 'think');
  assert.equal(lead.name, 'Head Chef');
  assert.equal(lead.label, kitchen.vocab.notes.taskStart);
  const helper = agentView(kitchen, st.agents['s:a'], 'enter');
  assert.ok(kitchen.names.helpers.includes(helper.name));
  const plain = withDefaults({ id: 'x', name: 'X', spots: {}, drawBackground() {}, drawCharacter() {} });
  assert.equal(agentView(plain, st.agents.s, 'think').name, 'Lead');
});

test('stories round-trip, and redaction drops specifics but keeps the shape', () => {
  const evs = [
    { v: 1, ts: '2026-12-21T10:00:00.000Z', source: 'claude-code', project: '/Users/kris/secret-app', session_id: 'abc', agent_id: 'abc', kind: 'task_start', label: 'Fix the billing bug for ACME' },
    { v: 1, ts: '2026-12-21T10:00:02.000Z', source: 'claude-code', project: '/Users/kris/secret-app', session_id: 'abc', agent_id: 'abc:x1', parent_agent_id: 'abc', kind: 'tool_start', activity: 'edit', label: 'Edit src/billing/acme.ts', meta: { tool: 'Edit', tool_use_id: 't' } },
  ];
  const plain = parseStory(toStory(evs, { title: 'T' }));
  assert.equal(plain.header.title, 'T');
  assert.deepEqual(plain.events, evs);
  const text = toStory(evs, { title: 'Shared', redact: true });
  assert.ok(!/kris|secret|ACME|billing|abc/i.test(text.split('\n').slice(1).join('\n')), text);
  const red = parseStory(text);
  assert.equal(red.header.redacted, true);
  assert.equal(red.events[1].parent_agent_id, red.events[0].agent_id);
  assert.equal(red.events[1].activity, 'edit');
  assert.equal(red.events[1].label, 'Edit a file');
  assert.throws(() => parseStory('hello\n{}'), /no events/);
});
