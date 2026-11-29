// The world: a seeded 96 x 64 tile grid of Soil, Stone, Deepstone and the living blocks, with
// winding caves, Root veins, embedded Spores, Crystal pockets and six guarded Heart-Gems in the
// deep. This file owns the grid and its generation; it never draws, moves or grows anything.

import {
  AIR, BLOOM, CRYSTAL, DEEPSTONE, GEM, GEMS, GROWTH, ROOT, SOIL, SPORE, STONE, WORLD,
} from './config.js';
import { chance, pick, randInt } from './random.js';

/** Create and generate a world from a seeded random function. */
export function createWorld(random) {
  const { width, height, surface } = WORLD;
  const world = {
    width,
    height,
    surface,
    grid: new Uint8Array(width * height),
    /** Where each Heart-Gem sits; the game marks them found as they are mined. */
    gems: [],
    /** A Bloom's planting Spore, so a cluster keeps one colour and stops past `spreadRadius`. */
    origins: new Map(),
    index(x, y) {
      return y * width + x;
    },
    inBounds(x, y) {
      return x >= 0 && y >= 0 && x < width && y < height;
    },
    get(x, y) {
      if (x < 0 || x >= width || y < 0) return AIR;
      if (y >= height) return DEEPSTONE;
      return world.grid[y * width + x];
    },
    set(x, y, kind) {
      if (!world.inBounds(x, y)) return;
      world.grid[y * width + x] = kind;
      if (kind !== BLOOM) world.origins.delete(world.index(x, y));
      else if (!world.origins.has(world.index(x, y))) world.origins.set(world.index(x, y), [x, y]);
    },
    /** Plant a Bloom that remembers the Spore it grew from. */
    setBloom(x, y, ox, oy) {
      if (!world.inBounds(x, y)) return;
      world.grid[y * width + x] = BLOOM;
      world.origins.set(world.index(x, y), [ox, oy]);
    },
    /** The colour of a Bloom cluster: 0 cyan, 1 magenta, chosen by its origin tile. */
    bloomColor(x, y) {
      const origin = world.origins.get(world.index(x, y));
      if (!origin) return ((x * 7 + y * 13) & 1);
      return ((origin[0] * 73 + origin[1] * 191) >>> 3) & 1;
    },
  };
  generate(world, random);
  return world;
}

/** A quick organic value noise, used to vary the layers. */
function noise(x, y) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Carve an ellipse of Air, with a little ragged edge so caves do not read as rectangles. */
function carve(world, cx, cy, rx, ry) {
  for (let y = cy - ry; y <= cy + ry; y += 1) {
    for (let x = cx - rx; x <= cx + rx; x += 1) {
      const dx = (x - cx) / Math.max(1, rx);
      const dy = (y - cy) / Math.max(1, ry);
      if (dx * dx + dy * dy <= 1 - noise(x, y) * 0.22) world.set(x, y, AIR);
    }
  }
}

