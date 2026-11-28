// The twist: living blocks. A planted Spore germinates into a Bloom after a few seconds, a Bloom
// keeps spreading onto neighbouring Soil, and every cluster stays within a short radius of its
// planting Spore. Pruning is just mining a Bloom, so a tunnel can always be reopened.

import { BLOOM, GROWTH, SOIL, SPORE } from './config.js';
import { chance, shuffled } from './random.js';

/** Growth bookkeeping for one world: when each Spore germinates and each Bloom next spreads. */
export function createGrowth(world, random) {
  return { world, random, spores: new Map(), blooms: new Map() };
}

/** Register a Spore at a tile, to germinate `delay` seconds from now. */
export function addSpore(growth, x, y, delay) {
  if (growth.world.get(x, y) !== SPORE) return;
  growth.spores.set(growth.world.index(x, y), { x, y, ready: delay });
}

/** Register a field Spore found during world generation. */
export function addWildSpore(growth, x, y) {
  addSpore(growth, x, y, GROWTH.germinateMin + growth.random() * (GROWTH.germinateMax - GROWTH.germinateMin));
}

/** Forget a tile that was mined or replaced, so growth never resurrects it. */
export function forgetTile(growth, x, y) {
  const i = growth.world.index(x, y);
  growth.spores.delete(i);
  growth.blooms.delete(i);
}

/** Turn a Spore tile into a Bloom and start its spread clock. */
function germinate(growth, x, y) {
  const world = growth.world;
  if (world.get(x, y) !== SPORE) return;
  world.setBloom(x, y, x, y);
  growth.blooms.set(world.index(x, y), {
    x,
    y,
    next: GROWTH.spreadEvery * (0.6 + growth.random() * 0.8),
  });
}

/** Spread one Bloom to one random Soil neighbour inside its cluster radius. */
function spread(growth, x, y) {
  const { world, random } = growth;
  const origin = world.origins.get(world.index(x, y)) ?? [x, y];
  if (!chance(random, GROWTH.spreadChance)) return;
  for (const [dx, dy] of shuffled(random, [[1, 0], [-1, 0], [0, 1], [0, -1]])) {
    const nx = x + dx;
    const ny = y + dy;
    if (world.get(nx, ny) !== SOIL) continue;
    const far = Math.max(Math.abs(nx - origin[0]), Math.abs(ny - origin[1]));
    if (far > GROWTH.spreadRadius) continue;
    world.setBloom(nx, ny, origin[0], origin[1]);
    growth.blooms.set(world.index(nx, ny), {
      x: nx,
      y: ny,
      next: GROWTH.spreadEvery * (0.7 + random() * 0.7),
    });
    return;
  }
}

/** Advance every living tile by the elapsed play time. Called only while the game is playing. */
export function updateGrowth(growth, now) {
  for (const [index, entry] of growth.spores) {
    if (growth.world.get(entry.x, entry.y) !== SPORE) {
      growth.spores.delete(index);
      continue;
    }
    if (now >= entry.ready) {
      growth.spores.delete(index);
      germinate(growth, entry.x, entry.y);
    }
  }
  for (const [index, entry] of growth.blooms) {
    if (growth.world.get(entry.x, entry.y) !== BLOOM) {
      growth.blooms.delete(index);
      continue;
    }
    if (now >= entry.next) {
      entry.next = now + GROWTH.spreadEvery * (0.7 + growth.random() * 0.7);
      spread(growth, entry.x, entry.y);
    }
  }
}

/** How many living tiles the world holds, for the HUD's growth readout. */
export function livingCount(growth) {
  return growth.blooms.size;
}
