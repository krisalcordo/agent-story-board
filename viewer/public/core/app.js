// Agent Story Board engine: timeline, playback, movement and page chrome.
// Knows nothing about any art style: everything visual comes from the active theme.
import { initialState, reduce, activityAt } from './scene.js';
import { validateTheme, withDefaults, agentView } from './theme-api.js';
import { BUILTIN_THEMES } from '../themes/index.js';
import { parseStory, toStory } from './story.js';
import { formatUsd, formatTokens, PRICES_AS_OF } from './pricing.js';

const MAX_GAP = 4000;            // squeeze idle gaps longer than this (ms of event time)
const SPEEDS = [1, 2, 4, 8, 16];
const SCALE = 3;
const $ = (id) => document.getElementById(id);

// Static mode: a self-contained replay page (see viewer/build-static.mjs).
const STATIC = window.AK_STATIC || null;
const api = {
  sessions: async () => STATIC ? STATIC.sessions : (await fetch('/api/sessions')).json(),
  events: async (id) => STATIC || id.startsWith('file:') ? { events: localStories[id] || STATIC?.events[id] || [], pos: 0 } : (await fetch(`/api/events?session=${encodeURIComponent(id)}`)).json(),
  themes: async () => {
    if (STATIC) return Object.values(window.AK_THEMES || {}).map(t => ({ id: t.id, name: t.name }));
    try { return await (await fetch('/api/themes')).json(); } catch { return BUILTIN_THEMES; }
  },
};
const localStories = {};
const localSessions = [];

const cv = $('cv'), ctx = cv.getContext('2d');
let theme = null;
let events = [], vt = [], seen = new Set();
let state = initialState(), applied = -1, clock = 0;
let playing = false, speedIdx = 0, live = false, sessionLive = false;
let session = null, es = null, jumped = true;
const sprites = new Map();

const keyOf = (e) => [e.ts, e.kind, e.agent_id, e.label, e.meta?.tool_use_id].join('|');
const vEnd = () => (vt.length ? vt[vt.length - 1] : 0);
const fmt = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- themes ----------
async function importTheme(id) {
  if (STATIC) return window.AK_THEMES?.[id];
  const list = await api.themes();
  const entry = list.find(t => t.id === id);
  if (!entry) return null;
  return (await import(entry.url)).default;
}

function showBanner(msg) {
  $('banner').textContent = msg;
  $('banner').style.display = msg ? '' : 'none';
}

async function useTheme(id) {
  let raw = null, problem = '';
  try { raw = await importTheme(id); } catch (e) { problem = `Theme "${id}" failed to load: ${e.message}`; }
  const errs = raw ? validateTheme(raw) : [problem || `No theme "${id}"`];
  if (errs.length) {
    showBanner(`Theme "${id}" can't be used: ${errs.join('; ')}. Showing the kitchen instead.`);
    if (id !== 'kitchen') return useTheme('kitchen');
    return;
  }
  const next = withDefaults(raw);
  try { await next.load?.(); } catch (e) { showBanner(`Theme "${id}" load() failed: ${e.message}`); return id !== 'kitchen' && useTheme('kitchen'); }
  theme = next;
  if (!problem) showBanner('');
  cv.width = theme.width * SCALE; cv.height = theme.height * SCALE;
  ctx.imageSmoothingEnabled = false;
  $('stage').style.aspectRatio = `${theme.width} / ${theme.height}`;
  $('stage').style.setProperty('--ar', String(theme.width / theme.height));
  const root = document.documentElement.style;
  for (const [k, v] of Object.entries(theme.ui)) root.setProperty('--' + k, v);
  const V = theme.vocab;
  document.title = `${V.title} · Agent Story Board`;
  $('title').textContent = `${V.icon} ${V.title}`;
  $('crew-h').textContent = V.crew;
  $('lg-task').textContent = V.legendTask; $('lg-join').textContent = V.legendJoin;
  $('lg-fail').textContent = V.legendFail; $('lg-wait').textContent = V.legendWait;
  $('themes').value = theme.id;
  try { localStorage.setItem('ak-theme', theme.id); } catch {}
  sprites.clear(); jumped = true;
}

