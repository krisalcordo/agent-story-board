// Core scene state: a pure fold from common events to "who is where doing what".
// Theme-agnostic: no names, no wording, no art. Themes decide how all of this looks.
// State at time t = the events up to t folded through reduce(), which is what makes seek/rewind work.

// Every activity a theme must place on screen (see core/theme-api.js).
export const ACTIVITIES = ['read', 'edit', 'test', 'run', 'web', 'review', 'think', 'fix', 'delegate', 'enter', 'leave'];

import { costOf, totalTokens } from './pricing.js';

const THINK_AFTER_MS = 4000;

// Stable 32-bit hash; themes use agent.seed to pick names, colours, personalities.
export function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export function initialState() {
  return {
    agents: {}, order: [], tasks: [], t: null, sessionEnded: false,
    // Running token use and estimated cost (see core/pricing.js). days are local dates.
    spend: { cost: 0, tokens: 0, unpriced: 0, byModel: {}, days: {} },
  };
}

function ensureAgent(s, ev, id, parent) {
  if (!s.agents[id]) {
    const isLead = !parent;
    s.agents[id] = {
      id, parent: parent || null, isLead,
      seed: hash(id),
      activity: isLead ? 'think' : 'enter',
      label: '',
      note: null,            // a stock situation ('taskStart', 'joining', 'leadIdle', 'done'); the theme words it
      status: 'ok', failing: false, waiting: false, done: false,
      spawnedAt: ev.ts, lastToolAt: ev.ts, doneAt: null, errorAt: null,
      lastFailedTest: false, task: null, toolCount: 0,
      cost: 0, tokens: 0, model: null,
    };
    s.order.push(id);
  }
  return s.agents[id];
}

function currentTask(s) {
  for (let i = s.tasks.length - 1; i >= 0; i--) if (!s.tasks[i].done) return s.tasks[i];
  return null;
}

// Mutating fold for speed; callers own the state object (use initialState() per replay).
export function reduce(s, ev) {
  s.t = ev.ts;
  const lead = ev.parent_agent_id || ev.agent_id;
  ensureAgent(s, ev, lead, null);
  const a = ev.parent_agent_id ? ensureAgent(s, ev, ev.agent_id, ev.parent_agent_id) : s.agents[ev.agent_id];
  const say = (label, note = null) => { a.label = label || ''; a.note = label ? null : note; };

  switch (ev.kind) {
    case 'session_start':
      s.sessionEnded = false;
      break;
    case 'session_end':
      s.sessionEnded = true;
      for (const x of Object.values(s.agents)) { x.done = true; x.doneAt ??= ev.ts; }
      break;
    case 'task_start': {
      const prev = currentTask(s);
      if (prev) { prev.done = true; prev.doneAt = ev.ts; }
      s.tasks.push({ id: s.tasks.length + 1, label: ev.label || '', startedAt: ev.ts, done: false, doneAt: null, crew: new Set() });
      a.activity = 'think'; a.waiting = false; a.done = false;
      say('', 'taskStart');
      break;
    }
    case 'agent_spawn': {
      a.activity = 'enter'; a.done = false;
      say(ev.label, 'joining');
      const tk = currentTask(s);
      if (tk) { tk.crew.add(a.id); a.task = tk.id; }
      break;
    }
    case 'tool_start': {
      let act = ev.activity || 'run';
      if (act === 'edit' && a.lastFailedTest) act = 'fix';
      a.activity = act; a.lastToolAt = ev.ts; a.waiting = false; a.toolCount++; a.status = 'ok';
      say(ev.label || act);
      const tk = currentTask(s);
      if (tk && !a.isLead) tk.crew.add(a.id);
      break;
    }
    case 'tool_end': {
      a.lastToolAt = ev.ts;
      if (ev.activity === 'test') {
        a.lastFailedTest = ev.status === 'error';
        a.failing = ev.status === 'error';
      } else if (ev.status === 'error') {
        a.errorAt = ev.ts;
      }
      a.status = ev.status || 'ok';
      break;
    }
    case 'usage': {
      const t = ev.meta?.tokens || {};
      const model = ev.meta?.model || 'unknown';
      const n = totalTokens(t), c = costOf(model, t);
      const sp = s.spend;
      const d = new Date(ev.ts);
      const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const m = (sp.byModel[model] ??= { cost: 0, tokens: 0, priced: c != null });
      const dd = (sp.days[day] ??= { cost: 0, tokens: 0 });
      a.tokens += n; a.model = model; sp.tokens += n; m.tokens += n; dd.tokens += n;
      if (c == null) sp.unpriced += n;
      else { a.cost += c; sp.cost += c; m.cost += c; dd.cost += c; }
      const tk = currentTask(s);
      if (tk) { tk.cost = (tk.cost || 0) + (c || 0); }
      break;
    }
    case 'agent_waiting':
      a.waiting = true;
      say(ev.label, 'waiting');
      break;
    case 'agent_error':
      a.status = 'error'; a.errorAt = ev.ts;
      break;
    case 'agent_done':
      if (a.isLead) {
        a.activity = 'think'; a.waiting = false;
        say('', 'leadIdle');
        const tk = currentTask(s);
        if (tk) { tk.done = true; tk.doneAt = ev.ts; }
      } else {
        a.done = true; a.activity = 'leave'; a.doneAt = ev.ts;
        say('', 'done');
      }
      break;
  }
  return s;
}

// Derived view at clock time `nowMs`: helpers with nothing to do drift back to think.
export function activityAt(agent, nowMs) {
  if (agent.done) return 'leave';
  if (agent.activity === 'enter') return 'enter';
  if (!agent.isLead && agent.activity !== 'think' && nowMs - Date.parse(agent.lastToolAt) > THINK_AFTER_MS) return 'think';
  return agent.activity;
}

export function stateAt(events, uptoIndex) {
  const s = initialState();
  for (let i = 0; i <= uptoIndex && i < events.length; i++) reduce(s, events[i]);
  return s;
}
