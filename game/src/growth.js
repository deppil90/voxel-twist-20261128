// The twist: living blocks. A planted Spore germinates into a Bloom after a few seconds, then the
// Bloom eats its neighbours — Soil, Root, Stone, even Deepstone — and each eaten block becomes a
// Bloom too. Every cluster stays within `spreadRadius` tiles of the Spore it grew from and stops at
// `clusterCap` living tiles, and pruning is just mining a Bloom, so a tunnel the growth seals can
// always be reopened. The numbers are tuned so a planted Spore rewards patience without ever
// swallowing a whole chamber.

import { BLOOM, GROWTH, SPORE } from './config.js';
import { chance, shuffled } from './random.js';

const NEIGHBOURS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const spreadSet = new Set(GROWTH.spreadKinds);

/** Growth bookkeeping for one world: when each Spore germinates and each Bloom next spreads. */
export function createGrowth(world, random) {
  return { world, random, spores: new Map(), blooms: new Map() };
}

/** Register a Spore at a tile, to germinate `delay` seconds from now. */
export function addSpore(growth, x, y, delay) {
  if (growth.world.get(x, y) !== SPORE) return;
  growth.spores.set(growth.world.index(x, y), { x, y, ready: delay });
}

/** Register a field Spore found during world generation; those open on their own timer. */
export function addWildSpore(growth, x, y) {
  const wait = GROWTH.germinateMin + growth.random() * (GROWTH.germinateMax - GROWTH.germinateMin);
  addSpore(growth, x, y, wait);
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
    x, y, next: GROWTH.spreadEvery * (0.6 + growth.random() * 0.8),
  });
}

/** How many living tiles already belong to the cluster planted at `origin`. */
function clusterSize(world, origin) {
  let size = 0;
  for (const [ox, oy] of world.origins.values()) {
    if (ox === origin[0] && oy === origin[1]) size += 1;
  }
  return size;
}

/** Eat one neighbouring block, if any is edible, still inside the cluster's radius and under its cap. */
function spread(growth, x, y) {
  const { world, random } = growth;
  const origin = world.origins.get(world.index(x, y)) ?? [x, y];
  if (clusterSize(world, origin) >= GROWTH.clusterCap) return;
  if (!chance(random, GROWTH.spreadChance)) return;
  for (const [dx, dy] of shuffled(random, NEIGHBOURS)) {
    const nx = x + dx;
    const ny = y + dy;
    if (!spreadSet.has(world.get(nx, ny))) continue;
    if (Math.max(Math.abs(nx - origin[0]), Math.abs(ny - origin[1])) > GROWTH.spreadRadius) continue;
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
