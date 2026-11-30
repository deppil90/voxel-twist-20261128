// One run of Bloomdeep: a single world, a single delver and the lantern that has to last. This
// module owns the four states (title, play, win, lose), the clock, the HUD numbers, mining and
// placing, the camera and the little particle bursts. It draws nothing — render.js does that —
// and it leaves the rules of living blocks to growth.js.

import {
  AIR, BEST_KEY, BLOOM, BLOCKS, CRYSTAL, DEEPSTONE, GEM, GEMS, GROWTH, HINTS, HOTBAR, LIGHT, ROOT,
  SOIL, SPORE, STONE, TILE, VIEW,
} from './config.js';
import { chance, createRandom } from './random.js';
import { createWorld, spawnPoint } from './world.js';
import { addSpore, addWildSpore, createGrowth, forgetTile, updateGrowth } from './growth.js';
import {
  canPlace, createPlayer, inReach, playerCenter, updateMining, updatePlayer,
} from './player.js';
import { createLight, isLow, refillLight, updateLight } from './light.js';

export const MODE_TITLE = 'title';
export const MODE_PLAY = 'play';
export const MODE_WIN = 'win';
export const MODE_LOSE = 'lose';

/** Which satchel slot a placeable block spends, and what the game calls it in a message. */
const SATCHEL = { [SOIL]: 'soil', [STONE]: 'stone', [SPORE]: 'spore' };
const LABEL = { [SOIL]: 'Soil', [STONE]: 'Stone', [SPORE]: 'Spore' };

/** The fastest win stored in this browser, in seconds, or 0 when nobody has won here yet. */
function readBest() {
  try {
    const seconds = Number.parseFloat(window.localStorage.getItem(BEST_KEY) ?? '');
    return Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  } catch {
    return 0;
  }
}

function storeBest(seconds) {
  try {
    window.localStorage.setItem(BEST_KEY, String(Math.round(seconds)));
  } catch {
    // Storage can be blocked; then the record simply does not outlive the tab.
  }
}

/** A game around a seed, sitting on the title screen. */
export function createGame(seed) {
  const game = { best: readBest(), sound: null };
  resetGame(game, seed);
  return game;
}

/**
 * Rebuild the world, the delver and the lantern from a seed. Title, restart and every staged
 * screenshot scene come through here, so a scene is always a fresh run.
 */
export function resetGame(game, seed) {
  game.seed = seed >>> 0;
  game.rng = createRandom(game.seed);
  game.world = createWorld(game.rng);

  const home = spawnPoint(game.world);
  game.player = createPlayer(home.x, home.y);
  game.growth = createGrowth(game.world, game.rng);

  // Every wild Spore baked into the rock starts its own countdown now.
  for (let y = 0; y < game.world.height; y += 1) {
    for (let x = 0; x < game.world.width; x += 1) {
      if (game.world.get(x, y) === SPORE) addWildSpore(game.growth, x, y);
    }
  }

  game.light = createLight();
  game.run = { mode: MODE_TITLE, time: 0, gems: 0, message: '', messageUntil: 0 };
  // Field notes: each action the delver performs retires its note for the rest of the run.
  game.hints = { show: true, done: {} };
  game.fx = [];
  game.mine = { tx: -1, ty: -1, t: 0 };
  game.selected = 0;
  game.target = null;
  game.now = 0;
  game.clock = 0;
  game.warned = false;
  updateCamera(game, 0, true);
}

/** Start a new descent from the title, win or lose screen. */
export function beginRun(game, seed = game.seed + 1) {
  resetGame(game, seed);
  game.run.mode = MODE_PLAY;
  say(game, 'Six Heart-Gems wait below. Mind the lantern.', 5);
}

/** The field note still waiting to be earned, or null once they are all done or hidden. */
export function currentHint(game) {
  if (!game.hints.show) return null;
  return HINTS.find((hint) => !game.hints.done[hint.done]) ?? null;
}

/** Cross off the note for an action just performed; a chime marks the hand-off to the next. */
function earnHint(game, action) {
  if (game.hints.done[action]) return;
  game.hints.done[action] = true;
  if (currentHint(game) !== null) game.sound?.('hint');
}

