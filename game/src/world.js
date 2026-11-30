// The world is one seeded slab of blocks: 96 tiles across, 64 down, the open sky ending at row
// 12. Below the sky comes Soil, then Stone, then the Deepstone floor, and the generator folds
// caves, Root seams, Crystal knots, buried Spores and six guarded Heart-Gems into those layers.
// Nothing here draws, moves or grows: this file only builds the grid and says where the delver
// begins.

import {
  AIR, BLOOM, CRYSTAL, DEEPSTONE, GEM, GEMS, GROWTH, ROOT, SOIL, SPORE, STONE, WORLD,
} from './config.js';
import { chance, pick, randInt } from './random.js';

/** Where the delver stands when a world is fresh: beside the entrance pocket, on the surface. */
export function spawnPoint(world) {
  return { x: 16.2, y: world.surface - 2.2 };
}

/** A cheap deterministic hash in [0, 1), used to roughen edges and vary the layers. */
function grain(x, y) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Build the grid and its accessors, empty. Generation fills it afterwards. */
function blankWorld() {
  const { width, height, surface } = WORLD;
  const cells = new Uint8Array(width * height);
  const originOf = new Map();

  const world = {
    width,
    height,
    surface,
    grid: cells,
    /** The tiles each Heart-Gem occupies, so the game can tell how many are still buried. */
    gems: [],
    /** Every Bloom's planting Spore: one colour per cluster, one radius to measure from. */
    origins: originOf,
    index(x, y) {
      return y * width + x;
    },
    inBounds(x, y) {
      return x >= 0 && y >= 0 && x < width && y < height;
    },
    // Above and beside the grid reads as sky; below it reads as the unbreakable floor, so a
    // body never falls out of the world.
    get(x, y) {
      if (x < 0 || x >= width || y < 0) return AIR;
      if (y >= height) return DEEPSTONE;
      return cells[y * width + x];
    },
    set(x, y, kind) {
      if (!world.inBounds(x, y)) return;
      const key = y * width + x;
      cells[key] = kind;
      if (kind === BLOOM) {
        if (!originOf.has(key)) originOf.set(key, [x, y]);
      } else {
        originOf.delete(key);
      }
    },
    /** Write a Bloom that knows the Spore it descended from, for colour and spread limits. */
    setBloom(x, y, ox, oy) {
      if (!world.inBounds(x, y)) return;
      cells[y * width + x] = BLOOM;
      originOf.set(y * width + x, [ox, oy]);
    },
    /** 0 for the living cyan cluster, 1 for the deep magenta one. */
    bloomColor(x, y) {
      const origin = originOf.get(y * width + x);
      if (origin === undefined) return ((x * 7 + y * 13) & 1);
      return ((origin[0] * 73 + origin[1] * 191) >>> 3) & 1;
    },
  };
  return world;
}

/** Remove an elliptical pocket of blocks, its rim slightly ragged so caves look dug, not drawn. */
function hollowOut(world, cx, cy, rx, ry) {
  const spanX = Math.max(1, rx);
  const spanY = Math.max(1, ry);
  for (let y = cy - ry; y <= cy + ry; y += 1) {
    for (let x = cx - rx; x <= cx + rx; x += 1) {
      const nx = (x - cx) / spanX;
      const ny = (y - cy) / spanY;
      if (nx * nx + ny * ny <= 1 - grain(x, y) * 0.22) world.set(x, y, AIR);
    }
  }
}

/** Soil near the top, Stone in the middle, Deepstone at the bottom, with a wobbly seam. */
function layStrata(world) {
  const { width, height, surface } = WORLD;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const wobble = Math.round(grain(x, 3) * 2.4);
      const soilFloor = surface + 12 + wobble;
      const stoneFloor = 40 + wobble;
      let kind = DEEPSTONE;
      if (y < surface) kind = AIR;
      else if (y < soilFloor) kind = SOIL;
      else if (y < stoneFloor) kind = STONE;
      world.set(x, y, kind);
    }
  }
}

/** Seven wandering tunnels through the topsoil and stone, dug one pocket at a time. */
function digCaves(world, random) {
  const { width, height, surface } = WORLD;
  for (let tunnel = 0; tunnel < 7; tunnel += 1) {
    let x = randInt(random, 8, width - 9);
    let y = surface + randInt(random, 0, 6);
    const pockets = randInt(random, 26, 46);
    for (let step = 0; step < pockets; step += 1) {
      const spanX = randInt(random, 1, 2);
      const spanY = randInt(random, 1, 2);
      hollowOut(world, x, y, spanX, spanY);
      x += randInt(random, -2, 2);
      if (chance(random, 0.62)) y += randInt(random, 0, 2);
      x = Math.max(4, Math.min(width - 5, x));
      y = Math.max(surface + 1, Math.min(height - 6, y));
    }
  }
}

