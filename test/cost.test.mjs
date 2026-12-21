import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, appendFileSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { costOf, tokensFromUsage, priceFor } from '../viewer/public/core/pricing.js';
import { usageEvent, scanUsage } from '../adapters/claude-code/hook.mjs';
import { TranscriptConverter } from '../adapters/claude-code/transcript.mjs';
import { initialState, reduce } from '../viewer/public/core/scene.js';
import { toStory, parseStory } from '../viewer/public/core/story.js';

const usage = { input_tokens: 2, output_tokens: 1000, cache_creation_input_tokens: 40000, cache_read_input_tokens: 60000, cache_creation: { ephemeral_1h_input_tokens: 40000, ephemeral_5m_input_tokens: 0 } };
const rec = (id, model = 'claude-opus-5-5', extra = {}) => ({ type: 'assistant', sessionId: 's1', cwd: '/p', timestamp: '2026-12-21T10:00:00.000Z', message: { id, model, usage, content: [] }, ...extra });

test('prices: opus 5.5 with 1h cache write and reads', () => {
  const t = tokensFromUsage(usage);
  assert.deepEqual(t, { input: 2, output: 1000, write5m: 0, write1h: 40000, read: 60000 });
  // 2*4 + 1000*20 + 40000*8 + 60000*0.2 = 8 + 20000 + 320000 + 12000 = 352008 per 1e6
  assert.ok(Math.abs(costOf('claude-opus-5-5', t) - 0.352008) < 1e-9);
  assert.equal(costOf('some-future-model', t), null);
  assert.ok(priceFor('claude-opus-5-5[1m]'));
});

test('prices: haiku switches to the long-context rate over 100K prompt tokens', () => {
  const short = costOf('claude-haiku-5-5', { input: 1000, output: 1000 });
  assert.ok(Math.abs(short - (1000 * 0.10 + 1000 * 0.50) / 1e6) < 1e-12);
  const long = costOf('claude-haiku-5-5', { input: 150000, output: 1000 });
  assert.ok(Math.abs(long - (150000 * 0.50 + 1000 * 2.50) / 1e6) < 1e-12);
});

test('usage events: skip synthetic and empty, tag sub agents', () => {
  assert.equal(usageEvent(rec('m1', '<synthetic>'), 's1', '/p'), null);
  const e = usageEvent(rec('m2'), 's1', '/p', 'abc');
  assert.equal(e.kind, 'usage');
  assert.equal(e.agent_id, 's1:abc');
  assert.equal(e.parent_agent_id, 's1');
  assert.equal(e.meta.tokens.write1h, 40000);
});

test('hook scanner: incremental, counts each message once, survives split records', () => {
  const home = mkdtempSync(join(tmpdir(), 'ak-'));
  const tp = join(home, 'session.jsonl');
  // one message split over two records (same id + usage), then a second message
  writeFileSync(tp, JSON.stringify(rec('m1')) + '\n' + JSON.stringify(rec('m1')) + '\n');
  assert.equal(scanUsage(tp, 's1', '/p', null, home), 1);
  assert.equal(scanUsage(tp, 's1', '/p', null, home), 0, 'nothing new');
  appendFileSync(tp, JSON.stringify(rec('m1')) + '\n' + JSON.stringify(rec('m2')) + '\n' + '{"type":"assist'); // partial line at the end
  assert.equal(scanUsage(tp, 's1', '/p', null, home), 1);
  const lines = readFileSync(join(home, 'events', readdirSync(join(home, 'events'))[0]), 'utf8').trim().split('\n');
  assert.equal(lines.length, 2);
});

test('transcript adapter emits one usage event per message', () => {
  const c = new TranscriptConverter();
  const a = c.convert(rec('m1')), b = c.convert(rec('m1'));
  assert.equal([...a, ...b].filter(e => e.kind === 'usage').length, 1);
});

test('tally: per agent, per model, per day, per task; unknown models counted but unpriced', () => {
  const st = initialState();
  const ev = (o) => ({ v: 1, ts: '2026-12-21T10:00:00.000Z', source: 'x', project: '/p', session_id: 's', agent_id: 's', ...o });
  reduce(st, ev({ kind: 'task_start', label: 'T' }));
  reduce(st, ev({ kind: 'usage', meta: { model: 'claude-opus-5-5', tokens: { input: 1e6 } } }));
  reduce(st, ev({ kind: 'usage', agent_id: 's:a', parent_agent_id: 's', meta: { model: 'claude-haiku-5-5', tokens: { output: 1e6 } } }));
  reduce(st, ev({ kind: 'usage', meta: { model: 'mystery', tokens: { output: 10 } } }));
  assert.ok(Math.abs(st.spend.cost - 4.5) < 1e-9);
  assert.ok(Math.abs(st.agents.s.cost - 4) < 1e-9);
  assert.ok(Math.abs(st.agents['s:a'].cost - 0.5) < 1e-9);
  assert.equal(st.spend.unpriced, 10);
  assert.equal(Object.keys(st.spend.days).length, 1);
  assert.ok(Math.abs(st.tasks[0].cost - 4.5) < 1e-9);
});

test('redacted stories keep usage numbers', () => {
  const evs = [{ v: 1, ts: '2026-12-21T10:00:00.000Z', source: 'x', project: '/secret', session_id: 's', agent_id: 's', kind: 'usage', meta: { model: 'claude-opus-5-5', message_id: 'msg_x', tokens: { input: 5 } } }];
  const out = parseStory(toStory(evs, { redact: true })).events[0];
  assert.deepEqual(out.meta, { model: 'claude-opus-5-5', tokens: { input: 5 } });
});
