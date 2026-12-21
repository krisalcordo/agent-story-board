// Kitchen theme: a pixel-art restaurant kitchen drawn procedurally at 320x180.
// Implements the theme contract in core/theme-api.js: layout (spots), wording (vocab),
// page colours (ui) and the draw functions. The engine handles movement, timing and overlays.
import { rect } from '../../core/pixel.js';

const K_W = 320, K_H = 180;

const kRect = rect;

function kDrawBackground(ctx, scene) {
  const t = scene.t, busy = scene.busy || {};
  const r = kRect;
  // Floor: checker tiles.
  for (let y = 62; y < K_H; y += 10) for (let x = 0; x < K_W; x += 10) r(ctx, ((x + y - 62) / 10) % 2 ? '#d9cbb0' : '#cbb994', x, y, 10, 10);
  // Back wall.
  r(ctx, '#7b5a45', 0, 0, K_W, 62);
  for (let x = 0; x < K_W; x += 8) r(ctx, '#6d4e3b', x, 0, 1, 62);
  r(ctx, '#4b3428', 0, 60, K_W, 2);

  // Pantry shelves.
  r(ctx, '#5b3b26', 10, 18, 40, 44);
  for (let i = 0; i < 3; i++) {
    r(ctx, '#3e2718', 10, 30 + i * 11, 40, 2);
    for (let j = 0; j < 5; j++) r(ctx, ['#e0b04a', '#c8553d', '#7fb069', '#f2e3bc', '#6a8eae'][(i + j) % 5], 13 + j * 7, 23 + i * 11, 5, 7);
  }

  // Counter along the back.
  r(ctx, '#9aa5ad', 58, 50, 230, 14);
  r(ctx, '#6c757d', 58, 62, 230, 4);
  // Chopping board with veg.
  r(ctx, '#c19a6b', 72, 47, 28, 7);
  r(ctx, '#7fb069', 76, 45, 5, 4); r(ctx, '#e76f51', 84, 45, 6, 4); r(ctx, '#f4d35e', 92, 46, 4, 3);
  if (busy.edit && (t / 120 | 0) % 2) r(ctx, '#dfe6e9', 88, 40, 2, 7); // knife

  // Stove + pan.
  r(ctx, '#343a40', 130, 40, 34, 24);
  r(ctx, '#495057', 132, 42, 30, 4);
  r(ctx, busy.test ? '#ff6b35' : '#6c757d', 136, 44, 8, 2);
  r(ctx, busy.test ? '#ff6b35' : '#6c757d', 150, 44, 8, 2);
  r(ctx, '#212529', 134, 37, 14, 4); r(ctx, '#212529', 148, 38, 8, 2); // pan + handle

  // Oven.
  r(ctx, '#adb5bd', 188, 30, 34, 34);
  r(ctx, '#495057', 192, 40, 26, 18);
  r(ctx, busy.run ? ((t / 200 | 0) % 2 ? '#ff9f1c' : '#ffbf69') : '#212529', 194, 42, 22, 14);
  r(ctx, '#868e96', 194, 33, 4, 4); r(ctx, '#868e96', 212, 33, 4, 4);

  // Sink.
  r(ctx, '#ced4da', 248, 44, 30, 10);
  r(ctx, busy.fix ? '#4dabf7' : '#74c0fc', 251, 46, 24, 5);
  r(ctx, '#868e96', 261, 36, 3, 9); r(ctx, '#868e96', 261, 36, 8, 2);

  // Ticket rail (the head chef's spot), one slip per open order.
  r(ctx, '#adb5bd', 120, 100, 80, 3);
  r(ctx, '#868e96', 120, 103, 80, 1);
  for (let i = 0; i < Math.min(scene.openTasks || 0, 6); i++) {
    r(ctx, '#fffaf0', 124 + i * 12, 98, 9, 11);
    r(ctx, '#c92a2a', 124 + i * 12, 98, 9, 2);
    r(ctx, '#adb5bd', 126 + i * 12, 102, 5, 1); r(ctx, '#adb5bd', 126 + i * 12, 105, 4, 1);
  }

  // Delivery door (web).
  r(ctx, '#495057', 6, 118, 32, 62);
  r(ctx, busy.web ? '#ffe066' : '#8d6e63', 9, 121, 26, 59);
  r(ctx, '#f8f9fa', 30, 150, 3, 3);
  r(ctx, '#2b2b2b', 12, 124, 20, 6);

  // Plating counter + serving window.
  r(ctx, '#e9ecef', 196, 140, 40, 8);
  r(ctx, '#adb5bd', 196, 148, 40, 3);
  r(ctx, '#f8f9fa', 204, 136, 10, 4); r(ctx, '#f8f9fa', 220, 136, 10, 4);
  r(ctx, '#2f3e46', 282, 118, 36, 40);
  r(ctx, '#ffd166', 285, 121, 30, 22);
  r(ctx, '#adb5bd', 280, 146, 40, 4);
  r(ctx, '#f4a261', 296, 140, 6, 4); r(ctx, '#e76f51', 298, 138, 2, 2); // bell

  // Kitchen door (where chefs enter).
  r(ctx, '#5c4033', 94, 170, 26, 10);
  r(ctx, '#8d6e63', 96, 172, 22, 8);
}

// Chef sprite, 10 wide. Palette: H hat, h hat shade, s skin, e eye, c coat, a apron, p pants, r scarf.
const K_CHEF = [
  '...HHHH...',
  '..HHHHHH..',
  '..HhhhhH..',
  '...ssss...',
  '...sese...',
  '...ssss...',
  '..cccccc..',
  '.ccaaaacc.',
  '.scaaaacs.',
  '..caaaac..',
  '..caaaac..',
  '..pp..pp..',
];
const K_LEAD_CHEF = ['..HHHHHH..', '.HHHHHHHH.', '..HHHHHH..', ...K_CHEF.map(l => l.replace(/c/g, 'r'))];

