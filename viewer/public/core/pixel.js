// Drawing helpers for theme authors. Use any of these, or plain canvas calls.
// Everything is drawn in the theme's logical pixels; the engine scales the canvas.

// Filled rectangle, snapped to whole pixels.
export function rect(ctx, color, x, y, w, h) {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), w, h);
}

// Pixel-grid sprite from strings: one character per pixel, '.' is transparent.
//   const hero = pixelSprite(['.aa.', 'abba'], { a: '#fff', b: '#f00' });
//   hero(ctx, x, y, { scale: 2, palette: { b: 'hsl(200 60% 55%)' }, flip: true });
// (x, y) is the sprite's bottom centre, so characters stand on their spot.
export function pixelSprite(rows, basePalette) {
  const h = rows.length, w = Math.max(...rows.map(r => r.length));
  const draw = (ctx, x, y, { scale = 1, palette = {}, flip = false, alpha = 1, offset } = {}) => {
    const pal = { ...basePalette, ...palette };
    const ox = Math.round(x - (w * scale) / 2), oy = Math.round(y - h * scale);
    ctx.globalAlpha = alpha;
    for (let j = 0; j < h; j++) {
      const row = rows[j];
      for (let i = 0; i < row.length; i++) {
        const k = row[i];
        if (k === '.' || k === ' ' || !pal[k]) continue;
        const [dx, dy] = offset ? offset(k, i, j) : [0, 0];
        const col = flip ? w - 1 - i : i;
        ctx.fillStyle = pal[k];
        ctx.fillRect(ox + (col + dx) * scale, oy + (j + dy) * scale, scale, scale);
      }
    }
    ctx.globalAlpha = 1;
  };
  draw.width = w; draw.height = h;
  return draw;
}

// Load an image that sits next to your theme file (call from theme.load()).
//   const img = await loadImage(new URL('./chef.png', import.meta.url));
export function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`could not load ${url}`));
    img.src = String(url);
  });
}

// Sprite sheet of equal frames, read left to right, top to bottom.
//   const chef = spriteSheet(img, 16, 24);
//   chef.draw(ctx, frameIndex, x, y, { flip, alpha });   // (x, y) = bottom centre
export function spriteSheet(img, frameW, frameH) {
  const cols = Math.max(1, Math.floor(img.width / frameW));
  return {
    frameW, frameH,
    frames: cols * Math.max(1, Math.floor(img.height / frameH)),
    draw(ctx, frame, x, y, { flip = false, alpha = 1, scale = 1 } = {}) {
      const sx = (frame % cols) * frameW, sy = Math.floor(frame / cols) * frameH;
      const w = frameW * scale, h = frameH * scale;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(Math.round(x - w / 2), Math.round(y - h));
      if (flip) { ctx.translate(w, 0); ctx.scale(-1, 1); }
      ctx.drawImage(img, sx, sy, frameW, frameH, 0, 0, w, h);
      ctx.restore();
    },
  };
}

// Frame counter for simple animations: frame(t, 150, 4) cycles 0..3 every 150 ms.
export function frame(t, ms, count) {
  return Math.floor(t / ms) % count;
}
