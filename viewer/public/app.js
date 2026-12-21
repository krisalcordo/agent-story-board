// Agent Story Board viewer: generic renderer + timeline. The theme supplies the art.
import { initialState, reduce, activityAt } from './reducer.js';
import { theme } from './themes/kitchen.js';

const MAX_GAP = 4000;            // squeeze idle gaps longer than this (ms of event time)
const SPEEDS = [1, 2, 4, 8, 16];
const SCALE = 3;
const $ = (id) => document.getElementById(id);

// Static mode: a self-contained replay page with sessions embedded (see viewer/build-static.mjs).
const STATIC = window.AK_STATIC || null;
const api = {
  sessions: async () => STATIC ? STATIC.sessions : (await fetch('/api/sessions')).json(),
  events: async (id) => STATIC ? { events: STATIC.events[id] || [], pos: 0 } : (await fetch(`/api/events?session=${encodeURIComponent(id)}`)).json(),
};
if (STATIC) {
  $('live').style.display = 'none';
  $('loadfile').style.display = '';
  $('file').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const evs = (await f.text()).split('\n').filter(l => l.trim()).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
    evs.sort((a, b) => a.ts.localeCompare(b.ts));
    const id = 'file:' + f.name;
    STATIC.events[id] = evs;
    STATIC.sessions.unshift({ id, project: evs[0]?.project || '', first: evs[0]?.ts, last: evs.at(-1)?.ts, count: evs.length, firstPrompt: evs.find(x => x.kind === 'task_start')?.label || f.name, live: false });
    await load(id, { replay: true });
  };
}

const cv = $('cv'), ctx = cv.getContext('2d');
cv.width = theme.width * SCALE; cv.height = theme.height * SCALE;
ctx.imageSmoothingEnabled = false;

let events = [], vt = [], seen = new Set();
let state = initialState(), applied = -1, clock = 0;
let playing = false, speedIdx = 0, live = false, sessionLive = false;
let session = null, es = null, jumped = true;
const sprites = new Map();

const keyOf = (e) => [e.ts, e.kind, e.agent_id, e.label, e.meta?.tool_use_id].join('|');
const vEnd = () => (vt.length ? vt[vt.length - 1] : 0);
const fmt = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function recomputeVt() {
  vt = events.map((e, i) => 0);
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
  const end = vEnd() || 1;
  const p = (clock / end) * 100;
  $('fill').style.width = p + '%';
  $('head').style.left = p + '%';
  const wall = applied >= 0 ? new Date(events[applied].ts).toLocaleTimeString() : '';
  $('time').textContent = `${fmt(clock)} / ${fmt(vEnd())} ${wall ? '· ' + wall : ''}`;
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
  if (e.target.tagName === 'SELECT') return;
  if (e.code === 'Space') { e.preventDefault(); $('play').click(); }
  if (e.code === 'ArrowLeft') { live = false; seek(clock - 5000); setMode(); }
  if (e.code === 'ArrowRight') { seek(clock + 5000); }
});

// ---------- scene ----------
function visibleAgents(now) {
  return state.order.map(id => state.agents[id]).filter(a => a.isLead || !a.done || now - Date.parse(a.doneAt) < 6000);
}

function targetFor(a, act, slot, n) {
  if (a.isLead && (act === 'think' || act === 'delegate')) return { ...theme.leadHome };
  const s = theme.spots[act] || theme.spots.run;
  return { x: s.x + (slot - (n - 1) / 2) * (theme.crowdSpacing || 12), y: s.y };
}

