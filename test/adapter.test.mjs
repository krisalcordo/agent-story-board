import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { toEvent, activityFor } from '../adapters/claude-code/hook.mjs';
import { TranscriptConverter } from '../adapters/claude-code/transcript.mjs';
import { initialState, reduce, activityAt } from '../viewer/public/core/scene.js';

const HOOK = join(dirname(fileURLToPath(import.meta.url)), '..', 'adapters', 'claude-code', 'hook.mjs');
const base = { session_id: 's1', cwd: '/proj', transcript_path: '/t.jsonl' };

test('activities map to stations', () => {
  assert.equal(activityFor('Read'), 'read');
  assert.equal(activityFor('Grep'), 'read');
  assert.equal(activityFor('Edit'), 'edit');
  assert.equal(activityFor('WebFetch'), 'web');
  assert.equal(activityFor('Agent'), 'delegate');
  assert.equal(activityFor('Task'), 'delegate');
  assert.equal(activityFor('Bash', { command: 'npm test' }), 'test');
  assert.equal(activityFor('Bash', { command: 'cd x && npx vitest run' }), 'test');
  assert.equal(activityFor('Bash', { command: 'pytest -q' }), 'test');
  assert.equal(activityFor('Bash', { command: 'ls -la' }), 'run');
  assert.equal(activityFor('mcp__foo__bar'), 'run');
});

test('orchestrator tool call', () => {
  const e = toEvent({ ...base, hook_event_name: 'PreToolUse', tool_name: 'Edit', tool_input: { file_path: '/proj/src/a.ts' }, tool_use_id: 'tu1' });
  assert.equal(e.kind, 'tool_start');
  assert.equal(e.agent_id, 's1');
  assert.equal(e.parent_agent_id, undefined);
  assert.equal(e.label, 'Edit src/a.ts');
  assert.equal(e.meta.tool_use_id, 'tu1');
});

test('sub agent tool call carries parent link', () => {
  const e = toEvent({ ...base, hook_event_name: 'PostToolUse', agent_id: 'abc', agent_type: 'Explore', tool_name: 'Read', tool_input: { file_path: '/proj/x' }, tool_response: {} });
  assert.equal(e.agent_id, 's1:abc');
  assert.equal(e.parent_agent_id, 's1');
  assert.equal(e.status, 'ok');
  assert.equal(e.meta.agent_type, 'Explore');
});

test('failed tool and failed test', () => {
  assert.equal(toEvent({ ...base, hook_event_name: 'PostToolUseFailure', tool_name: 'Bash', tool_input: { command: 'npm test' } }).status, 'error');
  assert.equal(toEvent({ ...base, hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'jest' }, tool_response: { exit_code: 1 } }).status, 'error');
  const piped = { stdout: 'not ok 1', stderr: '', interrupted: false, hiddenRunFailure: 'tests' };
  assert.equal(toEvent({ ...base, hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'npm test | tail' }, tool_response: piped }).status, 'error');
});

test('prompts are truncated, never stored whole', () => {
  const e = toEvent({ ...base, hook_event_name: 'UserPromptSubmit', prompt: 'x'.repeat(500) });
  assert.equal(e.kind, 'task_start');
  assert.ok(e.label.length <= 60);
  assert.equal(toEvent({ ...base, hook_event_name: 'UserPromptSubmit', prompt: '<agent-message from="x">report</agent-message>' }), null);
});

test('sub agent lifecycle and orchestrator stop', () => {
  assert.equal(toEvent({ ...base, hook_event_name: 'SubagentStart', agent_id: 'a', agent_type: 'Explore' }).kind, 'agent_spawn');
  const done = toEvent({ ...base, hook_event_name: 'SubagentStop', agent_id: 'a' });
  assert.equal(done.kind, 'agent_done');
  assert.equal(done.agent_id, 's1:a');
  assert.equal(toEvent({ ...base, hook_event_name: 'Stop' }).agent_id, 's1');
  assert.equal(toEvent({ ...base, hook_event_name: 'Notification', notification_type: 'auth_success' }), null);
  assert.equal(toEvent({ ...base, hook_event_name: 'Notification', notification_type: 'permission_prompt', message: 'Allow?' }).kind, 'agent_waiting');
});

