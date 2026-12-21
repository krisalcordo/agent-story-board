// Agent Station: a space station interior, drawn procedurally at 320x180.
// Side-on view like the kitchen: stations along the back wall under a big starfield
// window, the command table in the middle of the floor, airlock at the bottom.
import { rect, frame } from '../../core/pixel.js';

const S_W = 320, S_H = 180;

const S_COL = {
  space: '#050816', wall: '#141a36', wallLine: '#1d2550', wallDark: '#0e1230',
  frame: '#2b335e', frameHi: '#3d4a8a', floor: '#11162f', floorSeam: '#1b2248', floorHi: '#182046',
  metal: '#2a3366', metalHi: '#3c4785', metalDark: '#1b2147',
  teal: '#2de2e6', magenta: '#ff3cac', purple: '#7b2ff7', amber: '#ffb000', red: '#ff2a4a', green: '#3dff9a',
};

// Small deterministic PRNG so the starfield is stable between frames.
function sRand(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

const S_WIN = { x: 4, y: 4, w: 312, h: 32 };
const S_STARS = (() => {
  const r = sRand(1234), out = [];
  for (let i = 0; i < 80; i++) {
    const layer = i % 3;
    out.push({
      x: r() * S_WIN.w, y: S_WIN.y + 1 + r() * (S_WIN.h - 2),
      v: [0.0015, 0.004, 0.009][layer],
      c: ['#56608f', '#a9b4e6', '#ffffff'][layer],
      tw: r() * 1000,
    });
  }
  return out;
})();

function sGlow(ctx, color, x, y, w, h, a) {
  ctx.save(); ctx.globalAlpha *= a; ctx.fillStyle = color; ctx.fillRect(Math.round(x), Math.round(y), w, h); ctx.restore();
}

function sDisc(ctx, color, cx, cy, r) {
  for (let dy = -r; dy <= r; dy++) {
    const hw = Math.round(Math.sqrt(r * r - dy * dy));
    rect(ctx, color, cx - hw, cy + dy, hw * 2, 1);
  }
}

function sHazard(ctx, x, y, w, h) {
  for (let i = 0; i < w; i++) rect(ctx, ((i + y) >> 2) % 2 ? '#ffcc00' : '#1a1a1a', x + i, y, 1, h);
}

// ---------------------------------------------------------------- background

function sDrawWindow(ctx, t) {
  const { x, y, w, h } = S_WIN;
  rect(ctx, S_COL.space, x, y, w, h);
  ctx.save();
  ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  // Nebula haze.
  sGlow(ctx, S_COL.purple, x, y + 18, w, 14, 0.12);
  sGlow(ctx, S_COL.magenta, x + 60, y + 22, 120, 8, 0.07);
  // Slow planet drifting by.
  const px = x + w + 40 - ((t * 0.0012) % (w + 80));
  sDisc(ctx, '#3b2a7a', px, y + 30, 16);
  sDisc(ctx, '#5a3fb0', px - 3, y + 27, 12);
  rect(ctx, '#8b6ff0', px - 10, y + 18, 6, 1);
  sGlow(ctx, '#ffd6a5', px - 26, y + 29, 52, 1, 0.5); // ring
  // Stars.
  for (const s of S_STARS) {
    const sx = x + (((s.x - t * s.v) % w) + w) % w;
    const twinkle = ((t + s.tw) / 400 | 0) % 7 === 0;
    rect(ctx, twinkle ? '#ffe9a8' : s.c, sx, s.y, 1, 1);
  }
  ctx.restore();
  // Frame and mullions.
  rect(ctx, S_COL.frame, x - 2, y - 2, w + 4, 2);
  rect(ctx, S_COL.frame, x - 2, y + h, w + 4, 3);
  rect(ctx, S_COL.frameHi, x - 2, y + h, w + 4, 1);
  for (let mx = x - 2; mx <= x + w; mx += 52) {
    rect(ctx, S_COL.frame, mx, y - 2, 3, h + 4);
    rect(ctx, S_COL.frameHi, mx + 1, y, 1, h);
  }
  // Glass glint.
  sGlow(ctx, '#ffffff', x + 10, y + 4, 1, 8, 0.15);
  sGlow(ctx, '#ffffff', x + 12, y + 4, 1, 5, 0.15);
}

function sDrawWallAndFloor(ctx, t, scene) {
  rect(ctx, S_COL.wall, 0, 0, S_W, 70);
  for (let x = 0; x < S_W; x += 32) rect(ctx, S_COL.wallLine, x, 38, 1, 30);
  rect(ctx, S_COL.wallLine, 0, 52, S_W, 1);
  for (let x = 4; x < S_W; x += 32) { rect(ctx, '#2a3468', x, 42, 1, 1); rect(ctx, '#2a3468', x, 64, 1, 1); }
  // Neon strip under the window.
  const strip = scene.failing && frame(t, 300, 2) ? S_COL.red : S_COL.teal;
  rect(ctx, strip, 0, 39, S_W, 1);
  sGlow(ctx, strip, 0, 40, S_W, 2, 0.25);
  // Baseboard.
  rect(ctx, S_COL.wallDark, 0, 66, S_W, 5);
  rect(ctx, S_COL.purple, 0, 70, S_W, 1);
  // Floor plates.
  rect(ctx, S_COL.floor, 0, 71, S_W, S_H - 71);
  for (let y = 71; y < S_H; y += 14) {
    rect(ctx, S_COL.floorSeam, 0, y, S_W, 1);
    const off = ((y - 71) / 14) % 2 ? 12 : 0;
    for (let x = off; x < S_W; x += 24) rect(ctx, S_COL.floorSeam, x, y, 1, 14);
  }
  // Glowing walkway lines.
  sGlow(ctx, S_COL.teal, 0, 92, S_W, 1, 0.18);
  sGlow(ctx, S_COL.magenta, 0, 174, S_W, 1, 0.15);
}

function sDrawRacks(ctx, t, busy) {
  for (const rx of [8, 30]) {
    rect(ctx, S_COL.metalDark, rx, 24, 18, 46);
    rect(ctx, S_COL.metal, rx, 24, 18, 2);
    rect(ctx, S_COL.metalHi, rx, 24, 1, 46);
    for (let i = 0; i < 8; i++) {
      const sy = 28 + i * 5;
      rect(ctx, '#0b0f24', rx + 2, sy, 14, 4);
      for (let j = 0; j < 3; j++) {
        const on = ((i * 7 + j * 13 + rx + frame(t, busy ? 90 : 400, 16)) % 5) < 2;
        const c = [S_COL.green, S_COL.teal, S_COL.amber][(i + j + rx) % 3];
        rect(ctx, on ? c : '#22305a', rx + 3 + j * 3, sy + 1, 2, 1);
      }
      rect(ctx, '#2a3468', rx + 12, sy + 2, 3, 1);
    }
  }
  if (busy) { // scanning beam
    const sy = 28 + (frame(t, 60, 40));
    sGlow(ctx, S_COL.teal, 8, sy, 40, 1, 0.6);
  }
}

function sDrawWorkbench(ctx, t, busy) {
  // Holo screen with a projector beam.
  sGlow(ctx, S_COL.teal, 80, 46, 12, 10, 0.12);
  sGlow(ctx, S_COL.teal, 68, 26, 38, 22, busy ? 0.28 : 0.16);
  rect(ctx, S_COL.teal, 68, 26, 38, 1); rect(ctx, S_COL.teal, 68, 47, 38, 1);
  rect(ctx, S_COL.teal, 68, 26, 1, 22); rect(ctx, S_COL.teal, 105, 26, 1, 22);
  const scroll = busy ? frame(t, 160, 6) : 0;
  for (let i = 0; i < 5; i++) {
    const n = (i + scroll) * 37;
    const w = 6 + (n % 20), ind = (n >> 3) % 3 * 3;
    rect(ctx, i % 2 ? '#bff9ff' : S_COL.magenta, 71 + ind, 29 + i * 4, w, 2);
  }
  if (busy && frame(t, 300, 2)) rect(ctx, '#ffffff', 71 + ((scroll * 7) % 26), 45, 2, 1); // cursor
  // Bench.
  rect(ctx, S_COL.metalHi, 64, 56, 46, 2);
  rect(ctx, S_COL.metal, 64, 58, 46, 4);
  rect(ctx, S_COL.metalDark, 66, 62, 42, 8);
  rect(ctx, '#0b0f24', 82, 54, 10, 2); // projector
  rect(ctx, S_COL.teal, 85, 54, 4, 1);
  rect(ctx, S_COL.amber, 70, 64, 2, 2); rect(ctx, S_COL.green, 74, 64, 2, 2);
}

function sDrawReactor(ctx, t, busy, failing) {
  const core = failing ? (frame(t, 120, 2) ? S_COL.red : '#ff7a2a') : (busy ? '#8ffcff' : S_COL.teal);
  const pulse = 0.18 + 0.1 * Math.sin(t / (busy || failing ? 120 : 400));
  sGlow(ctx, core, 128, 6, 40, 62, pulse);
  // Cap and base.
  rect(ctx, S_COL.metal, 134, 6, 28, 6); rect(ctx, S_COL.metalHi, 134, 6, 28, 1);
  rect(ctx, S_COL.metalDark, 132, 12, 32, 2);
  rect(ctx, S_COL.metal, 132, 56, 32, 14); rect(ctx, S_COL.metalHi, 132, 56, 32, 1);
  rect(ctx, S_COL.metalDark, 134, 60, 28, 8);
  sHazard(ctx, 134, 66, 28, 2);
  // Glass cylinder.
  rect(ctx, '#0b1a33', 138, 14, 20, 42);
  sGlow(ctx, core, 138, 14, 20, 42, 0.35);
  rect(ctx, core, 144, 14, 8, 42);
  rect(ctx, '#ffffff', 147, 14, 2, 42);
  // Energy rings travelling upward.
  const speed = failing ? 30 : busy ? 45 : 110;
  for (let k = 0; k < 4; k++) {
    const ry = 55 - ((t / speed + k * 10) % 41);
    rect(ctx, core, 139, ry, 18, 1);
  }
  rect(ctx, '#ffffff', 139, 16, 1, 38); // glass highlight
  rect(ctx, S_COL.metalHi, 137, 14, 1, 42); rect(ctx, S_COL.metalHi, 158, 14, 1, 42);
  // Status lights on base.
  for (let i = 0; i < 4; i++) rect(ctx, failing ? (frame(t, 150, 2) ? S_COL.red : '#550010') : (i <= frame(t, 300, 4) ? S_COL.green : '#1d3a2c'), 138 + i * 6, 58, 3, 1);
}

function sDrawEngine(ctx, t, busy) {
  // Thrust gauge on the wall.
  rect(ctx, S_COL.metalDark, 192, 41, 30, 6);
  const lvl = busy ? 10 + Math.round(14 * (0.5 + 0.5 * Math.sin(t / 150))) : 6;
  for (let i = 0; i < 26; i++) rect(ctx, i < lvl ? (i > 20 ? S_COL.red : i > 14 ? S_COL.amber : S_COL.green) : '#1b2147', 194 + i, 43, 1, 2);
  // Console body with slanted top.
  rect(ctx, S_COL.metal, 188, 52, 38, 2);
  rect(ctx, S_COL.metalHi, 186, 54, 42, 2);
  rect(ctx, S_COL.metal, 186, 56, 42, 4);
  rect(ctx, S_COL.metalDark, 188, 60, 38, 10);
  // Screen.
  rect(ctx, '#081428', 191, 48, 30, 6);
  for (let i = 0; i < 28; i++) {
    const v = Math.round(2 * Math.sin(i / 2 + t / (busy ? 90 : 500)));
    rect(ctx, S_COL.magenta, 192 + i, 51 + v, 1, 1);
  }
  // Buttons and throttle lever.
  for (let i = 0; i < 5; i++) rect(ctx, [S_COL.red, S_COL.amber, S_COL.green, S_COL.teal, S_COL.purple][i], 190 + i * 4, 57, 2, 1);
  const lever = busy ? frame(t, 220, 3) : 0;
  rect(ctx, '#9aa3c7', 216 + lever, 49, 1, 8);
  rect(ctx, S_COL.red, 215 + lever, 48, 3, 2);
  rect(ctx, S_COL.teal, 192, 64, 30, 1);
}

function sDrawRepairBay(ctx, t, busy) {
  rect(ctx, '#0b0f26', 244, 40, 50, 30);
  sHazard(ctx, 244, 40, 50, 2);
  rect(ctx, S_COL.metalHi, 244, 40, 1, 30); rect(ctx, S_COL.metalHi, 293, 40, 1, 30);
  // Work pad with a broken drone.
  rect(ctx, S_COL.metal, 248, 64, 40, 2);
  rect(ctx, S_COL.metalDark, 248, 66, 40, 4);
  rect(ctx, '#56608f', 256, 58, 12, 6); rect(ctx, '#8891b8', 258, 59, 8, 2);
  rect(ctx, S_COL.amber, 261, 61, 2, 1);
  rect(ctx, '#56608f', 252, 59, 4, 1); rect(ctx, '#56608f', 268, 59, 4, 1);
  // Robot arm from the ceiling of the bay.
  const a = busy ? Math.sin(t / 220) * 0.35 : 0.1;
  const bx = 284, by = 43;
  rect(ctx, S_COL.metal, bx - 3, by - 1, 7, 3);
  const ex = bx + Math.round(Math.sin(-0.6 + a) * 10), ey = by + Math.round(Math.cos(-0.6 + a) * 8);
  const hx = ex - 12 + Math.round(a * 6), hy = ey + 5 + Math.round(Math.abs(a) * 3);
  const seg = (x0, y0, x1, y1, c) => {
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
    for (let i = 0; i <= n; i++) rect(ctx, c, x0 + (x1 - x0) * i / n - 1, y0 + (y1 - y0) * i / n - 1, 2, 2);
  };
  seg(bx, by, ex, ey, '#c9d1ee');
  seg(ex, ey, hx, hy, '#c9d1ee');
  rect(ctx, S_COL.amber, ex - 1, ey - 1, 3, 3);
  rect(ctx, '#9aa3c7', hx - 2, hy + 1, 1, 3); rect(ctx, '#9aa3c7', hx + 1, hy + 1, 1, 3);
  if (busy) {
    for (let i = 0; i < 5; i++) {
      const f = frame(t, 60, 8) + i * 3;
      rect(ctx, i % 2 ? '#fff3b0' : S_COL.amber, hx - 3 + ((f * 5) % 7), hy + 3 + ((f * 3) % 5), 1, 1);
    }
    sGlow(ctx, '#bff9ff', hx - 3, hy + 2, 6, 5, 0.35 + 0.3 * frame(t, 80, 2));
  }
}

function sDrawCommandTable(ctx, t, busy, openTasks) {
  // Hologram above the table.
  const cx = 160, cy = 92;
  sGlow(ctx, S_COL.teal, cx - 10, cy + 6, 20, 14, busy ? 0.16 : 0.1);
  ctx.save(); ctx.globalAlpha *= busy ? 0.95 : 0.7;
  const rot = t / (busy ? 300 : 800);
  for (let dy = -8; dy <= 8; dy += 2) {
    const hw = Math.round(Math.sqrt(64 - dy * dy));
    rect(ctx, S_COL.teal, cx - hw, cy + dy, 1, 1); rect(ctx, S_COL.teal, cx + hw, cy + dy, 1, 1);
  }
  for (let k = 0; k < 3; k++) { // meridians sweeping round
    const m = Math.cos(rot + k * 1.05);
    for (let dy = -7; dy <= 7; dy++) {
      const hw = Math.sqrt(64 - dy * dy);
      rect(ctx, k === 0 ? '#bff9ff' : S_COL.teal, cx + Math.round(m * hw), cy + dy, 1, 1);
    }
  }
  rect(ctx, S_COL.teal, cx - 8, cy, 17, 1);
  // Orbiting ship blip.
  rect(ctx, S_COL.magenta, cx + Math.round(Math.cos(rot * 2) * 13), cy + Math.round(Math.sin(rot * 2) * 4), 2, 1);
  ctx.restore();
  if (frame(t, 90, 30) === 0) sGlow(ctx, '#ffffff', cx - 9, cy - 9 + frame(t, 40, 18), 18, 1, 0.5); // flicker line
  // Table.
  rect(ctx, S_COL.metalDark, 150, 112, 20, 14); // pedestal
  rect(ctx, S_COL.metalHi, 128, 104, 64, 2);
  rect(ctx, S_COL.metal, 126, 106, 68, 5);
  rect(ctx, S_COL.metalDark, 128, 111, 64, 3);
  rect(ctx, S_COL.teal, 156, 103, 8, 1); // projector
  // Mission lights along the table edge.
  const n = Math.min(openTasks || 0, 10);
  for (let i = 0; i < 10; i++) {
    const on = i < n;
    const blink = on && i === n - 1 && frame(t, 400, 2);
    rect(ctx, on ? (blink ? '#fff3b0' : S_COL.amber) : '#2a2f55', 131 + i * 6, 108, 3, 2);
  }
}

function sDrawComms(ctx, t, busy) {
  // Dish on a mast.
  rect(ctx, '#56608f', 25, 112, 2, 24);
  for (let dy = -9; dy <= 9; dy++) { // parabolic dish opening to the right
    const dx = Math.round(dy * dy / 14);
    rect(ctx, '#c9d1ee', 12 + dx, 106 + dy, 3, 1);
    rect(ctx, '#8891b8', 12 + dx, 106 + dy, 1, 1);
  }
  rect(ctx, '#56608f', 15, 106, 12, 1); rect(ctx, '#8891b8', 20, 104, 1, 5);
  rect(ctx, busy && frame(t, 200, 2) ? S_COL.magenta : S_COL.red, 27, 106, 2, 2);
  if (busy) {
    for (let k = 0; k < 3; k++) {
      const r = 4 + ((t / 80 + k * 6) % 18);
      ctx.save(); ctx.globalAlpha *= Math.max(0, 1 - r / 22);
      rect(ctx, S_COL.magenta, 28 + r, 106 - Math.round(r / 2), 1, Math.round(r));
      ctx.restore();
    }
  }
  // Console.
  rect(ctx, S_COL.metalHi, 12, 134, 44, 2);
  rect(ctx, S_COL.metal, 12, 136, 44, 6);
  rect(ctx, S_COL.metalDark, 14, 142, 40, 14);
  rect(ctx, '#081428', 16, 137, 18, 4);
  for (let i = 0; i < 16; i++) rect(ctx, S_COL.green, 17 + i, 140 - (((i * 7 + (busy ? frame(t, 100, 9) : 0)) % 4)), 1, 1);
  rect(ctx, S_COL.amber, 40, 138, 2, 2); rect(ctx, S_COL.teal, 45, 138, 2, 2); rect(ctx, S_COL.purple, 50, 138, 2, 2);
}

function sDrawBridge(ctx, t, busy) {
  // Viewscreen on a stand.
  rect(ctx, S_COL.metal, 210, 116, 46, 24);
  rect(ctx, '#071022', 212, 118, 42, 19);
  for (let i = 0; i < 6; i++) rect(ctx, '#132447', 212 + i * 8, 118, 1, 19);
  for (let i = 0; i < 3; i++) rect(ctx, '#132447', 212, 122 + i * 6, 42, 1);
  // Course plot.
  const prog = busy ? frame(t, 120, 40) : 40;
  for (let i = 0; i < Math.min(40, prog); i++) {
    const y = 132 - Math.round(8 * Math.sin(i / 10) + i / 6);
    rect(ctx, S_COL.teal, 213 + i, y, 1, 1);
  }
  rect(ctx, S_COL.magenta, 213 + Math.min(39, prog), 132 - Math.round(8 * Math.sin(Math.min(39, prog) / 10) + Math.min(39, prog) / 6) - 1, 2, 2);
  rect(ctx, S_COL.amber, 248, 120, 4, 1);
  rect(ctx, S_COL.metalDark, 231, 140, 4, 4);
  // Desk.
  rect(ctx, S_COL.metalHi, 206, 143, 54, 2);
  rect(ctx, S_COL.metal, 206, 145, 54, 4);
  rect(ctx, S_COL.metalDark, 208, 149, 50, 6);
  for (let i = 0; i < 6; i++) rect(ctx, (i + frame(t, 500, 6)) % 3 ? S_COL.teal : S_COL.magenta, 212 + i * 7, 146, 3, 1);
}

function sDrawDock(ctx, t, busy) {
  // Docking port on the right wall with a shuttle pod visible through the porthole.
  rect(ctx, S_COL.metalDark, 286, 98, 34, 56);
  rect(ctx, S_COL.metal, 286, 98, 34, 2); rect(ctx, S_COL.metal, 286, 98, 2, 56);
  sHazard(ctx, 288, 150, 32, 3);
  sDisc(ctx, S_COL.metalHi, 304, 118, 12);
  sDisc(ctx, '#050816', 304, 118, 9);
  rect(ctx, '#a9b4e6', 300, 112, 1, 1); rect(ctx, '#ffffff', 309, 123, 1, 1);
  // Shuttle pod.
  rect(ctx, '#d5dbea', 298, 116, 12, 5); rect(ctx, '#d5dbea', 300, 115, 8, 1);
  rect(ctx, S_COL.teal, 304, 117, 3, 2);
  rect(ctx, S_COL.amber, 297, 117 + frame(t, 200, 2), 1, 2);
  // Door seam and status light.
  rect(ctx, '#0b0f24', 303, 132, 2, 18);
  rect(ctx, busy ? (frame(t, 250, 2) ? S_COL.green : '#1d3a2c') : S_COL.green, 292, 134, 2, 2);
}

function sDrawAirlock(ctx, t, scene) {
  rect(ctx, '#0b0f24', 92, 166, 32, 14);
  sHazard(ctx, 92, 166, 32, 2);
  rect(ctx, S_COL.metal, 94, 169, 13, 11); rect(ctx, S_COL.metal, 109, 169, 13, 11);
  rect(ctx, S_COL.metalHi, 94, 169, 13, 1); rect(ctx, S_COL.metalHi, 109, 169, 13, 1);
  const lit = scene.busy && scene.busy.enter;
  rect(ctx, lit && frame(t, 200, 2) ? S_COL.amber : S_COL.green, 88, 170, 2, 2);
  rect(ctx, lit && frame(t, 200, 2) ? S_COL.amber : S_COL.green, 126, 170, 2, 2);
}

function drawBackground(ctx, scene) {
  const t = scene.t || 0, busy = scene.busy || {};
  sDrawWallAndFloor(ctx, t, scene);
  sDrawWindow(ctx, t);
  sDrawRacks(ctx, t, busy.read);
  sDrawWorkbench(ctx, t, busy.edit);
  sDrawReactor(ctx, t, busy.test, scene.failing);
  sDrawEngine(ctx, t, busy.run);
  sDrawRepairBay(ctx, t, busy.fix);
  sDrawCommandTable(ctx, t, busy.think || busy.delegate, scene.openTasks);
  sDrawComms(ctx, t, busy.web);
  sDrawBridge(ctx, t, busy.review);
  sDrawDock(ctx, t, busy.leave);
  sDrawAirlock(ctx, t, scene);
  // Alarm beacons on the wall light up when anything fails.
  for (const bx of [60, 260]) {
    const on = scene.failing && frame(t, 250, 2);
    rect(ctx, '#2a1020', bx, 0, 6, 3);
    rect(ctx, on ? S_COL.red : '#4a1424', bx + 1, 3, 4, 2);
  }
}

// ---------------------------------------------------------------- characters

// 11 wide; rows 0-10 are head and torso. Legs and arms are drawn separately so they animate.
// Crew: W helmet, w helmet shade, v visor, V visor glint, s suit, k stripe, b belt.
const S_CREW = [
  '...WWWWW...',
  '..WWWWWWW..',
  '.WWvvvvvWW.',
  '.WvvvvVVvw.',
  '.WvvvvvVvw.',
  '.WWvvvvvww.',
  '..wwwwwww..',
  '..sskkkss..',
  '..sskkkss..',
  '..sssssss..',
  '..bbbbbbb..',
];
// Captain: C cap, y gold, K brim, h hair, s skin, e eye, c coat, Y braid, b belt.
const S_CAPTAIN = [
  '...CCCCC...',
  '..CCCyCCC..',
  '..yyyyyyy..',
  '..hKKKKKKK.',
  '..hssssss..',
  '..hssesse..',
  '...ssssss..',
  '.YYcccccYY.',
  '..cccYccc..',
  '..cccYccc..',
  '..bbbybbb..',
];

function drawCharacter(ctx, agent, pose) {
  const { x, y, t = 0, walking, working, facing = 1, alpha = 1 } = pose;
  const S = 2, flip = facing < 0;
  const hue = agent.hue ?? 200;
  const lead = agent.isLead;
  const seedPhase = ((agent.seed || 0) % 17) * 0.37;
  const step = walking ? frame(t, 120, 4) : 0;
  let lift = 0;
  if (!walking && !working) lift = Math.round(1.2 + Math.sin(t / 480 + seedPhase) * 1.2); // zero-g float
  if (walking) lift = step % 2 ? 1 : 0;
  if (working) lift = frame(t, 160, 2) ? 1 : 0;
  const x0 = Math.round(x - 11), yFeet = Math.round(y);
  const yTop = yFeet - 14 * S - lift; // body rows start here (lifted)

  ctx.save();
  ctx.globalAlpha *= alpha;
  // Shadow (shrinks while floating).
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillRect(x0 + 3 + lift, yFeet - 1, 16 - lift * 2, 2);

  const px = (i, j, c, yBase = yTop) => {
    const col = flip ? 10 - i : i;
    ctx.fillStyle = c;
    ctx.fillRect(x0 + col * S, yBase + j * S, S, S);
  };

  const failFlash = agent.failing && frame(t, 200, 2);
  const pal = lead ? {
    C: '#1d2550', y: '#ffc94d', K: '#0f1430', h: '#3a2a20', s: '#f1c27d', e: '#1b1b1b',
    c: '#5a2d91', Y: '#ffc94d', b: '#1a1530',
  } : {
    W: '#e8ecf5', w: '#a9b3cc',
    v: failFlash ? S_COL.red : `hsl(${hue} 85% 52%)`, V: failFlash ? '#ffd0d6' : `hsl(${hue} 95% 82%)`,
    s: '#d5dbea', k: `hsl(${hue} 80% 55%)`, b: '#3b4466',
  };
  const legC = lead ? '#1a1d33' : '#c3cade', legShade = lead ? '#10131f' : '#8c97b5', boot = lead ? '#0b0d16' : '#3b4466';
  const armC = lead ? '#5a2d91' : '#d5dbea', hand = lead ? '#f1c27d' : `hsl(${hue} 70% 45%)`;

  // Back arm (drawn first so the body covers it).
  const swing = walking ? (step === 1 ? 1 : step === 3 ? -1 : 0) : 0;
  px(1, 8 + Math.max(0, swing), armC); px(1, 9 + Math.max(0, swing), armC); px(1, 10 + Math.max(0, swing), hand);

  // Body.
  const rows = lead ? S_CAPTAIN : S_CREW;
  rows.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      const k = row[i];
      if (k === '.' || !pal[k]) continue;
      px(i, j, pal[k]);
    }
  });
  // Helmet beacon: hue normally, amber blink when waiting for the user.
  if (!lead) {
    const beacon = agent.waiting ? (frame(t, 180, 2) ? S_COL.amber : '#553a00') : (frame(t, 900, 3) === 0 ? `hsl(${hue} 90% 75%)` : `hsl(${hue} 60% 40%)`);
    px(7, -1, '#8891b8'); px(7, -2, beacon);
  } else if (agent.waiting && frame(t, 180, 2)) {
    px(5, -1, S_COL.amber);
  }

  // Legs (rows 11-13), relative to the feet so the float lifts them too.
  const legBase = yTop;
  const legLiftL = walking && step === 0 ? 1 : 0, legLiftR = walking && step === 2 ? 1 : 0;
  const drawLeg = (c0, l) => {
    for (const j of [11, 12]) { px(c0, j - l, legC, legBase); px(c0 + 1, j - l, legC, legBase); px(c0 + 2, j - l, legShade, legBase); }
    px(c0, 13 - l, boot, legBase); px(c0 + 1, 13 - l, boot, legBase); px(c0 + 2, 13 - l, boot, legBase);
  };
  drawLeg(2, legLiftL);
  drawLeg(6, legLiftR);

  // Front arm: reaches out and taps while working, swings while walking.
  if (working) {
    const up = frame(t, 160, 2);
    px(9, 8, armC); px(10, 8 - up, armC); px(11, 8 - up, hand);
    if (up && !lead) px(12, 7, `hsl(${hue} 95% 80%)`); // little tool spark
  } else {
    const s = -swing;
    px(9, 8 + Math.max(0, s), armC); px(9, 9 + Math.max(0, s), armC); px(9, 10 + Math.max(0, s), hand);
  }
  ctx.restore();
}

