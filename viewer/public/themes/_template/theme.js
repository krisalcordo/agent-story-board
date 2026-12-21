// Blank Template: the smallest complete theme. Copy this folder, rename it, and start drawing.
// Read THEMES.md at the repo root for the full contract.
//
// Rules that keep the static build happy:
//   - import helpers only from '../../core/pixel.js' (one import line like the one below)
//   - prefix your own top-level names (here: TPL_) so they never clash with another theme
//   - end the file with `const theme = {...};` and `export default theme;`
import { rect, pixelSprite, frame } from '../../core/pixel.js';

const TPL_W = 320, TPL_H = 180;

// One coloured box per station. The character stands at the spot (feet), the box sits just behind it.
const TPL_STATION_COLORS = {
  read: '#4c6ef5', edit: '#37b24d', test: '#f59f00', run: '#e8590c', web: '#1098ad',
  review: '#ae3ec9', think: '#868e96', fix: '#228be6', delegate: '#5c7cfa', enter: '#495057', leave: '#495057',
};

// A 7x10 character. Letters are palette keys, '.' is transparent. 'b' (body) is recoloured per agent.
const TPL_HERO = pixelSprite([
  '..sss..',
  '.sssss.',
  '.sesse.',
  '.sssss.',
  '..bbb..',
  '.bbbbb.',
  'sbbbbbs',
  '.bbbbb.',
  '.l...l.',
  '.l...l.',
], { s: '#f1c27d', e: '#222222', b: '#888888', l: '#3b3b3b' });

function TPL_drawBackground(ctx, scene) {
  rect(ctx, '#2b2d42', 0, 0, TPL_W, TPL_H);           // floor
  rect(ctx, '#3d405b', 0, 0, TPL_W, 40);              // back wall
  ctx.font = '6px monospace';
  ctx.textAlign = 'center';
  for (const [activity, spot] of Object.entries(theme.spots)) {
    // Stations brighten while someone is working there.
    rect(ctx, TPL_STATION_COLORS[activity] || '#777', spot.x - 14, spot.y - 22, 28, 12);
    if (scene.busy[activity]) rect(ctx, '#ffffff', spot.x - 14, spot.y - 23, 28, 1);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(spot.label, spot.x, spot.y - 13);
  }
}

function TPL_drawCharacter(ctx, agent, pose) {
  // Bob two frames while walking or working; stand still otherwise.
  const bob = (pose.walking || pose.working) && frame(pose.t, 160, 2) ? 1 : 0;
  TPL_HERO(ctx, pose.x, pose.y - bob, {
    scale: 2,
    flip: pose.facing < 0,
    alpha: pose.alpha,
    palette: { b: agent.isLead ? '#ffd166' : `hsl(${agent.hue} 60% 55%)` },
  });
}

function TPL_drawEffects(ctx, scene, agent, pose) {
  // Red flash over a failing character, blinking every 200 ms.
  if (agent.failing && frame(scene.t, 200, 2)) {
    ctx.globalAlpha = 0.5 * pose.alpha;
    rect(ctx, '#ff3b30', pose.x - 8, pose.y - theme.character.height, 16, theme.character.height);
    ctx.globalAlpha = 1;
  }
  // A small "!" above someone waiting for you (the engine also shows their speech bubble).
  if (agent.waiting) rect(ctx, '#ffd166', pose.x - 1, pose.y - theme.character.height - 8, 2, 5);
}

const theme = {
  apiVersion: 1,                 // theme API version this was written for
  id: 'template',                // lowercase, digits, dashes; used in ?theme=<id>
  name: 'Blank Template',        // shown in the theme dropdown
  width: TPL_W,                  // logical canvas size; the engine scales it up
  height: TPL_H,
  // Where characters stand for each activity: {x, y} are the feet; label is the station name.
  spots: {
    read:     { x: 40,  y: 80,  label: 'read' },
    edit:     { x: 100, y: 80,  label: 'edit' },
    test:     { x: 160, y: 80,  label: 'test' },
    run:      { x: 220, y: 80,  label: 'run' },
    fix:      { x: 280, y: 80,  label: 'fix' },
    web:      { x: 40,  y: 150, label: 'web' },
    review:   { x: 220, y: 150, label: 'review' },
    think:    { x: 130, y: 150, label: 'think' },
    delegate: { x: 170, y: 150, label: 'delegate' }, // optional; falls back to think
    enter:    { x: 20,  y: 172, label: 'door' },
    leave:    { x: 300, y: 172, label: 'exit' },
  },
  entrance: { x: 10, y: 172 },   // where new characters appear
  leadHome: { x: 150, y: 150 },  // where the lead stands while thinking
  character: {
    height: 22,                  // feet to top of head (10 rows x scale 2, plus a little room)
    crowdSpacing: 18,            // gap between characters sharing a spot
    walkSpeed: 70,               // logical px per second at 1x
    hitWidth: 8,                 // half-width of the hover box
  },
  names: {
    lead: 'Boss',                // the orchestrator's name
    helpers: ['Ada', 'Bit', 'Cy', 'Dot', 'Eve', 'Flip'], // picked by agent.seed
    personalities: ['eager', 'calm', 'nervous', 'chatty'],
  },
  vocab: {                       // any key from DEFAULTS.vocab; unlisted keys keep the default
    title: 'Blank Template',
    icon: '⬜',
    notes: { done: 'All done!' },
  },
  ui: {                          // page colours around the stage
    bg: '#1b1c2a', panel: '#2b2d42', ink: '#edf2f4', dim: '#8d99ae', accent: '#ffd166',
  },
  drawBackground: TPL_drawBackground, // required: floor, walls, stations
  drawCharacter: TPL_drawCharacter,   // required: one character at pose.x, pose.y (feet)
  drawEffects: TPL_drawEffects,       // optional: per-character overlays (failing, waiting)
  // drawForeground(ctx, scene) {},   // optional: things in front of everyone (counters, plants)
  // async load() {},                 // optional: load PNGs before the first draw
};

export default theme;