async function fillThemePicker() {
  const list = await api.themes();
  $('themes').innerHTML = list.map(t => `<option value="${esc(t.id)}">${esc(t.name || t.id)}${t.user ? ' (yours)' : ''}</option>`).join('');
  return list;
}
$('themes').onchange = (e) => useTheme(e.target.value);

// ---------- events and the clock ----------
function recomputeVt() {
  vt = events.map(() => 0);
  for (let i = 1; i < events.length; i++) {
    const gap = Math.max(0, Date.parse(events[i].ts) - Date.parse(events[i - 1].ts));
    vt[i] = vt[i - 1] + Math.min(gap, MAX_GAP);
  }
}

function addEvents(list) {
  let added = 0, outOfOrder = false;
  for (const e of list) {
    const k = keyOf(e);
    if (seen.has(k)) continue;
    seen.add(k);
    if (events.length && e.ts < events[events.length - 1].ts) outOfOrder = true;
    events.push(e); added++;
  }
  if (!added) return;
  if (outOfOrder) { events.sort((a, b) => a.ts.localeCompare(b.ts)); rebuild(); }
  recomputeVt();
  drawMarkers();
}

function rebuild() { state = initialState(); applied = -1; }

function seek(c) {
  c = Math.max(0, Math.min(c, vEnd()));
  if (c < clock || applied >= events.length) rebuild();
  if (Math.abs(c - clock) > 1500) jumped = true;
  while (applied + 1 < events.length && vt[applied + 1] <= c) reduce(state, events[++applied]);
  clock = c;
}

function nowMs() {
  if (live) return Date.now();
  if (applied < 0) return events.length ? Date.parse(events[0].ts) : Date.now();
  return Date.parse(events[applied].ts) + (clock - vt[applied]);
}

function setMode() {
  $('mode').textContent = live ? 'LIVE' : 'REPLAY';
  $('mode').className = 'pill ' + (live ? 'live' : 'replay');
  $('live').classList.toggle('on', live);
  $('play').textContent = playing || live ? '⏸' : '▶';
}
function goLive() { live = true; playing = false; seek(vEnd()); setMode(); }
function pause() { live = false; playing = false; setMode(); }

// ---------- timeline ----------
function drawMarkers() {
  const end = vEnd() || 1;
  const html = [];
  events.forEach((e, i) => {
    let c = null;
    if (e.kind === 'task_start') c = 'task';
    else if (e.kind === 'agent_spawn') c = 'spawn';
    else if (e.kind === 'agent_waiting') c = 'wait';
    else if (e.kind === 'tool_end' && e.status === 'error') c = 'fail';
    if (c) html.push(`<div class="mk ${c}" style="left:${(vt[i] / end) * 100}%" title="${esc(e.label || e.kind)}"></div>`);
  });
  $('markers').innerHTML = html.join('');
}

function updateBar() {
  const p = (clock / (vEnd() || 1)) * 100;
  $('fill').style.width = p + '%';
  $('head').style.left = p + '%';
  const wall = applied >= 0 ? new Date(events[applied].ts).toLocaleTimeString() : '';
  $('time').textContent = `${fmt(clock)} / ${fmt(vEnd())}${wall ? ' · ' + wall : ''}`;
}

function barSeek(ev) {
  const r = $('bar').getBoundingClientRect();
  const f = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width));
  live = false;
  seek(f * vEnd());
  setMode();
}
$('bar').addEventListener('pointerdown', (ev) => {
  const wasPlaying = playing; playing = false; barSeek(ev);
  const move = (e) => barSeek(e);
  const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); playing = wasPlaying; setMode(); };
  addEventListener('pointermove', move); addEventListener('pointerup', up);
});
$('play').onclick = () => {
  if (live || playing) pause();
  else { if (clock >= vEnd()) seek(0); playing = true; setMode(); }
};
$('restart').onclick = () => { live = false; seek(0); setMode(); };
$('speed').onclick = () => { speedIdx = (speedIdx + 1) % SPEEDS.length; $('speed').textContent = SPEEDS[speedIdx] + '×'; };
$('live').onclick = () => goLive();
addEventListener('keydown', (e) => {
  if (e.target.tagName === 'SELECT' || e.target.tagName === 'INPUT') return;
  if (e.code === 'Space') { e.preventDefault(); $('play').click(); }
  if (e.code === 'ArrowLeft') { live = false; seek(clock - 5000); setMode(); }
  if (e.code === 'ArrowRight') { seek(clock + 5000); }
});