test('hook script: silent, exits 0 on garbage, appends one line', () => {
  const home = mkdtempSync(join(tmpdir(), 'ak-'));
  const env = { ...process.env, AGENT_KITCHEN_HOME: home };
  const bad = spawnSync(process.execPath, [HOOK], { input: 'not json', env });
  assert.equal(bad.status, 0);
  assert.equal(bad.stdout.length, 0);
  const ok = spawnSync(process.execPath, [HOOK], { input: JSON.stringify({ ...base, hook_event_name: 'PreToolUse', tool_name: 'Read', tool_input: { file_path: '/proj/a' } }), env });
  assert.equal(ok.status, 0);
  assert.equal(ok.stdout.length, 0);
  const files = readdirSync(join(home, 'events'));
  assert.deepEqual(files, ['claude-code-s1.jsonl']);
  const lines = readFileSync(join(home, 'events', files[0]), 'utf8').trim().split('\n');
  assert.equal(lines.length, 1);
  assert.equal(JSON.parse(lines[0]).activity, 'read');
});

test('transcript converter links tool calls and results', () => {
  const c = new TranscriptConverter();
  const rec = (o) => ({ sessionId: 's1', cwd: '/proj', timestamp: '2026-12-21T10:00:00.000Z', ...o });
  const a = c.convert(rec({ type: 'user', origin: { kind: 'human' }, message: { content: 'Build the thing' } }));
  assert.deepEqual(a.map(e => e.kind), ['session_start', 'task_start']);
  const b = c.convert(rec({ type: 'assistant', message: { id: 'm1', content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'npm test' } }] } }));
  assert.equal(b[0].activity, 'test');
  const d = c.convert(rec({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', is_error: true }] } }));
  assert.equal(d[0].kind, 'tool_end');
  assert.equal(d[0].status, 'error');
  const s1 = c.convert(rec({ type: 'assistant', message: { id: 'm2', stop_reason: 'end_turn', content: [{ type: 'text', text: 'hi' }] } }));
  const s2 = c.convert(rec({ type: 'assistant', message: { id: 'm2', stop_reason: 'end_turn', content: [{ type: 'text', text: 'more' }] } }));
  assert.equal(s1.length + s2.length, 1, 'one Stop per assistant message');
});

test('scene: failing on failed test, fix after, clears on pass, helper leaves', () => {
  const t = (s) => `2026-12-21T10:00:${String(s).padStart(2, '0')}.000Z`;
  const ev = (s, o) => ({ v: 1, ts: t(s), source: 'x', project: '/p', session_id: 's', agent_id: 's', ...o });
  const st = initialState();
  reduce(st, ev(0, { kind: 'task_start', label: 'Login page' }));
  reduce(st, ev(1, { kind: 'agent_spawn', agent_id: 's:a', parent_agent_id: 's', label: 'helper' }));
  reduce(st, ev(2, { kind: 'tool_end', agent_id: 's:a', parent_agent_id: 's', activity: 'test', status: 'error' }));
  assert.equal(st.agents['s:a'].failing, true);
  reduce(st, ev(3, { kind: 'tool_start', agent_id: 's:a', parent_agent_id: 's', activity: 'edit' }));
  assert.equal(st.agents['s:a'].activity, 'fix');
  reduce(st, ev(4, { kind: 'tool_end', agent_id: 's:a', parent_agent_id: 's', activity: 'test', status: 'ok' }));
  assert.equal(st.agents['s:a'].failing, false);
  reduce(st, ev(5, { kind: 'agent_done', agent_id: 's:a', parent_agent_id: 's' }));
  assert.equal(activityAt(st.agents['s:a'], Date.parse(t(6))), 'leave');
  assert.equal(st.tasks[0].crew.has('s:a'), true);
  reduce(st, ev(6, { kind: 'agent_done' }));
  assert.equal(st.tasks[0].done, true);
});