// ---------------------------------------------------------------- effects

function drawEffects(ctx, scene, agent, pose) {
  if (!agent.failing) return;
  const t = pose.t ?? scene.t ?? 0;
  const atReactor = agent.activity === 'test';
  const cx = atReactor ? 148 : Math.round(pose.x), cy = atReactor ? 30 : Math.round(pose.y) - 30;
  // Sparks flying off the reactor (or around the failing crew member).
  for (let i = 0; i < 12; i++) {
    const life = ((t / 40) + i * 7) % 16;
    const dir = (i * 2.399) % (Math.PI * 2);
    const sx = cx + Math.round(Math.cos(dir) * life * (atReactor ? 1.4 : 0.8));
    const sy = cy + Math.round(Math.sin(dir) * life * 0.9 + life * life * 0.04);
    ctx.save(); ctx.globalAlpha *= Math.max(0, 1 - life / 16);
    rect(ctx, ['#fff3b0', S_COL.amber, S_COL.red][i % 3], sx, sy, 1, 1);
    ctx.restore();
  }
  // Smoke puffs drifting in zero-g.
  for (let i = 0; i < 3; i++) {
    const r = ((t / 70) + i * 9) % 24;
    sGlow(ctx, '#6b6f85', cx - 4 + i * 4, cy - 6 - r, 4, 3, 0.4 * (1 - r / 24));
  }
  // Warning sign above the reactor.
  if (atReactor && frame(t, 300, 2)) {
    rect(ctx, S_COL.red, 145, 0, 7, 3);
    rect(ctx, '#ffffff', 148, 0, 1, 2);
  }
}