// ---------- stage ----------
function visibleAgents(now) {
  return state.order.map(id => state.agents[id]).filter(a => a.isLead || !a.done || now - Date.parse(a.doneAt) < 6000);
}

function targetFor(a, act, slot, n) {
  if (a.isLead && (act === 'think' || act === 'delegate')) return { ...theme.leadHome };
  const s = theme.spots[act] || theme.spots.run;
  return { x: s.x + (slot - (n - 1) / 2) * theme.character.crowdSpacing, y: s.y };
}

let lastFrame = performance.now(), lastPanel = 0;
function tick(t) {
  requestAnimationFrame(tick);
  const dt = Math.min(100, t - lastFrame); lastFrame = t;
  if (!theme) return;
  if (live) seek(vEnd());
  else if (playing) {
    const nc = clock + dt * SPEEDS[speedIdx];
    if (nc >= vEnd()) { seek(vEnd()); if (sessionLive) goLive(); else { playing = false; setMode(); } }
    else seek(nc);
  }
  const now = nowMs();
  const agents = visibleAgents(now);
  const acts = new Map(agents.map(a => [a.id, activityAt(a, now)]));
  const groups = {};
  for (const a of agents) (groups[acts.get(a.id)] ??= []).push(a.id);

  const step = theme.character.walkSpeed * (live ? 1 : SPEEDS[speedIdx]) * dt / 1000;
  const busy = {};
  for (const a of agents) {
    const act = acts.get(a.id), g = groups[act];
    const tgt = targetFor(a, act, g.indexOf(a.id), g.length);
    let sp = sprites.get(a.id);
    if (!sp) { sp = a.isLead ? { ...theme.leadHome } : { ...theme.entrance }; sp.facing = 1; sprites.set(a.id, sp); }
    if (jumped) { sp.x = tgt.x; sp.y = tgt.y; }
    const dx = tgt.x - sp.x, dy = tgt.y - sp.y, d = Math.hypot(dx, dy);
    if (d > step) { sp.x += dx / d * step; sp.y += dy / d * step; sp.walking = true; if (Math.abs(dx) > 0.5) sp.facing = dx > 0 ? 1 : -1; }
    else { sp.x = tgt.x; sp.y = tgt.y; sp.walking = false; }
    sp.act = act;
    if (!sp.walking && act !== 'think' && act !== 'enter' && act !== 'leave') busy[act] = true;
  }
  jumped = false;

  const views = agents.map(a => agentView(theme, a, acts.get(a.id)));
  const scene = { t, width: theme.width, height: theme.height, busy, openTasks: state.tasks.filter(k => !k.done).length, failing: views.some(v => v.failing), agents: views, spend: { cost: state.spend.cost, tokens: state.spend.tokens } };
  ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
  ctx.clearRect(0, 0, theme.width, theme.height);
  safeDraw(() => theme.drawBackground(ctx, scene));
  const order = views.map((v, i) => [v, agents[i]]).sort((p, q) => sprites.get(p[1].id).y - sprites.get(q[1].id).y);
  for (const [v, a] of order) {
    const sp = sprites.get(a.id);
    const alpha = a.done && !sp.walking ? Math.max(0, 1 - (now - Date.parse(a.doneAt)) / 6000) : 1;
    const pose = { x: sp.x, y: sp.y, t, walking: !!sp.walking, working: !sp.walking && !!busy[sp.act], facing: sp.facing, alpha };
    safeDraw(() => theme.drawCharacter(ctx, v, pose));
    if (theme.drawEffects) safeDraw(() => theme.drawEffects(ctx, scene, v, pose));
  }
  if (theme.drawForeground) safeDraw(() => theme.drawForeground(ctx, scene));
  ctx.globalAlpha = 1;

  drawOverlay(order, now);
  updateBar();
  if (t - lastPanel > 250) { lastPanel = t; drawTasks(now); drawPanel(now); }
}

