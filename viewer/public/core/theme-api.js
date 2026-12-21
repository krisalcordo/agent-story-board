// The theme contract. A theme is one ES module whose default export is an object
// shaped like DEFAULTS below plus the draw functions. See THEMES.md for a walkthrough.
import { ACTIVITIES } from './scene.js';

export const THEME_API_VERSION = 1;

// What the engine falls back to for anything a theme leaves out.
export const DEFAULTS = {
  apiVersion: 1,
  width: 320,              // logical pixels; the engine scales the canvas up
  height: 180,
  character: {
    height: 24,            // logical px from feet to top of head (bubbles go above this)
    crowdSpacing: 16,      // gap between characters sharing a spot
    walkSpeed: 70,         // logical px per second at 1x
    hitWidth: 10,          // half-width of the hover box
  },
  names: {
    lead: 'Lead',
    helpers: ['Bolt', 'Sprocket', 'Pixel', 'Gizmo', 'Rivet', 'Nibbles', 'Widget', 'Cog', 'Dash', 'Byte', 'Toast', 'Sizzle'],
    personalities: ['eager', 'grumpy', 'anxious perfectionist', 'chill', 'chatty', 'dramatic'],
  },
  // All on-page wording. Themes override any of it.
  vocab: {
    title: 'Agent Story Board',
    icon: '🎬',
    leadRole: 'lead',
    crew: 'Crew',
    tasks: 'tasks',
    noTasks: 'No tasks yet',
    crewIcon: '👥',
    legendTask: 'new task',
    legendJoin: 'helper joins',
    legendFail: 'failed',
    legendWait: 'needs you',
    till: 'Spend',
    failing: 'failing',
    done: 'finished',
    notes: {
      taskStart: 'Reading the task',
      joining: 'Joining in',
      leadIdle: 'Waiting for the next task',
      waiting: 'Needs you!',
      done: 'Done!',
    },
  },
  // Page colours around the stage.
  ui: {
    bg: '#1d1a24', panel: '#2a2633', ink: '#f4ecdf', dim: '#a39b8f', accent: '#ffd166',
    ticketBg: '#fffaf0', ticketInk: '#2b2b2b', ticketEdge: '#c92a2a', font: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace',
  },
};

const REQUIRED_FUNCTIONS = ['drawBackground', 'drawCharacter'];
const OPTIONAL_FUNCTIONS = ['drawEffects', 'drawForeground', 'load'];

const isPoint = (p) => p && Number.isFinite(p.x) && Number.isFinite(p.y);

// Returns a list of human-readable problems; empty means the theme is usable.
export function validateTheme(t) {
  const errs = [];
  if (!t || typeof t !== 'object') return ['theme module must `export default` an object'];
  if (!t.id || !/^[a-z0-9-]+$/.test(t.id)) errs.push('id: required, lowercase letters, digits and dashes');
  if (!t.name) errs.push('name: required');
  if (t.apiVersion && t.apiVersion > THEME_API_VERSION) errs.push(`apiVersion ${t.apiVersion} is newer than this viewer (${THEME_API_VERSION})`);
  const w = t.width ?? DEFAULTS.width, h = t.height ?? DEFAULTS.height;
  for (const f of REQUIRED_FUNCTIONS) if (typeof t[f] !== 'function') errs.push(`${f}: required function`);
  for (const f of OPTIONAL_FUNCTIONS) if (t[f] !== undefined && typeof t[f] !== 'function') errs.push(`${f}: must be a function if given`);
  if (!t.spots || typeof t.spots !== 'object') errs.push('spots: required, one {x, y, label} per activity');
  else for (const a of ACTIVITIES) {
    if (a === 'delegate' && !t.spots[a]) continue; // falls back to think
    const s = t.spots[a];
    if (!isPoint(s)) errs.push(`spots.${a}: missing {x, y}`);
    else if (s.x < 0 || s.y < 0 || s.x > w || s.y > h) errs.push(`spots.${a}: (${s.x}, ${s.y}) is outside ${w}x${h}`);
  }
  if (!isPoint(t.entrance)) errs.push('entrance: required {x, y} where new characters appear');
  if (!isPoint(t.leadHome)) errs.push('leadHome: required {x, y} where the lead stands while thinking');
  if (t.names?.helpers && (!Array.isArray(t.names.helpers) || !t.names.helpers.length)) errs.push('names.helpers: must be a non-empty array');
  return errs;
}

// Theme with every default filled in (deep enough for the known groups).
export function withDefaults(t) {
  return {
    ...DEFAULTS, ...t,
    character: { ...DEFAULTS.character, ...t.character },
    names: { ...DEFAULTS.names, ...t.names },
    vocab: { ...DEFAULTS.vocab, ...t.vocab, notes: { ...DEFAULTS.vocab.notes, ...t.vocab?.notes } },
    ui: { ...DEFAULTS.ui, ...t.ui },
    spots: { delegate: t.spots?.think, ...t.spots },
  };
}

// What a theme's draw functions receive for each character.
export function agentView(theme, a, activity) {
  const n = theme.names;
  return {
    id: a.id,
    isLead: a.isLead,
    seed: a.seed,
    name: a.isLead ? n.lead : n.helpers[a.seed % n.helpers.length],
    personality: a.isLead ? theme.vocab.leadRole : n.personalities[(a.seed >>> 8) % n.personalities.length],
    hue: a.seed % 360,
    activity,
    label: a.label || theme.vocab.notes[a.note] || '',
    status: a.status,
    failing: a.failing,
    waiting: a.waiting,
    done: a.done,
    erroredAt: a.errorAt,
    cost: a.cost,
    tokens: a.tokens,
  };
}