let lastFrame = performance.now(), lastPanel = 0;
function frame(t) {
  const dt = Math.min(100, t - lastFrame); lastFrame = t;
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

  const speed = 70 * (live ? 1 : SPEEDS[speedIdx]) * dt / 1000;
  const busy = {};
  for (const a of agents) {
    const act = acts.get(a.id);
    const g = groups[act];
    const tgt = targetFor(a, act, g.indexOf(a.id), g.length);
    let sp = sprites.get(a.id);
    if (!sp) { sp = a.isLead ? { ...theme.leadHome } : { ...theme.door }; sprites.set(a.id, sp); }
    if (jumped) { sp.x = tgt.x; sp.y = tgt.y; }
    const dx = tgt.x - sp.x, dy = tgt.y - sp.y, d = Math.hypot(dx, dy);
    if (d > speed) { sp.x += dx / d * speed; sp.y += dy / d * speed; sp.walking = true; }
    else { sp.x = tgt.x; sp.y = tgt.y; sp.walking = false; }
    sp.act = act;
    if (!sp.walking && act !== 'think' && act !== 'enter' && act !== 'leave') busy[act] = true;
  }
  jumped = false;

  ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
  ctx.clearRect(0, 0, theme.width, theme.height);
  theme.drawScene(ctx, t, { busy, openTickets: state.tickets.filter(k => !k.done).length });
  const sorted = [...agents].sort((a, b) => sprites.get(a.id).y - sprites.get(b.id).y);
  for (const a of sorted) {
    const sp = sprites.get(a.id);
    const fade = a.done && !sp.walking ? Math.max(0, 1 - (now - Date.parse(a.doneAt)) / 6000) : 1;
    theme.drawCharacter(ctx, a, sp.x, sp.y, t, { color: a.color, isLead: a.isLead, walking: sp.walking, working: !sp.walking && busy[sp.act], alpha: fade });
    theme.drawEffects(ctx, t, a, sp.x, sp.y);
  }

  drawOverlay(sorted, now);
  updateBar();
  if (t - lastPanel > 250) { lastPanel = t; drawTickets(now); drawPanel(now); }
  requestAnimationFrame(frame);
}

function drawOverlay(agents, now) {
  const html = [];
  for (const a of agents) {
    const sp = sprites.get(a.id);
    const x = (sp.x / theme.width) * 100, y = (sp.y / theme.height) * 100;
    const top = ((sp.y - theme.spriteHeight - (a.isLead ? 6 : 0)) / theme.height) * 100;
    html.push(`<div class="tag" style="left:${x}%;top:${y + 0.5}%">${esc(a.name)}</div>`);
    const err = a.errorFlashAt && now - Date.parse(a.errorFlashAt) < 2500;
    if (a.waiting) html.push(`<div class="bubble wait" style="left:${x}%;top:${top}%">!</div>`);
    else if (a.label && !(a.done && now - Date.parse(a.doneAt) > 3000)) {
      html.push(`<div class="bubble${err ? ' err' : ''}" style="left:${x}%;top:${top}%">${err ? '✗ ' : ''}${esc(a.label)}</div>`);
    }
  }
  $('overlay').innerHTML = html.join('');
}

function drawTickets(now) {
  const nowTs = now;
  $('rail').innerHTML = state.tickets.slice(-8).map(k => {
    const end = k.doneAt ? Date.parse(k.doneAt) : nowTs;
    return `<div class="ticket ${k.done ? 'done' : ''}">${k.done ? '<span class="check">✔</span>' : ''}
      <div class="lbl">#${k.id} ${esc(k.label)}</div>
      <div class="meta"><span>⏱ ${fmt(end - Date.parse(k.startedAt))}</span><span>👨‍🍳 ${k.chefs.size + 1}</span></div></div>`;
  }).join('') || '<div style="color:var(--dim)">No orders yet</div>';
  $('rail').scrollLeft = 1e6;
}

function drawPanel(now) {
  $('agents').innerHTML = state.order.map(id => state.agents[id]).map(a => {
    const act = activityAt(a, now);
    const station = theme.spots[act]?.name || act;
    const parent = a.parent ? state.agents[a.parent]?.name : null;
    const color = a.isLead ? '#c92a2a' : `hsl(${a.color} 60% 55%)`;
    return `<div class="agent ${a.done ? 'gone' : ''}">
      <div class="n"><span class="dot" style="background:${color}"></span>${esc(a.name)} <span class="s">${a.isLead ? 'head chef' : esc(a.personality)}</span></div>
      <div class="s">${a.done ? 'clocked out' : esc(station)}${a.onFire ? ' · 🔥' : ''}${a.waiting ? ' · needs you' : ''} · ${a.toolCount} tools · ${fmt((a.done ? Date.parse(a.doneAt) : now) - Date.parse(a.spawnedAt))}${parent ? ' · under ' + esc(parent) : ''}</div>
      <div class="l">${esc(a.label)}</div></div>`;
  }).join('');
}