// A broken theme draw call must not stop playback; report it once.
let drawErr = null;
function safeDraw(fn) {
  try { fn(); } catch (e) {
    ctx.globalAlpha = 1;
    if (!drawErr) { drawErr = e; showBanner(`Theme "${theme.id}" draw error: ${e.message}`); console.error(e); }
  }
}

function drawOverlay(order, now) {
  const html = [];
  const H = theme.character.height;
  for (const [v, a] of order) {
    const sp = sprites.get(a.id);
    const x = (sp.x / theme.width) * 100, y = (sp.y / theme.height) * 100;
    const top = ((sp.y - H - (a.isLead ? 6 : 0)) / theme.height) * 100;
    html.push(`<div class="tag" style="left:${x}%;top:${y + 0.5}%">${esc(v.name)}</div>`);
    const err = a.errorAt && now - Date.parse(a.errorAt) < 2500;
    if (a.waiting) html.push(`<div class="bubble wait" style="left:${x}%;top:${top}%">!</div>`);
    else if (v.label && !(a.done && now - Date.parse(a.doneAt) > 3000)) {
      html.push(`<div class="bubble${err ? ' err' : ''}" style="left:${x}%;top:${top}%">${err ? '✗ ' : ''}${esc(v.label)}</div>`);
    }
  }
  $('overlay').innerHTML = html.join('');
}

function drawTasks(now) {
  const V = theme.vocab;
  $('rail').innerHTML = state.tasks.slice(-8).map(k => {
    const end = k.doneAt ? Date.parse(k.doneAt) : now;
    return `<div class="ticket ${k.done ? 'done' : ''}">${k.done ? '<span class="check">✔</span>' : ''}
      <div class="lbl">#${k.id} ${esc(k.label || V.notes.taskStart)}</div>
      <div class="meta"><span>⏱ ${fmt(end - Date.parse(k.startedAt))}</span>${k.cost ? `<span>${formatUsd(k.cost)}</span>` : ''}<span>${V.crewIcon} ${k.crew.size + 1}</span></div></div>`;
  }).join('') || `<div style="color:var(--dim)">${esc(V.noTasks)}</div>`;
  $('rail').scrollLeft = 1e6;
}

// Keep the whole player in view: the stage may only be as tall as the window minus
// everything else (header, ticket rail, controls, legend), measured rather than guessed.
function fitStage() {
  const h = (sel) => document.querySelector(sel)?.getBoundingClientRect().height || 0;
  const chrome = h('header') + h('#banner') + h('#rail') + h('footer') + 24 /* main padding */ + 16 /* breathing room */;
  document.documentElement.style.setProperty('--chrome', Math.ceil(chrome) + 'px');
}
const fitObserver = new ResizeObserver(fitStage);
for (const sel of ['header', '#rail', 'footer', '#banner']) { const el = document.querySelector(sel); if (el) fitObserver.observe(el); }
addEventListener('resize', fitStage);

// The side panels redraw a few times a second; only touch the DOM when the content changed,
// so open dropdowns, hover and text selection survive.
function setHtml(el, html) { if (el._html !== html) { el._html = html; el.innerHTML = html; } }
let tillOpen = false;
$('till').addEventListener('toggle', (e) => { tillOpen = e.target.open; }, true);

function drawTill() {
  const V = theme.vocab, sp = state.spend;
  if (!sp.tokens) { setHtml($('till'), `<div class="row"><span>${esc(V.till)}</span><b>no usage recorded yet</b></div>`); return; }
  const days = Object.entries(sp.days).sort();
  const models = Object.entries(sp.byModel).sort((a, b) => b[1].cost - a[1].cost);
  setHtml($('till'), `
    <div class="row"><span>${esc(V.till)}</span><span title="Estimated at API list prices as of ${PRICES_AS_OF}">estimate</span></div>
    <div class="big">${formatUsd(sp.cost)}</div>
    <div class="row"><span>${formatTokens(sp.tokens)} tokens</span>${sp.unpriced ? `<span>${formatTokens(sp.unpriced)} unpriced</span>` : ''}</div>
    ${days.length > 1 ? days.map(([d, x]) => `<div class="row"><span>${esc(d)}</span><b>${formatUsd(x.cost)}</b></div>`).join('') : ''}
    <details${tillOpen ? ' open' : ''}><summary>by model</summary>${models.map(([m, x]) => `<div class="row"><span>${esc(m)}</span><b>${x.priced ? formatUsd(x.cost) : 'no price'} · ${formatTokens(x.tokens)}</b></div>`).join('')}
    <div class="row"><span>API list prices as of ${PRICES_AS_OF}; on a subscription this is the API-equivalent, not your bill.</span></div></details>`);
}