/** Metres of depth below the surface, the number the HUD shows and the lantern drains by. */
export function depthOf(game) {
  return Math.max(0, Math.floor(game.player.body.y + 0.9) - game.world.surface);
}

/** Put a line in the toast slot for a few seconds. */
function say(game, text, seconds = 2.4) {
  game.run.message = text;
  game.run.messageUntil = game.clock + seconds;
}

/** A short burst of debris or sparks at a tile: mining chips, harvest motes, planting dust. */
export function spawnBurst(game, tx, ty, kind, count = 7) {
  const block = BLOCKS[kind] ?? BLOCKS[SOIL];
  const palette = [block.face, block.edge, '#ffffff'];
  for (let i = 0; i < count; i += 1) {
    game.fx.push({
      x: tx + 0.2 + game.rng() * 0.6,
      y: ty + 0.2 + game.rng() * 0.6,
      vx: (game.rng() - 0.5) * 3.4,
      vy: -1.2 - game.rng() * 2.6,
      life: 0.35 + game.rng() * 0.45,
      maxLife: 0.8,
      size: 2 + game.rng() * 2.6,
      color: palette[i % palette.length],
    });
  }
}

/** Let the particles age, drift and fall, and keep only the ones still alive. */
function ageParticles(game, dt) {
  for (const mote of game.fx) {
    mote.life -= dt;
    mote.x += mote.vx * dt;
    mote.y += mote.vy * dt;
    mote.vy += 9 * dt;
    mote.vx *= 0.98;
  }
  game.fx = game.fx.filter((mote) => mote.life > 0);
  if (game.fx.length > 240) game.fx = game.fx.slice(-240);
}

/** Ease the camera toward the delver, stopping at the world's edges; snap places it at once. */
export function updateCamera(game, dt, snap = false) {
  const focus = playerCenter(game.player);
  const wantX = focus.x * TILE - VIEW.width / 2;
  const wantY = focus.y * TILE - VIEW.height / 2 + 34;
  const edgeX = Math.max(0, game.world.width * TILE - VIEW.width);
  const edgeY = Math.max(0, game.world.height * TILE - VIEW.height);
  const aimX = Math.max(0, Math.min(edgeX, wantX));
  const aimY = Math.max(0, Math.min(edgeY, wantY));
  if (snap) {
    game.camera = { x: aimX, y: aimY };
    return;
  }
  const follow = 1 - Math.exp(-9 * dt);
  game.camera.x += (aimX - game.camera.x) * follow;
  game.camera.y += (aimY - game.camera.y) * follow;
}

/** The world tile under a point in view pixels, for the crosshair and the mining target. */
export function tileUnderMouse(game, mouse) {
  const worldX = (mouse.x + game.camera.x) / TILE;
  const worldY = (mouse.y + game.camera.y) / TILE;
  return { x: Math.floor(worldX), y: Math.floor(worldY) };
}

/** Note the hovered tile and whether the delver could act on it. */
export function updateTarget(game, mouse) {
  if (!mouse) {
    game.target = null;
    return;
  }
  const tile = tileUnderMouse(game, mouse);
  const inside = game.world.inBounds(tile.x, tile.y);
  game.target = {
    x: tile.x,
    y: tile.y,
    kind: inside ? game.world.get(tile.x, tile.y) : AIR,
    reach: inside && inReach(game.player, tile.x, tile.y),
  };
}