// Hover tooltip.
cv.addEventListener('mousemove', (ev) => {
  const r = cv.getBoundingClientRect();
  const lx = (ev.clientX - r.left) / r.width * theme.width, ly = (ev.clientY - r.top) / r.height * theme.height;
  const now = nowMs();
  let hit = null;
  for (const a of visibleAgents(now)) {
    const sp = sprites.get(a.id);
    if (sp && Math.abs(sp.x - lx) < 11 && ly < sp.y + 2 && ly > sp.y - theme.spriteHeight - 6) hit = a;
  }
  const tip = $('tip');
  if (!hit) { tip.style.display = 'none'; return; }
  const parent = hit.parent ? state.agents[hit.parent]?.name : '—';
  tip.innerHTML = `<b>${esc(hit.name)}</b> <span style="color:var(--dim)">(${hit.isLead ? 'head chef' : esc(hit.personality)})</span><br>
    ${esc(hit.label || 'idle')}<br><span style="color:var(--dim)">parent: ${esc(parent)} · on task ${fmt(now - Date.parse(hit.spawnedAt))} · ${hit.toolCount} tools</span>`;
  tip.style.display = 'block';
  tip.style.left = (ev.clientX - $('stage').getBoundingClientRect().left + 12) + 'px';
  tip.style.top = (ev.clientY - $('stage').getBoundingClientRect().top + 12) + 'px';
});
cv.addEventListener('mouseleave', () => { $('tip').style.display = 'none'; });

// ---------- sessions ----------
async function refreshSessions() {
  const list = await api.sessions();
  const sel = $('sessions');
  const cur = session || sel.value;
  sel.innerHTML = list.map(s => {
    const proj = s.project.split('/').filter(Boolean).pop() || '?';
    return `<option value="${esc(s.id)}">${s.live ? '● ' : ''}${esc(proj)} — ${esc(s.firstPrompt.slice(0, 50))} (${s.count} events, ${new Date(s.first).toLocaleString()})</option>`;
  }).join('');
  if (cur) sel.value = cur;
  const me = list.find(s => s.id === (cur || session));
  sessionLive = !!me?.live;
  return list;
}

async function load(id, { replay } = {}) {
  session = id;
  es?.close();
  events = []; vt = []; seen = new Set(); rebuild(); clock = 0; sprites.clear(); jumped = true;
  const { events: evs, pos } = await api.events(id);
  addEvents(evs);
  const list = await refreshSessions();
  const me = list.find(s => s.id === id);
  sessionLive = !!me?.live;
  $('project').textContent = me?.project || '';
  if (sessionLive && !replay) goLive();
  else { live = false; seek(0); playing = true; setMode(); }
  if (!STATIC) {
    es = new EventSource(`/api/stream?session=${encodeURIComponent(id)}&from=${pos}`);
    es.onmessage = (m) => { addEvents(JSON.parse(m.data)); };
    const u = new URL(location); u.searchParams.set('session', id); history.replaceState(null, '', u);
  }
}

$('sessions').onchange = (e) => load(e.target.value);

(async () => {
  const list = await refreshSessions();
  const params = new URL(location).searchParams;
  const want = params.get('session');
  if (!list.length) { $('stage').insertAdjacentHTML('beforeend', '<div id="empty" style="position:absolute;inset:0;padding-top:20%">No sessions recorded yet. Start an agent with the hooks installed.</div>'); }
  else await load(list.find(s => s.id === want)?.id || list[0].id, { replay: params.get('replay') === '1' });
  if (params.get('t')) { live = false; playing = false; seek(Number(params.get('t')) * 1000); setMode(); }
  if (params.get('speed')) { speedIdx = Math.max(0, SPEEDS.indexOf(Number(params.get('speed')))); $('speed').textContent = SPEEDS[speedIdx] + '×'; }
  if (!STATIC) setInterval(refreshSessions, 5000);
  requestAnimationFrame(frame);
})();