function drawPanel(now) {
  const V = theme.vocab;
  drawTill();
  setHtml($('agents'), state.order.map(id => state.agents[id]).map(a => {
    const act = activityAt(a, now);
    const v = agentView(theme, a, act);
    const station = theme.spots[act]?.label || act;
    const parent = a.parent && state.agents[a.parent] ? agentView(theme, state.agents[a.parent], '').name : null;
    const color = a.isLead ? 'var(--ticketEdge)' : `hsl(${v.hue} 60% 55%)`;
    return `<div class="agent ${a.done ? 'gone' : ''}">
      <div class="n"><span class="dot" style="background:${color}"></span>${esc(v.name)} <span class="s">${esc(v.personality)}</span>${a.tokens ? `<span class="cost" title="${formatTokens(a.tokens)} tokens${a.model ? ' on ' + esc(a.model) : ''}">${formatUsd(a.cost)}</span>` : ''}</div>
      <div class="s">${a.done ? esc(V.done) : esc(station)}${a.failing ? ' · ' + esc(V.failing) : ''}${a.waiting ? ' · needs you' : ''} · ${a.toolCount} tools · ${fmt((a.done ? Date.parse(a.doneAt) : now) - Date.parse(a.spawnedAt))}${parent ? ' · under ' + esc(parent) : ''}</div>
      <div class="l">${esc(v.label)}</div></div>`;
  }).join(''));
}

cv.addEventListener('mousemove', (ev) => {
  if (!theme) return;
  const r = cv.getBoundingClientRect();
  const lx = (ev.clientX - r.left) / r.width * theme.width, ly = (ev.clientY - r.top) / r.height * theme.height;
  const now = nowMs();
  let hit = null;
  for (const a of visibleAgents(now)) {
    const sp = sprites.get(a.id);
    if (sp && Math.abs(sp.x - lx) < theme.character.hitWidth && ly < sp.y + 2 && ly > sp.y - theme.character.height - 6) hit = a;
  }
  const tip = $('tip');
  if (!hit) { tip.style.display = 'none'; return; }
  const v = agentView(theme, hit, activityAt(hit, now));
  const parent = hit.parent && state.agents[hit.parent] ? agentView(theme, state.agents[hit.parent], '').name : '—';
  tip.innerHTML = `<b>${esc(v.name)}</b> <span style="color:var(--dim)">(${esc(v.personality)})</span><br>
    ${esc(v.label || 'idle')}<br><span style="color:var(--dim)">${esc(theme.spots[v.activity]?.label || v.activity)} · parent: ${esc(parent)} · on task ${fmt(now - Date.parse(hit.spawnedAt))} · ${hit.toolCount} tools${hit.tokens ? ` · ${formatUsd(hit.cost)} (${formatTokens(hit.tokens)} tokens${hit.model ? ', ' + esc(hit.model) : ''})` : ''}</span>`;
  tip.style.display = 'block';
  const sr = $('stage').getBoundingClientRect();
  tip.style.left = (ev.clientX - sr.left + 12) + 'px';
  tip.style.top = (ev.clientY - sr.top + 12) + 'px';
});
cv.addEventListener('mouseleave', () => { $('tip').style.display = 'none'; });

// ---------- stories (export / open) ----------
$('file').onchange = async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    const story = parseStory(await f.text(), f.name);
    const id = 'file:' + f.name;
    localStories[id] = story.events;
    if (STATIC) STATIC.events[id] = story.events;
    const meta = { id, project: story.header.project || '', first: story.events[0]?.ts, last: story.events.at(-1)?.ts, count: story.events.length, firstPrompt: story.header.title || f.name, live: false };
    const i = localSessions.findIndex(s => s.id === id);
    if (i >= 0) localSessions[i] = meta; else localSessions.unshift(meta);
    if (STATIC) { STATIC.sessions = STATIC.sessions.filter(s => s.id !== id); STATIC.sessions.unshift(meta); }
    await load(id, { replay: true });
  } catch (err) { showBanner(`Couldn't open that story: ${err.message}`); }
};

