#!/usr/bin/env node
// Check a theme against the contract:  npm run theme:check -- path/to/theme.js
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { validateTheme, withDefaults } from '../viewer/public/core/theme-api.js';
import { ACTIVITIES } from '../viewer/public/core/scene.js';

const paths = process.argv.slice(2);
if (!paths.length) { console.error('usage: npm run theme:check -- <theme.js> [...]'); process.exit(2); }

// A canvas stand-in that records nothing, so draw functions can be smoke-tested in Node.
const ctx = new Proxy({}, { get: (_, k) => (k in stub ? stub[k] : () => {}), set: () => true });
const stub = { measureText: () => ({ width: 10 }), createLinearGradient: () => ({ addColorStop() {} }), createRadialGradient: () => ({ addColorStop() {} }) };

let failed = 0;
for (const p of paths) {
  let mod;
  try { mod = await import(pathToFileURL(resolve(p)).href); }
  catch (e) { console.log(`✗ ${p}\n  could not import: ${e.message}`); failed++; continue; }
  const errs = validateTheme(mod.default);
  if (!errs.length) {
    const t = withDefaults(mod.default);
    const agent = (isLead, i) => ({ id: 'a' + i, isLead, seed: i * 9973, name: 'X', personality: 'p', hue: i * 60, activity: 'edit', label: 'Edit a file', status: 'ok', failing: i === 2, waiting: i === 3, done: false });
    const agents = [agent(true, 0), agent(false, 1), agent(false, 2), agent(false, 3)];
    const scene = { t: 1234, width: t.width, height: t.height, busy: Object.fromEntries(ACTIVITIES.map(a => [a, true])), openTasks: 2, failing: true, agents };
    try {
      t.drawBackground(ctx, scene);
      for (const [i, a] of agents.entries()) {
        const pose = { x: 100, y: 100, t: 1234, walking: i % 2 === 0, working: i % 2 === 1, facing: i % 2 ? 1 : -1, alpha: 1 };
        t.drawCharacter(ctx, a, pose);
        t.drawEffects?.(ctx, scene, a, pose);
      }
      t.drawForeground?.(ctx, scene);
    } catch (e) { errs.push(`draw functions threw with a sample scene: ${e.message}`); }
  }
  if (errs.length) { failed++; console.log(`✗ ${p}\n` + errs.map(e => '  - ' + e).join('\n')); }
  else console.log(`✓ ${p} (${mod.default.id}: ${mod.default.name})`);
}
process.exit(failed ? 1 : 0);