/** Everything a broken block gives back: materials, light, gems and the sounds around it. */
function collect(game, x, y, kind) {
  const { world, player } = game;
  const bag = player.inv;
  earnHint(game, 'mined');
  world.set(x, y, AIR);
  forgetTile(game.growth, x, y);
  game.mine.tx = -1;
  game.mine.ty = -1;
  spawnBurst(game, x, y, kind, kind === GEM || kind === BLOOM ? 12 : 7);

  if (kind === SOIL || kind === ROOT) {
    bag.soil += 1;
    game.sound?.('break');
    if (chance(game.rng, GROWTH.sporeFromSoil)) {
      bag.spore += 1;
      say(game, 'A Spore was hiding in the soil.');
    }
    return;
  }
  if (kind === STONE || kind === DEEPSTONE) {
    bag.stone += 1;
    game.sound?.('break');
    return;
  }
  if (kind === SPORE) {
    bag.spore += 1;
    say(game, 'Spore gathered. Plant it (3) to grow light.');
    game.sound?.('spore');
    return;
  }
  if (kind === BLOOM) {
    refillLight(game.light, LIGHT.bloomRefill);
    if (chance(game.rng, GROWTH.sporeFromBloom)) bag.spore += 1;
    earnHint(game, 'harvested');
    say(game, 'Bloom harvested: light restored.');
    game.sound?.('harvest');
    return;
  }
  if (kind === CRYSTAL) {
    refillLight(game.light, LIGHT.crystalRefill);
    bag.stone += 1;
    game.sound?.('harvest');
    return;
  }
  if (kind !== GEM) return;

  game.run.gems += 1;
  earnHint(game, 'gem');
  game.sound?.('gem');
  if (game.run.gems < GEMS) {
    say(game, `Heart-Gem ${game.run.gems} of ${GEMS}.`);
    return;
  }
  game.run.mode = MODE_WIN;
  game.run.message = '';
  game.sound?.('win');
  if (!game.best || game.run.time < game.best) {
    game.best = game.run.time;
    storeBest(game.best);
  }
}

/** Spend the selected block on an empty tile in reach, if the satchel has one. */
export function placeSelected(game, tx, ty) {
  const kind = HOTBAR[game.selected];
  const slot = SATCHEL[kind];
  if (game.player.inv[slot] <= 0) {
    say(game, `No ${LABEL[kind]} left: mine some more.`);
    return false;
  }
  if (!canPlace(game.player, game.world, tx, ty)) return false;
  game.world.set(tx, ty, kind);
  if (kind === SPORE) {
    addSpore(game.growth, tx, ty, GROWTH.germinateMin + game.rng() * 1.5);
    earnHint(game, 'planted');
  }
  game.player.inv[slot] -= 1;
  spawnBurst(game, tx, ty, kind, 5);
  game.sound?.(kind === SPORE ? 'spore' : 'place');
  return true;
}

/**
 * Advance the game by one fixed step. `ctl` carries the frame's intent: move (-1..1), jump (a
 * fresh press), mine (tile or null) and place (tile or null). Only play steps the rules.
 */
export function stepGame(game, dt, ctl) {
  game.clock += dt;
  ageParticles(game, dt);
  if (game.run.mode !== MODE_PLAY) {
    updateCamera(game, dt);
    return;
  }
  game.now += dt;
  game.run.time += dt;

  updatePlayer(game.player, game.world, dt, { move: ctl.move ?? 0, jump: Boolean(ctl.jump) });
  if (ctl.move) earnHint(game, 'moved');

  const depth = depthOf(game);
  const swallowedByDark = updateLight(game.light, dt, depth);
  updateGrowth(game.growth, game.now);

  const broken = updateMining(game.mine, game.player, game.world, dt, ctl.mine ?? null);
  if (broken) collect(game, game.mine.tx, game.mine.ty, broken);

  if (ctl.place) placeSelected(game, ctl.place.x, ctl.place.y);
  updateCamera(game, dt);

  if (isLow(game.light)) {
    if (!game.warned) {
      game.warned = true;
      say(game, 'The lantern gutters: mine a Bloom to feed it.', 3.6);
    }
  } else {
    game.warned = false;
  }

  if (swallowedByDark) {
    game.run.mode = MODE_LOSE;
    game.run.message = '';
    game.sound?.('lose');
  }
}

/** Stage helper: plant one Bloom with a remembered origin (the screenshot scenes use this). */
export function plantBloom(game, x, y, ox, oy) {
  game.world.setBloom(x, y, ox, oy);
  game.growth.blooms.set(game.world.index(x, y), {
    x,
    y,
    next: game.now + GROWTH.spreadEvery * (0.6 + game.rng() * 0.8),
  });
}

/** The run clock as m:ss. */
export function formatTime(seconds) {
  const whole = Math.max(0, Math.floor(seconds));
  const rest = String(whole % 60).padStart(2, '0');
  return `${Math.floor(whole / 60)}:${rest}`;
}
