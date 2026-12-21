// Stories: a portable recording of what agents did, with no art in it.
// Any theme can tell the same story. Format: JSON Lines, first line a header, then events.
//   {"type":"agent-story","v":1,"title":"...","exported_at":"...","events":N,"duration_ms":N,"redacted":false}
//   {"v":1,"ts":"...","kind":"tool_start",...}
// A plain events log (~/.agent-kitchen/events/*.jsonl) also opens as a story.

export const STORY_VERSION = 1;

// Generic wording used when redacting: keeps the shape of the story, drops the specifics.
const REDACTED_LABEL = {
  read: 'Read a file', edit: 'Edit a file', fix: 'Fix a file', test: 'Run the tests', run: 'Run a command',
  web: 'Look something up', review: 'Review changes', delegate: 'Hand off a task', think: 'Think',
};

export function redactEvent(e, n) {
  const out = { ...e, project: n.project, session_id: n.id(e.session_id), agent_id: n.agent(e.agent_id) };
  if (e.parent_agent_id) out.parent_agent_id = n.agent(e.parent_agent_id);
  if (e.kind === 'task_start') out.label = `Task ${++n.tasks}`;
  else if (e.kind === 'agent_spawn') out.label = 'Helper';
  else if (e.kind === 'agent_waiting') out.label = 'Needs input';
  else if (e.label !== undefined) out.label = REDACTED_LABEL[e.activity] || 'Work';
  const meta = {};
  if (e.meta?.tool) meta.tool = e.meta.tool;
  if (e.meta?.agent_type) meta.agent_type = e.meta.agent_type;
  if (e.kind === 'usage') { meta.model = e.meta?.model; meta.tokens = e.meta?.tokens; }
  out.meta = meta;
  return out;
}

export function toStory(events, { title = 'Untitled story', redact = false, now = new Date() } = {}) {
  const sorted = [...events].sort((a, b) => a.ts.localeCompare(b.ts));
  let body = sorted;
  if (redact) {
    const ids = new Map();
    const short = (prefix) => (x) => { if (!ids.has(x)) ids.set(x, `${prefix}${ids.size + 1}`); return ids.get(x); };
    const n = { project: 'project', id: short('s'), agent: (a) => a.split(':').map(short('a')).join(':'), tasks: 0 };
    body = sorted.map(e => redactEvent(e, n));
  }
  const header = {
    type: 'agent-story', v: STORY_VERSION, title,
    exported_at: now.toISOString(),
    events: body.length,
    duration_ms: body.length ? Date.parse(body.at(-1).ts) - Date.parse(body[0].ts) : 0,
    redacted: !!redact,
  };
  return [header, ...body].map(x => JSON.stringify(x)).join('\n') + '\n';
}

// Accepts a story file or a raw events log. Throws with a readable message if it's neither.
export function parseStory(text, fallbackTitle = 'Story') {
  let header = null;
  const events = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let o;
    try { o = JSON.parse(line); } catch { continue; }
    if (o.type === 'agent-story') { header = o; continue; }
    if (o && typeof o.kind === 'string' && typeof o.ts === 'string' && o.agent_id) events.push(o);
  }
  if (!events.length) throw new Error('no events found (expected a .story.jsonl or an events .jsonl)');
  if (header && header.v > STORY_VERSION) throw new Error(`story format v${header.v} is newer than this viewer`);
  events.sort((a, b) => a.ts.localeCompare(b.ts));
  return { header: header || { title: fallbackTitle, project: events[0].project }, events };
}
