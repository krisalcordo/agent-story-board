# Writing a theme

A theme decides what your agents *look like*: a kitchen, a space station, a pirate ship, a blank grid. The engine decides what they *do*. You only draw; you never parse events, move characters or lay out the page.

Fastest start: copy `viewer/public/themes/_template/` to `~/.agent-kitchen/themes/my-theme/`, change `id` to `my-theme`, open the viewer and pick it from the dropdown (or add `?theme=my-theme` to the URL).

## Who does what

| Your theme controls | The engine handles |
|---|---|
| Canvas size (logical pixels) | Reading events, live and replay, the timeline and rewind |
| Where each activity happens (`spots`) | Walking characters between spots at `walkSpeed` |
| Background, characters, effects, foreground | Spreading characters who share a spot (`crowdSpacing`) |
| Character names and personalities | Name tags, speech bubbles (placed `character.height` above the feet) |
| All on-page wording (`vocab`) | Hover cards, the task rail, depth sorting by `y` |
| Page colours and font (`ui`) | Scaling the canvas up crisply |

## Activities

Every tool call an agent makes is mapped to one activity. You give each one a spot on screen.

| Activity | Means | Comes from | Kitchen | Idea for yours |
|---|---|---|---|---|
| `read` | Looking things up | read, grep, glob, search tools | Pantry | Library, archive, sonar |
| `edit` | Changing code | write/edit tools | Chopping board | Workbench, forge |
| `test` | Running tests | `jest`, `vitest`, `pytest`, `npm test`... | Stove | Test chamber, firing range |
| `run` | Other shell commands, builds | other shell commands (unknown tools land here too) | Oven | Engine room, furnace |
| `web` | Going online | web fetch/search | Delivery door | Antenna, telescope, harbour |
| `review` | Checking work | review/diff steps | Plating counter | Inspection desk |
| `think` | Nothing happening for ~4 s | no tool activity | Ticket rail | Bench, campfire, bridge |
| `fix` | Editing right after a failed test | edit following a failing `test` | Sink | Repair bay, hospital |
| `delegate` | Handing work to a helper (optional, falls back to `think`) | lead spawning helpers | Ticket rail | Briefing table |
| `enter` | A helper has just been spawned | `agent_spawn` | Kitchen door | Airlock, gangplank |
| `leave` | A helper finished | `agent_done` | Serving window | Escape pod, exit |

The lead (orchestrator) idles at `leadHome`; helpers idle at `think`. A failed test sets `agent.failing` until the next test passes, and `agent.waiting` means the agent needs *you* (a permission prompt, a question). Make both impossible to miss.

## The theme object

A theme is one ES module. It must import helpers only via `import { ... } from '../../core/pixel.js';`, prefix its own top-level names (`SPC_`, `PIR_`...), and end with:

```js
const theme = { /* ... */ };
export default theme;
```

The static build strips the import and wraps each theme in its own function scope, so unprefixed names or a different export shape will break it.