function drawForeground(ctx, scene) {
  if (!scene.failing) return;
  const t = scene.t || 0;
  const pulse = 0.5 + 0.5 * Math.sin(t / 160);
  sGlow(ctx, S_COL.red, 0, 0, S_W, S_H, 0.05 + 0.09 * pulse);
  // Rotating strobe sweep.
  const sx = Math.round((t / 4) % (S_W + 80)) - 40;
  sGlow(ctx, S_COL.red, sx, 0, 40, S_H, 0.08);
}

const theme = {
  apiVersion: 1,
  id: 'space',
  name: 'Agent Station',
  width: S_W, height: S_H,
  spots: {
    read:     { x: 28,  y: 84,  label: 'Data archive' },
    edit:     { x: 87,  y: 84,  label: 'Holo workbench' },
    test:     { x: 148, y: 84,  label: 'Reactor core' },
    run:      { x: 207, y: 84,  label: 'Engine console' },
    fix:      { x: 266, y: 84,  label: 'Repair bay' },
    web:      { x: 36,  y: 166, label: 'Comms array' },
    review:   { x: 233, y: 162, label: 'Bridge viewscreen' },
    think:    { x: 160, y: 140, label: 'Command table' },
    delegate: { x: 140, y: 142, label: 'Command table' },
    enter:    { x: 108, y: 158, label: 'Airlock' },
    leave:    { x: 298, y: 152, label: 'Shuttle dock' },
  },
  entrance: { x: 108, y: 178 },
  leadHome: { x: 160, y: 140 },
  character: { height: 30, crowdSpacing: 18, walkSpeed: 70, hitWidth: 10 },
  names: {
    lead: 'Captain',
    helpers: ['Nova', 'Orbit', 'Comet', 'Quasar', 'Luna', 'Rocket', 'Nebula', 'Pulsar', 'Astro', 'Vega', 'Zenith', 'Cosmo'],
    personalities: ['by-the-book', 'daredevil', 'nervous rookie', 'stoic', 'chatty', 'dramatic'],
  },
  vocab: {
    till: 'Fuel burn',
    title: 'Agent Station',
    icon: '🚀',
    leadRole: 'captain',
    crew: 'Crew',
    tasks: 'missions',
    noTasks: 'No missions yet',
    crewIcon: '👩‍🚀',
    legendTask: 'new mission',
    legendJoin: 'crew docks',
    legendFail: 'failed (alarm)',
    legendWait: 'needs you',
    failing: 'reactor alarm',
    done: 'undocked',
    notes: {
      taskStart: 'Reviewing the mission',
      joining: 'Docking',
      leadIdle: 'Awaiting orders',
      waiting: 'Requesting clearance!',
      done: 'Mission complete',
    },
  },
  ui: {
    bg: '#0a0d1e', panel: '#151a36', ink: '#e6ecff', dim: '#8891b8', accent: '#2de2e6',
    ticketBg: '#111833', ticketInk: '#d8f7ff', ticketEdge: '#ff3cac',
    font: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace',
  },
  drawBackground,
  drawCharacter,
  drawEffects,
  drawForeground,
};
export default theme;