$('export').onclick = () => $('export-dlg').showModal();
$('export-cancel').onclick = () => $('export-dlg').close();
$('export-go').onclick = async () => {
  const redact = $('redact').checked;
  const title = $('story-title').value.trim() || $('sessions').selectedOptions[0]?.textContent || 'Untitled story';
  const text = toStory(events, { title, redact });
  const name = (title.replace(/[^\w.-]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'story') + '.story.jsonl';
  let done = false;
  if (!STATIC) {
    try {
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([text], { type: 'application/x-ndjson' })), download: name });
      a.click(); URL.revokeObjectURL(a.href); done = true;
      $('export-msg').textContent = `Saved ${name}.`;
    } catch {}
  }
  if (!done) {
    try { await navigator.clipboard.writeText(text); $('export-msg').textContent = `Copied ${events.length} events. Paste into a file named ${name}.`; }
    catch { $('export-msg').textContent = 'Copy was blocked by the browser. Use the local viewer to save the file.'; }
  }
};

// ---------- sessions ----------
async function refreshSessions() {
  const list = [...localSessions, ...(await api.sessions()).filter(s => !localSessions.some(l => l.id === s.id))];
  const sel = $('sessions');
  const cur = session || sel.value;
  sel.innerHTML = list.map(s => {
    const proj = s.project.split('/').filter(Boolean).pop() || 'story';
    return `<option value="${esc(s.id)}">${s.live ? '● ' : ''}${esc(proj)} — ${esc((s.firstPrompt || '').slice(0, 50))} (${s.count} events${s.first ? ', ' + new Date(s.first).toLocaleString() : ''})</option>`;
  }).join('');
  if (cur) sel.value = cur;
  sessionLive = !!list.find(s => s.id === cur)?.live;
  return list;
}

async function load(id, { replay } = {}) {
  session = id;
  es?.close(); es = null;
  events = []; vt = []; seen = new Set(); rebuild(); clock = 0; sprites.clear(); jumped = true;
  const { events: evs, pos } = await api.events(id);
  addEvents(evs);
  const list = await refreshSessions();
  const me = list.find(s => s.id === id);
  sessionLive = !!me?.live;
  $('project').textContent = me?.project || '';
  if (sessionLive && !replay) goLive();
  else { live = false; seek(0); playing = true; setMode(); }
  if (!STATIC && !id.startsWith('file:')) {
    es = new EventSource(`/api/stream?session=${encodeURIComponent(id)}&from=${pos}`);
    es.onmessage = (m) => { addEvents(JSON.parse(m.data)); };
    const u = new URL(location); u.searchParams.set('session', id); history.replaceState(null, '', u);
  }
}
$('sessions').onchange = (e) => load(e.target.value);

(async () => {
  if (STATIC) $('live').style.display = 'none';
  const params = new URL(location).searchParams;
  const themes = await fillThemePicker();
  let saved = null; try { saved = localStorage.getItem('ak-theme'); } catch {}
  const want = [params.get('theme'), saved, 'kitchen', themes[0]?.id].find(t => t && themes.some(x => x.id === t));
  await useTheme(want);
  const list = await refreshSessions();
  if (!list.length) showBanner('No sessions recorded yet. Start an agent with the hooks installed, or open a story file.');
  else await load(list.find(s => s.id === params.get('session'))?.id || list[0].id, { replay: params.get('replay') === '1' });
  if (params.get('t')) { live = false; playing = false; seek(Number(params.get('t')) * 1000); setMode(); }
  if (params.get('speed')) { speedIdx = Math.max(0, SPEEDS.indexOf(Number(params.get('speed')))); $('speed').textContent = SPEEDS[speedIdx] + '×'; }
  if (!STATIC) setInterval(refreshSessions, 5000);
  requestAnimationFrame(tick);
})();