| Field | Required | Default | Notes |
|---|---|---|---|
| `id` | yes | | lowercase, digits, dashes; used in `?theme=` |
| `name` | yes | | shown in the dropdown |
| `apiVersion` | | `1` | |
| `width`, `height` | | `320`, `180` | logical pixels |
| `spots` | yes | | `{ read: {x, y, label}, ... }` for every activity; `x, y` is where the feet go, inside the canvas |
| `entrance` | yes | | `{x, y}` where new characters appear |
| `leadHome` | yes | | `{x, y}` where the lead stands while thinking |
| `character.height` | | `24` | feet to top of head; bubbles sit above this |
| `character.crowdSpacing` | | `16` | gap between characters on one spot |
| `character.walkSpeed` | | `70` | px per second at 1x |
| `character.hitWidth` | | `10` | half-width of the hover box |
| `names.lead` | | `'Lead'` | |
| `names.helpers` | | `['Bolt', 'Sprocket', 'Pixel', ...]` (12) | non-empty; picked by `seed` |
| `names.personalities` | | `['eager', 'grumpy', 'anxious perfectionist', 'chill', 'chatty', 'dramatic']` | |
| `vocab.title`, `vocab.icon` | | `'Agent Story Board'`, `'🎬'` | header |
| `vocab.leadRole`, `crew`, `crewIcon`, `tasks`, `noTasks` | | `'lead'`, `'Crew'`, `'👥'`, `'tasks'`, `'No tasks yet'` | |
| `vocab.legendTask`, `legendJoin`, `legendFail`, `legendWait` | | `'new task'`, `'helper joins'`, `'failed'`, `'needs you'` | timeline legend |
| `vocab.failing`, `vocab.done` | | `'failing'`, `'finished'` | hover card states |
| `vocab.notes.*` | | `taskStart: 'Reading the task'`, `joining: 'Joining in'`, `leadIdle: 'Waiting for the next task'`, `waiting: 'Needs you!'`, `done: 'Done!'` | stock speech lines |
| `ui` | | `bg #1d1a24`, `panel #2a2633`, `ink #f4ecdf`, `dim #a39b8f`, `accent #ffd166`, `ticketBg #fffaf0`, `ticketInk #2b2b2b`, `ticketEdge #c92a2a`, `font` monospace | page chrome |
| `drawBackground(ctx, scene)` | yes | | |
| `drawCharacter(ctx, agent, pose)` | yes | | |
| `drawEffects(ctx, scene, agent, pose)` | | | |
| `drawForeground(ctx, scene)` | | | |
| `async load()` | | | runs once before the first draw |

Override only what you need: `vocab: { notes: { done: 'Order up!' } }` keeps every other default.

## The draw contract

Each frame the engine calls:

1. `drawBackground(ctx, scene)`
2. for each character, sorted by `y` (back to front): `drawCharacter(ctx, agent, pose)`, then `drawEffects(ctx, scene, agent, pose)` if given
3. `drawForeground(ctx, scene)` if given (things that should cover feet: counters, railings, plants)

`ctx` is a 2D canvas context in your logical pixels. Draw functions should be pure: same inputs, same picture, so rewinding looks right. Use `scene.t` / `pose.t` for animation, never `Date.now()` or `Math.random()` (use `agent.seed` for per-character variety).

```js
scene = {
  t,          // ms animation clock (follows playback, including rewind and speed)
  width, height,
  busy,       // { edit: true, test: true, ... } while someone works there
  openTasks,  // tasks not yet done
  failing,    // true if any character is failing
  agents,     // every character
}
agent = {
  id, isLead, seed,  // seed: stable number per agent
  name, personality, // from theme.names
  hue,               // 0..359, a stable colour per agent
  activity,          // one of the activities above
  label,             // what it's doing ("Edit src/login.tsx") or a stock note
  status,            // 'ok' | 'error' | 'blocked'
  failing, waiting, done,
}
pose = {
  x, y,        // bottom centre: the feet
  t,           // ms clock for this character
  walking,     // moving between spots
  working,     // arrived and busy at its station
  facing,      // 1 right, -1 left
  alpha,       // fade in/out on enter/leave; multiply your alpha by it
}
```

Ideas: light up a station while `scene.busy.test`, flash the room red while `scene.failing`, stack paper on a desk per `scene.openTasks.length`.

## Pixel-grid art (no image files)

`pixelSprite` turns strings into a sprite. One character per pixel, `.` is transparent, and you can swap palette entries per call. `(x, y)` is the bottom centre, so pass the pose straight in.

```js
import { pixelSprite, frame } from '../../core/pixel.js';

const SPC_BOT = pixelSprite([
  '.ggg.',
  'gwgwg',
  '.bbb.',
  'bbbbb',
  '.l.l.',
], { g: '#ccc', w: '#0ff', b: '#888', l: '#333' });

function SPC_drawCharacter(ctx, agent, pose) {
  const bob = pose.walking && frame(pose.t, 150, 2);  // 0/1 every 150 ms
  SPC_BOT(ctx, pose.x, pose.y - bob, {
    scale: 3, flip: pose.facing < 0, alpha: pose.alpha,
    palette: { b: `hsl(${agent.hue} 60% 55%)` },       // tint per agent
  });
}
```

