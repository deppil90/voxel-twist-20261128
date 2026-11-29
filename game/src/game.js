// The run itself: one world, one delver, one lantern. It owns the states (title, play, win,
// lose), the clock, the HUD numbers, the mining and placing actions, the camera and the tiny
// particle bursts. Rendering lives in render.js; rules for growing blocks in growth.js.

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

const INVENTORY_KEY = { [SOIL]: 'soil', [STONE]: 'stone', [SPORE]: 'spore' };
const BLOCK_LABEL = { [SOIL]: 'Soil', [STONE]: 'Stone', [SPORE]: 'Spore' };

/** The best winning time saved on this machine, in seconds; 0 when there is none yet. */
function loadBest() {
  try {
    const saved = Number.parseFloat(window.localStorage.getItem(BEST_KEY) ?? '');
    return Number.isFinite(saved) && saved > 0 ? saved : 0;
  } catch {
    return 0;
  }
}

function saveBest(seconds) {
  try {
    window.localStorage.setItem(BEST_KEY, String(Math.round(seconds)));
  } catch {
    // A browser that blocks storage simply keeps no record.
  }
}

/** Build a game around a seed. The title screen is the first state. */
export function createGame(seed) {
  const game = { best: loadBest(), sound: null };
  resetGame(game, seed);
  return game;
}

