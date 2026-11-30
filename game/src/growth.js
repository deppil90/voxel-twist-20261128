// The twist lives here: a Spore is a seed, and a Bloom is what patience buys. A planted Spore
// wakes after a few seconds and becomes a Bloom; every Bloom then eats a neighbouring block it
// can digest and turns that tile into another Bloom of the same cluster. A cluster always knows
// the Spore it came from, so it never spreads further than `spreadRadius` from it and never grows
// past `clusterCap` tiles. Mining a Bloom is the only pruning there is, and that is enough: any
// tunnel the growth closes can be cut open again in one block.

import { BLOOM, GROWTH, SPORE } from './config.js';
import { chance, shuffled } from './random.js';

const EDGES = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const EDIBLE = new Set(GROWTH.spreadKinds);

/** The timers of one world: when each Spore wakes and when each Bloom next reaches out. */
export function createGrowth(world, random) {
  return { world, random, spores: new Map(), blooms: new Map() };
}

/** Register a Spore tile to wake `delay` seconds from now; anything else at the tile is ignored. */
export function addSpore(growth, x, y, delay) {
  if (growth.world.get(x, y) !== SPORE) return;
  growth.spores.set(growth.world.index(x, y), { x, y, ready: delay });
}

/** A Spore the generator buried in the rock gets its own random wait before it wakes. */
export function addWildSpore(growth, x, y) {
  const spread = GROWTH.germinateMax - GROWTH.germinateMin;
  addSpore(growth, x, y, GROWTH.germinateMin + growth.random() * spread);
}

/** Drop both timers for a tile that was mined, replaced or overwritten. */
export function forgetTile(growth, x, y) {
  const key = growth.world.index(x, y);
  growth.spores.delete(key);
  growth.blooms.delete(key);
}

/** The wait before a Bloom's first reach, and before each reach after that. */
function waitForSpread(growth, low, high) {
  return GROWTH.spreadEvery * (low + growth.random() * (high - low));
}

/** Wake a Spore in place: it becomes the cluster's first Bloom and starts spreading. */
function germinate(growth, x, y) {
  const { world } = growth;
  if (world.get(x, y) !== SPORE) return;
  world.setBloom(x, y, x, y);
  growth.blooms.set(world.index(x, y), { x, y, next: waitForSpread(growth, 0.6, 1.4) });
}

/** How many living tiles a cluster already has, counted by the Spore it grew from. */
function clusterLoad(world, originX, originY) {
  let load = 0;
  for (const [ox, oy] of world.origins.values()) {
    if (ox === originX && oy === originY) load += 1;
  }
  return load;
}

/**
 * Try to eat one neighbour of the Bloom at `x, y`: a random chance each reach, an edible block
 * with room left inside the cluster's radius, and no growth at all past the cluster cap.
 */
function reachOut(growth, x, y) {
  const { world, random } = growth;
  const origin = world.origins.get(world.index(x, y)) ?? [x, y];
  const [originX, originY] = origin;
  if (clusterLoad(world, originX, originY) >= GROWTH.clusterCap) return;
  if (!chance(random, GROWTH.spreadChance)) return;
  for (const [dx, dy] of shuffled(random, EDGES)) {
    const nx = x + dx;
    const ny = y + dy;
    if (!EDIBLE.has(world.get(nx, ny))) continue;
    const outside = Math.max(Math.abs(nx - originX), Math.abs(ny - originY)) > GROWTH.spreadRadius;
    if (outside) continue;
    world.setBloom(nx, ny, originX, originY);
    growth.blooms.set(world.index(nx, ny), { x: nx, y: ny, next: waitForSpread(growth, 0.7, 1.4) });
    return;
  }
}

/** Advance every Spore and Bloom to `now`, the seconds of play since the run began. */
export function updateGrowth(growth, now) {
  for (const [key, spore] of growth.spores) {
    if (growth.world.get(spore.x, spore.y) !== SPORE) {
      growth.spores.delete(key);
      continue;
    }
    if (now >= spore.ready) {
      growth.spores.delete(key);
      germinate(growth, spore.x, spore.y);
    }
  }
  for (const [key, bloom] of growth.blooms) {
    if (growth.world.get(bloom.x, bloom.y) !== BLOOM) {
      growth.blooms.delete(key);
      continue;
    }
    if (now >= bloom.next) {
      bloom.next = now + waitForSpread(growth, 0.7, 1.4);
      reachOut(growth, bloom.x, bloom.y);
    }
  }
}

/** How many living blocks the world holds right now, for the HUD's readout. */
export function livingCount(growth) {
  return growth.blooms.size;
}