/** Root seams through the upper soil: soft, easy to mine, and a source of building Soil. */
function traceRoots(world, random) {
  const { width, surface } = WORLD;
  for (let seam = 0; seam < 34; seam += 1) {
    let x = randInt(random, 2, width - 3);
    let y = surface + randInt(random, 1, 11);
    const length = randInt(random, 2, 6);
    for (let step = 0; step < length; step += 1) {
      if (world.get(x, y) === SOIL) world.set(x, y, ROOT);
      x += chance(random, 0.5) ? 1 : -1;
      if (chance(random, 0.4)) y += 1;
    }
  }
}

/** Small Crystal knots in the deep: each one mined tops the lantern up a little. */
function seedCrystals(world, random) {
  const { width, height } = WORLD;
  const clusterOffsets = [[-2, 0], [-1, 1], [0, -1], [1, 0], [2, 1]];
  for (let knot = 0; knot < 9; knot += 1) {
    const cx = randInt(random, 6, width - 7);
    const cy = randInt(random, 34, height - 7);
    // The bound is drawn again at every check, as it always has been: the shape of a knot and
    // the seed stream both depend on it.
    let shard = 0;
    while (shard < randInt(random, 2, 4)) {
      shard += 1;
      const [dx, dy] = pick(random, clusterOffsets);
      const x = cx + dx;
      const y = cy + dy;
      if (world.get(x, y) !== AIR) world.set(x, y, CRYSTAL);
    }
  }
}

/** Sleeping Spores, buried where they lie: left alone, they wake and bloom on their own timer. */
function burySpores(world, random) {
  const { width, height } = WORLD;
  for (let spore = 0; spore < GROWTH.wildSpores; spore += 1) {
    const x = randInt(random, 4, width - 5);
    const y = randInt(random, 26, height - 6);
    const here = world.get(x, y);
    if (here !== AIR && here !== GEM) world.set(x, y, SPORE);
  }
}

/**
 * Six Heart-Gems, one per band down the stone, each sealed inside a diamond of rock. Spreading
 * them from the first shelf to the floor means an early dig already pays and the sixth still
 * asks for the bottom of the world.
 */
function hideGems(world, random) {
  const { width, height } = WORLD;
  const bandHeight = Math.floor((height - 6 - 38) / GEMS);
  let attempts = 0;
  while (world.gems.length < GEMS && attempts < 4000) {
    attempts += 1;
    const x = randInt(random, 8, width - 9);
    const band = Math.min(GEMS - 1, world.gems.length);
    const bandTop = 38 + band * bandHeight;
    const y = randInt(random, bandTop, bandTop + bandHeight - 1);
    const crowded = world.gems.some(([gx, gy]) => Math.abs(gx - x) < 12 && Math.abs(gy - y) < 7);
    if (crowded) continue;
    const shell = y > 46 ? DEEPSTONE : STONE;
    for (let dy = -2; dy <= 2; dy += 1) {
      for (let dx = -2; dx <= 2; dx += 1) {
        if (Math.abs(dx) + Math.abs(dy) <= 2) world.set(x + dx, y + dy, shell);
      }
    }
    world.set(x, y, GEM);
    world.gems.push([x, y]);
  }
}

/** The way in: a surface pocket, a short drop, and loose Soil to try the first placement on. */
function openEntrance(world) {
  const { surface } = WORLD;
  const mouth = 16;
  for (let x = mouth + 4; x <= mouth + 6; x += 1) world.set(x, surface + 1, AIR);
  hollowOut(world, mouth + 1, surface - 2, 3, 2);
  hollowOut(world, mouth + 1, surface + 2, 2, 2);
  hollowOut(world, mouth - 1, surface + 5, 2, 3);
  for (let x = mouth - 1; x <= mouth + 3; x += 1) world.set(x, surface + 9, SOIL);
}

/** An old Bloom cluster on the entrance wall, so the lantern has something to show at once. */
function clingOldBlooms(world) {
  const { surface } = WORLD;
  const mouths = [13, 21];
  mouths.forEach((originX, side) => {
    for (let step = 0; step < 3; step += 1) {
      const x = side === 0 ? originX - step : originX + step;
      const y = surface + 1 + (step % 2);
      if (world.get(x, y) !== AIR) world.setBloom(x, y, originX, surface + 1);
    }
    if (world.get(originX, surface + 3) !== AIR) {
      world.setBloom(originX, surface + 3, originX, surface + 1);
    }
  });
}

/** Build a world from a seeded random function: the same seed always yields the same grid. */
export function createWorld(random) {
  const world = blankWorld();
  layStrata(world);
  digCaves(world, random);
  traceRoots(world, random);
  seedCrystals(world, random);
  burySpores(world, random);
  hideGems(world, random);
  openEntrance(world);
  clingOldBlooms(world);
  return world;
}