`rect(ctx, color, x, y, w, h)` draws pixel-snapped boxes, which is all a background really needs. `ctx.fillText` works too.

## PNG sprite sheets

Put PNGs next to `theme.js`, load them in `load()`, and draw frames with `spriteSheet`. Frames are equal-sized, read left to right, top to bottom.

```js
import { loadImage, spriteSheet, frame } from '../../core/pixel.js';

let PIR_crew = null, PIR_deck = null;

const theme = {
  // ...
  async load() {
    PIR_deck = await loadImage(new URL('./deck.png', import.meta.url));
    PIR_crew = spriteSheet(await loadImage(new URL('./crew.png', import.meta.url)), 16, 24);
  },
  drawBackground(ctx) { ctx.drawImage(PIR_deck, 0, 0); },
  drawCharacter(ctx, agent, pose) {
    // row 0: idle (frames 0-3), row 1: walk (4-7), row 2: work (8-11)
    const row = pose.walking ? 1 : pose.working ? 2 : 0;
    PIR_crew.draw(ctx, row * 4 + frame(pose.t, 120, 4), pose.x, pose.y, { flip: pose.facing < 0, alpha: pose.alpha });
  },
};
export default theme;
```

Always build URLs with `new URL('./file.png', import.meta.url)` so they resolve wherever the theme is served from. Keep art at 1x; the engine scales the canvas with nearest-neighbour.

## Effects: failing and waiting

`drawEffects` runs right after each character, so it sits on top of them. The engine already shows a speech bubble for waiting agents; your job is the drama.

```js
function SPC_drawEffects(ctx, scene, agent, pose) {
  const top = pose.y - theme.character.height;
  if (agent.failing && frame(scene.t, 200, 2)) {          // blinking red
    ctx.globalAlpha = 0.5 * pose.alpha;
    rect(ctx, '#ff3b30', pose.x - 8, top, 16, theme.character.height);
    ctx.globalAlpha = 1;
  }
  if (agent.waiting) rect(ctx, '#ffd166', pose.x - 1, top - 8 + frame(scene.t, 300, 2), 2, 5);  // bouncing "!"
  if (agent.done) { /* sparkle, wave, checkmark... */ }
}
```

Kitchen examples: a failing test sets the pan on fire; a waiting chef waves. Smoke, sparks, alarms and question marks all work. Reset `globalAlpha` and any other `ctx` state you change.

## Install and test a personal theme

1. Create `~/.agent-kitchen/themes/<id>/theme.js` (the folder name should match `id`). Assets go in the same folder.
2. Check it: `npm run theme:check -- ~/.agent-kitchen/themes/<id>/theme.js` prints any problems (missing spots, spots off-canvas, missing draw functions, bad `id`).
3. Start the viewer (`npm start`), pick your theme in the header dropdown, or open `?theme=<id>`. Personal themes are served at `/user-themes/<id>/`, so `'../../core/pixel.js'` resolves just like for built-ins. Reload the page after each edit.
4. Watch a replay with lots going on: scrub the timeline back and forth, try 4x speed, and find a failing test and a waiting agent.

Built-in themes live in `viewer/public/themes/<id>/theme.js` and are listed in `viewer/public/themes/index.js`.

## Before you share

- [ ] `npm run theme:check` prints nothing
- [ ] File ends with `const theme = {...};` then `export default theme;`
- [ ] Only import is from `'../../core/pixel.js'`; every top-level name has your prefix
- [ ] Every activity has a spot inside the canvas, with room for `crowdSpacing` neighbours and a bubble above
- [ ] Characters stand with their feet on `pose.y`, flip with `facing`, fade with `alpha`
- [ ] No `Date.now()` or `Math.random()` in draw code; rewinding looks the same as playing
- [ ] Failing and waiting are visible from across the room
- [ ] 6+ helpers at once still read clearly (crowd a single station to check)
- [ ] `character.height` matches your sprite, so bubbles don't cover heads
- [ ] Assets load via `new URL(..., import.meta.url)`, and you have the right to share them
- [ ] `ui` colours give readable text on `bg` and `panel`