/** Rebuild world, delver and lantern from a seed: title, restart and the shot scenes all use it. */
export function resetGame(game, seed) {
  game.seed = seed >>> 0;
  game.rng = createRandom(game.seed);
  game.world = createWorld(game.rng);
  const spawn = spawnPoint(game.world);
  game.player = createPlayer(spawn.x, spawn.y);
  game.growth = createGrowth(game.world, game.rng);
  for (let y = 0; y < game.world.height; y += 1) {
    for (let x = 0; x < game.world.width; x += 1) {
      if (game.world.get(x, y) === SPORE) addWildSpore(game.growth, x, y);
    }
  }
  game.light = createLight();
  game.run = { mode: MODE_TITLE, time: 0, gems: 0, message: '', messageUntil: 0 };
  // First-run field notes: the actions done once are remembered for the rest of this run.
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

/** Start a fresh descent from the title, win or lose screens. */
export function beginRun(game, seed = game.seed + 1) {
  resetGame(game, seed);
  game.run.mode = MODE_PLAY;
  announce(game, 'Six Heart-Gems wait below. Mind the lantern.', 5);
}

/** The one field note still waiting to be earned, or null when every note is done or hidden. */
export function currentHint(game) {
  if (!game.hints.show) return null;
  return HINTS.find((hint) => !game.hints.done[hint.done]) ?? null;
}

/** Retire the note for an action the delver just did; a soft chime marks the hand-off to the next. */
function noteHint(game, action) {
  if (game.hints.done[action]) return;
  game.hints.done[action] = true;
  if (currentHint(game)) game.sound?.('hint');
}

/** Tiles below the surface, the depth the HUD shows and the lantern's drain follows. */
export function depthOf(game) {
  return Math.max(0, Math.floor(game.player.body.y + 0.9) - game.world.surface);
}

function announce(game, text, seconds = 2.4) {
  game.run.message = text;
  game.run.messageUntil = game.clock + seconds;
}

/** A short-lived particle burst at a tile: mining debris, harvest sparks, bloom light. */
export function spawnBurst(game, tx, ty, kind, count = 7) {
  const block = BLOCKS[kind] ?? BLOCKS[SOIL];
  const colors = [block.face, block.edge, '#ffffff'];
  for (let i = 0; i < count; i += 1) {
    game.fx.push({
      x: tx + 0.2 + game.rng() * 0.6,
      y: ty + 0.2 + game.rng() * 0.6,
      vx: (game.rng() - 0.5) * 3.4,
      vy: -1.2 - game.rng() * 2.6,
      life: 0.35 + game.rng() * 0.45,
      maxLife: 0.8,
      size: 2 + game.rng() * 2.6,
      color: colors[i % colors.length],
    });
  }
}

function updateFx(game, dt) {
  for (const p of game.fx) {
    p.life -= dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 9 * dt;
    p.vx *= 0.98;
  }
  game.fx = game.fx.filter((p) => p.life > 0);
  if (game.fx.length > 240) game.fx = game.fx.slice(game.fx.length - 240);
}

/** The camera eases toward the delver and never shows outside the world. */
export function updateCamera(game, dt, snap = false) {
  const c = playerCenter(game.player);
  const targetX = c.x * TILE - VIEW.width / 2;
  const targetY = c.y * TILE - VIEW.height / 2 + 34;
  const maxX = Math.max(0, game.world.width * TILE - VIEW.width);
  const maxY = Math.max(0, game.world.height * TILE - VIEW.height);
  const aimX = Math.max(0, Math.min(maxX, targetX));
  const aimY = Math.max(0, Math.min(maxY, targetY));
  if (snap) {
    game.camera = { x: aimX, y: aimY };
    return;
  }
  const ease = 1 - Math.exp(-9 * dt);
  game.camera.x += (aimX - game.camera.x) * ease;
  game.camera.y += (aimY - game.camera.y) * ease;
}

/** The world tile under a view-pixel point, for the crosshair and the mining target. */
export function tileUnderMouse(game, mouse) {
  const wx = (mouse.x + game.camera.x) / TILE;
  const wy = (mouse.y + game.camera.y) / TILE;
  return { x: Math.floor(wx), y: Math.floor(wy) };
}

/** Mark the hovered tile and what the action on it would do. */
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

/** Harvest a tile: drops, light refill, gems, particles. Called when a mining bar fills. */
function breakTile(game, x, y, kind) {
  const world = game.world;
  const inv = game.player.inv;
  noteHint(game, 'mined');
  world.set(x, y, AIR);
  forgetTile(game.growth, x, y);
  game.mine.tx = -1;
  game.mine.ty = -1;
  spawnBurst(game, x, y, kind, kind === GEM || kind === BLOOM ? 12 : 7);

  if (kind === SOIL || kind === ROOT) {
    inv.soil += 1;
    game.sound?.('break');
    if (chance(game.rng, GROWTH.sporeFromSoil)) {
      inv.spore += 1;
      announce(game, 'A Spore was hiding in the soil.');
    }
  } else if (kind === STONE || kind === DEEPSTONE) {
    inv.stone += 1;
    game.sound?.('break');
  } else if (kind === SPORE) {
    inv.spore += 1;
    announce(game, 'Spore gathered. Plant it (3) to grow light.');
    game.sound?.('spore');
  } else if (kind === BLOOM) {
    refillLight(game.light, LIGHT.bloomRefill);
    if (chance(game.rng, GROWTH.sporeFromBloom)) inv.spore += 1;
    noteHint(game, 'harvested');
    announce(game, 'Bloom harvested: light restored.');
    game.sound?.('harvest');
  } else if (kind === CRYSTAL) {
    refillLight(game.light, LIGHT.crystalRefill);
    inv.stone += 1;
    game.sound?.('harvest');
  } else if (kind === GEM) {
    game.run.gems += 1;
    noteHint(game, 'gem');
    game.sound?.('gem');
    if (game.run.gems >= GEMS) {
      game.run.mode = MODE_WIN;
      game.run.message = '';
      game.sound?.('win');
      if (!game.best || game.run.time < game.best) {
        game.best = game.run.time;
        saveBest(game.best);
      }
    } else {
      announce(game, `Heart-Gem ${game.run.gems} of ${GEMS}.`);
    }
  }
}

/** Place the selected block on an empty tile in reach, if the satchel has one. */
export function placeSelected(game, tx, ty) {
  const kind = HOTBAR[game.selected];
  const key = INVENTORY_KEY[kind];
  if (game.player.inv[key] <= 0) {
    announce(game, `No ${BLOCK_LABEL[kind]} left: mine some more.`);
    return false;
  }
  if (!canPlace(game.player, game.world, tx, ty)) return false;
  game.world.set(tx, ty, kind);
  if (kind === SPORE) {
    addSpore(game.growth, tx, ty, GROWTH.germinateMin + game.rng() * 1.5);
    noteHint(game, 'planted');
  }
  game.player.inv[key] -= 1;
  spawnBurst(game, tx, ty, kind, 5);
  game.sound?.(kind === SPORE ? 'spore' : 'place');
  return true;
}

/**
 * Advance one fixed step. `ctl` holds the frame's intent: move (-1..1), jump (fresh press),
 * mine (tile or null) and place (tile or null). Only the play state steps its rules.
 */
export function stepGame(game, dt, ctl) {
  game.clock += dt;
  updateFx(game, dt);
  if (game.run.mode !== MODE_PLAY) {
    updateCamera(game, dt);
    return;
  }
  game.now += dt;
  game.run.time += dt;

  updatePlayer(game.player, game.world, dt, { move: ctl.move ?? 0, jump: Boolean(ctl.jump) });
  if (ctl.move) noteHint(game, 'moved');
  const depth = depthOf(game);
  const dark = updateLight(game.light, dt, depth);
  updateGrowth(game.growth, game.now);

  const broke = updateMining(game.mine, game.player, game.world, dt, ctl.mine ?? null);
  if (broke) breakTile(game, game.mine.tx, game.mine.ty, broke);

  if (ctl.place) placeSelected(game, ctl.place.x, ctl.place.y);
  updateCamera(game, dt);

  if (isLow(game.light) && !game.warned) {
    game.warned = true;
    announce(game, 'The lantern gutters: mine a Bloom to feed it.', 3.6);
  } else if (!isLow(game.light)) {
    game.warned = false;
  }

  if (dark && game.run.mode === MODE_PLAY) {
    game.run.mode = MODE_LOSE;
    game.run.message = '';
    game.sound?.('lose');
  }
}

/** Stage helper: plant one Bloom with a remembered origin (used by the screenshot scenes). */
export function plantBloom(game, x, y, ox, oy) {
  game.world.setBloom(x, y, ox, oy);
  game.growth.blooms.set(game.world.index(x, y), {
    x, y, next: game.now + GROWTH.spreadEvery * (0.6 + game.rng() * 0.8),
  });
}

/** Format the run clock as m:ss. */
export function formatTime(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