function generate(world, random) {
  const { width, height, surface } = WORLD;

  // Strata: open dark air above, Soil, then Stone, then Deepstone at the bottom.
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let kind = DEEPSTONE;
      const wobble = Math.round(noise(x, 3) * 2.4);
      if (y < surface) kind = AIR;
      else if (y < surface + 12 + wobble) kind = SOIL;
      else if (y < 40 + wobble) kind = STONE;
      world.set(x, y, kind);
    }
  }

  // A handful of winding caves, so there is somewhere to walk before the digging starts.
  for (let i = 0; i < 7; i += 1) {
    let x = randInt(random, 8, width - 9);
    let y = surface + randInt(random, 0, 6);
    const steps = randInt(random, 26, 46);
    for (let s = 0; s < steps; s += 1) {
      carve(world, x, y, randInt(random, 1, 2), randInt(random, 1, 2));
      x += randInt(random, -2, 2);
      y += chance(random, 0.62) ? randInt(random, 0, 2) : 0;
      x = Math.max(4, Math.min(width - 5, x));
      y = Math.max(surface + 1, Math.min(height - 6, y));
    }
  }

  // Root veins in the soil: a softer seam the player can dig through for building Soil.
  for (let i = 0; i < 34; i += 1) {
    let x = randInt(random, 2, width - 3);
    let y = surface + randInt(random, 1, 11);
    const run = randInt(random, 2, 6);
    for (let s = 0; s < run; s += 1) {
      if (world.get(x, y) === SOIL) world.set(x, y, ROOT);
      x += chance(random, 0.5) ? 1 : -1;
      y += chance(random, 0.4) ? 1 : 0;
    }
  }

  // Crystal pockets: small blue glows in the deep that top up a little lantern light when mined.
  for (let i = 0; i < 9; i += 1) {
    const cx = randInt(random, 6, width - 7);
    const cy = randInt(random, 34, height - 7);
    for (let n = 0; n < randInt(random, 2, 4); n += 1) {
      const [ox, oy] = pick(random, [[-2, 0], [-1, 1], [0, -1], [1, 0], [2, 1]]);
      const x = cx + ox;
      const y = cy + oy;
      if (world.get(x, y) !== AIR) world.set(x, y, CRYSTAL);
    }
  }

  // Sleeping Spores, buried in the stone: left alone they wake and bloom where they lie.
  for (let i = 0; i < GROWTH.wildSpores; i += 1) {
    const x = randInt(random, 4, width - 5);
    const y = randInt(random, 26, height - 6);
    if (world.get(x, y) !== AIR && world.get(x, y) !== GEM) world.set(x, y, SPORE);
  }

  // Heart-Gems: six, from the first stone shelf down to the bottom, each walled in by Stone (or by
  // Deepstone when it sits below the waterline of row 46). Spreading the depths means the first gem
  // rewards an early dig and the last still asks for the bottom of the world.
  let guard = 0;
  const gemBand = Math.floor((height - 6 - 38) / GEMS);
  while (world.gems.length < GEMS && guard < 4000) {
    guard += 1;
    const x = randInt(random, 8, width - 9);
    const band = Math.min(GEMS - 1, world.gems.length);
    const y = randInt(random, 38 + band * gemBand, 38 + (band + 1) * gemBand - 1);
    if (world.gems.some(([gx, gy]) => Math.abs(gx - x) < 12 && Math.abs(gy - y) < 7)) continue;
    for (let dy = -2; dy <= 2; dy += 1) {
      for (let dx = -2; dx <= 2; dx += 1) {
        if (Math.abs(dx) + Math.abs(dy) <= 2) world.set(x + dx, y + dy, y > 46 ? DEEPSTONE : STONE);
      }
    }
    world.set(x, y, GEM);
    world.gems.push([x, y]);
  }

  // The way in: a pocket at the surface with a short drop into the first cave, plus a scrap of
  // loose Soil beside it so the first placement hint has something to work with.
  const spawnX = 16;
  for (let x = spawnX + 4; x <= spawnX + 6; x += 1) world.set(x, surface + 1, AIR);
  carve(world, spawnX + 1, surface - 2, 3, 2);
  carve(world, spawnX + 1, surface + 2, 2, 2);
  carve(world, spawnX - 1, surface + 5, 2, 3);
  for (let x = spawnX - 1; x <= spawnX + 3; x += 1) world.set(x, surface + 9, SOIL);

  // An old Bloom cluster clinging to the entrance: the first thing the lantern shows you.
  const old = [spawnX - 3, spawnX + 5];
  old.forEach((ox, i) => {
    for (let d = 0; d < 3; d += 1) {
      const x = ox + (i === 0 ? -d : d);
      const y = surface + 1 + (d % 2);
      if (world.get(x, y) !== AIR) world.setBloom(x, y, ox, surface + 1);
    }
    if (world.get(ox, surface + 3) !== AIR) world.setBloom(ox, surface + 3, ox, surface + 1);
  });
}

/** The tile the player starts on: standing on the surface, beside the entrance pocket. */
export function spawnPoint(world) {
  return { x: 16.2, y: world.surface - 2.2 };
}