function kDrawCharacter(ctx, agent, pose) {
  const { x, y, t, walking, working, facing = 1, alpha = 1 } = pose;
  const rows = agent.isLead ? K_LEAD_CHEF : K_CHEF;
  const coat = agent.isLead ? '#c92a2a' : `hsl(${agent.hue} 60% 55%)`;
  const pal = { H: '#ffffff', h: '#dee2e6', s: '#f1c27d', e: '#212529', c: coat, r: '#c92a2a', a: '#f8f9fa', p: '#343a40' };
  const S = 2; // sprite pixel size
  const N = rows.length, flip = facing < 0;
  const ox = Math.round(x - 5 * S), oy = Math.round(y - N * S);
  const bob = working ? ((t / 140 | 0) % 2) : 0;
  const step = walking ? ((t / 130 | 0) % 2) : 0;
  ctx.save();
  ctx.globalAlpha = alpha;
  // Shadow.
  ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.fillRect(ox + 2, oy + N * S - 2, 16, 3);
  for (let j = 0; j < N; j++) {
    const row = rows[j];
    for (let i = 0; i < row.length; i++) {
      const k = row[i];
      if (k === '.') continue;
      const dy = j < N - 1 ? -bob : 0;
      const dx = (k === 'p' && step) ? (i < 5 ? 1 : -1) : 0;
      const col = flip ? 9 - (i + dx) : i + dx;
      ctx.fillStyle = pal[k]; ctx.fillRect(ox + col * S, oy + (j + dy) * S, S, S);
    }
  }
  // Working arm swing (on the facing side).
  if (working && bob) {
    ctx.fillStyle = pal.s;
    ctx.fillRect(ox + (flip ? -1 : 9) * S, oy + (N - 6) * S, 2 * S, S);
  }
  ctx.restore();
}

function kDrawEffects(ctx, scene, agent) {
  if (!agent.failing) return;
  const t = scene.t;
  // Fire on the pan for a failed test.
  for (let i = 0; i < 10; i++) {
    const fx = 134 + ((i * 37 + (t / 60 | 0) * 13) % 22);
    const fy = 34 - ((i * 7 + (t / 50 | 0)) % 10);
    ctx.fillStyle = ['#ff6b35', '#ffd23f', '#ee4266'][i % 3];
    ctx.fillRect(fx, fy, 2, 2);
  }
  // Smoke puffs.
  ctx.fillStyle = 'rgba(80,80,80,0.5)';
  for (let i = 0; i < 3; i++) ctx.fillRect(140 + i * 5, 22 - ((t / 90 + i * 4) % 14), 3, 3);
}

const theme = {
  apiVersion: 1,
  id: 'kitchen',
  name: 'Agent Kitchen',
  width: K_W, height: K_H,
  // Where a character stands for each activity, plus a station name for tooltips.
  spots: {
    read:     { x: 28,  y: 84,  label: 'Pantry' },
    edit:     { x: 86,  y: 84,  label: 'Chopping board' },
    fix:      { x: 262, y: 84,  label: 'Sink' },
    test:     { x: 146, y: 84,  label: 'Stove' },
    run:      { x: 204, y: 84,  label: 'Oven' },
    web:      { x: 52,  y: 166, label: 'Delivery door' },
    review:   { x: 214, y: 154, label: 'Plating counter' },
    think:    { x: 160, y: 136, label: 'Ticket rail' },
    delegate: { x: 140, y: 136, label: 'Ticket rail' },
    enter:    { x: 107, y: 158, label: 'Kitchen door' },
    leave:    { x: 296, y: 150, label: 'Serving window' },
  },
  entrance: { x: 106, y: 176 },
  leadHome: { x: 160, y: 136 },
  character: { height: 30, crowdSpacing: 20, walkSpeed: 70, hitWidth: 11 },
  names: {
    lead: 'Head Chef',
    helpers: ['Basil', 'Ginger', 'Pepper', 'Saffron', 'Nutmeg', 'Olive', 'Sage', 'Cumin', 'Paprika', 'Fennel', 'Clove', 'Dill'],
    personalities: ['eager', 'grumpy', 'anxious perfectionist', 'chill', 'chatty', 'dramatic'],
  },
  vocab: {
    till: 'Till',
    title: 'Agent Kitchen',
    icon: '🍳',
    leadRole: 'head chef',
    crew: 'Brigade',
    tasks: 'orders',
    noTasks: 'No orders yet',
    crewIcon: '👨‍🍳',
    legendTask: 'new order',
    legendJoin: 'chef joins',
    legendFail: 'failed (fire)',
    legendWait: 'needs you',
    failing: 'on fire',
    done: 'clocked out',
    notes: {
      taskStart: 'Reading the order',
      joining: 'Joining the kitchen',
      leadIdle: 'Waiting for the next order',
      waiting: 'Needs you!',
      done: 'Order up!',
    },
  },
  ui: {
    bg: '#1d1a24', panel: '#2a2633', ink: '#f4ecdf', dim: '#a39b8f', accent: '#ffd166',
    ticketBg: '#fffaf0', ticketInk: '#2b2b2b', ticketEdge: '#c92a2a',
  },
  drawBackground: kDrawBackground,
  drawCharacter: kDrawCharacter,
  drawEffects: kDrawEffects,
};
export default theme;
