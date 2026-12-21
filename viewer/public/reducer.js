// Scene state: a pure reducer from common events to "who is where doing what".
// Knows nothing about art. State at time t = events up to t folded through reduce().

export const NAMES = ['Bolt', 'Sprocket', 'Pixel', 'Gizmo', 'Rivet', 'Nibbles', 'Widget', 'Cog', 'Dash', 'Byte', 'Toast', 'Sizzle'];
export const PERSONALITIES = ['eager', 'grumpy', 'anxious perfectionist', 'chill', 'chatty', 'dramatic'];

function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export function nameFor(agentId, isLead) {
  if (isLead) return 'Head Chef';
  const h = hash(agentId);
  return NAMES[h % NAMES.length];
}

export function initialState() {
  return { agents: {}, order: [], tickets: [], t: null, sessionEnded: false };
}

const THINK_AFTER_MS = 4000;

function ensureAgent(s, ev, id, parent) {
  if (!s.agents[id]) {
    const isLead = !parent;
    s.agents[id] = {
      id, parent: parent || null, isLead,
      name: nameFor(id, isLead),
      personality: PERSONALITIES[hash(id + 'p') % PERSONALITIES.length],
      color: hash(id) % 360,
      activity: isLead ? 'think' : 'enter',
      label: '', status: 'ok', onFire: false, waiting: false,
      done: false, spawnedAt: ev.ts, lastToolAt: ev.ts, lastFailedTest: false,
      ticket: null, toolCount: 0, errorFlashAt: null,
    };
    s.order.push(id);
  }
  return s.agents[id];
}

function currentTicket(s) {
  for (let i = s.tickets.length - 1; i >= 0; i--) if (!s.tickets[i].done) return s.tickets[i];
  return null;
}

// Mutating fold for speed; callers own the state object (use initialState() per replay).
export function reduce(s, ev) {
  s.t = ev.ts;
  const lead = ev.parent_agent_id || ev.agent_id;
  ensureAgent(s, ev, lead, null);
  const a = ev.parent_agent_id ? ensureAgent(s, ev, ev.agent_id, ev.parent_agent_id) : s.agents[ev.agent_id];

  switch (ev.kind) {
    case 'session_start':
      s.sessionEnded = false;
      break;
    case 'session_end':
      s.sessionEnded = true;
      for (const x of Object.values(s.agents)) x.done = true;
      break;
    case 'task_start': {
      const prev = currentTicket(s);
      if (prev) { prev.done = true; prev.doneAt = ev.ts; }
      s.tickets.push({ id: s.tickets.length + 1, label: ev.label || 'New order', startedAt: ev.ts, done: false, chefs: new Set() });
      a.activity = 'think'; a.label = 'Reading the order'; a.waiting = false; a.done = false;
      break;
    }
    case 'agent_spawn': {
      a.activity = 'enter'; a.label = ev.label || 'Joining the kitchen'; a.done = false;
      const tk = currentTicket(s);
      if (tk) { tk.chefs.add(a.id); a.ticket = tk.id; }
      break;
    }
    case 'tool_start': {
      let act = ev.activity || 'run';
      if (act === 'edit' && a.lastFailedTest) act = 'fix';
      a.activity = act; a.label = ev.label || ''; a.lastToolAt = ev.ts; a.waiting = false; a.toolCount++;
      a.status = 'ok';
      const tk = currentTicket(s);
      if (tk && !a.isLead) tk.chefs.add(a.id);
      break;
    }
    case 'tool_end': {
      a.lastToolAt = ev.ts;
      if (ev.activity === 'test') {
        a.lastFailedTest = ev.status === 'error';
        a.onFire = ev.status === 'error';
      } else if (ev.status === 'error') {
        a.errorFlashAt = ev.ts;
      }
      a.status = ev.status || 'ok';
      break;
    }
    case 'agent_waiting':
      a.waiting = true; a.label = ev.label || 'Needs you!';
      break;
    case 'agent_error':
      a.status = 'error'; a.errorFlashAt = ev.ts;
      break;
    case 'agent_done':
      if (a.isLead) {
        a.activity = 'think'; a.label = 'Waiting for the next order'; a.waiting = false;
        const tk = currentTicket(s);
        if (tk) { tk.done = true; tk.doneAt = ev.ts; }
      } else {
        a.done = true; a.activity = 'leave'; a.label = 'Order up!'; a.doneAt = ev.ts;
      }
      break;
  }
  return s;
}

// Derived view at clock time `now` (ms): idle agents drift to the ticket rail to think.
export function activityAt(agent, nowMs) {
  if (agent.done) return 'leave';
  if (agent.activity === 'enter') return 'enter';
  if (!agent.isLead && nowMs - Date.parse(agent.lastToolAt) > THINK_AFTER_MS && agent.activity !== 'think') return 'think';
  return agent.activity;
}

export function stateAt(events, uptoIndex) {
  const s = initialState();
  for (let i = 0; i <= uptoIndex && i < events.length; i++) reduce(s, events[i]);
  return s;
}
