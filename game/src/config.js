// Every tuning number of Bloomdeep lives here: the world's size, the block kinds, how fast the
// lantern drains, how fast Spores grow into Blooms and which blocks a Bloom may eat. Tiles are the
// unit of length, seconds the unit of time. Nothing else in the game hard-codes a tuning value.

/** Fixed simulation step, in seconds. */
export const STEP = 1 / 60;
/** Drawing surface in pixels; the canvas is scaled to fit the window. */
export const VIEW = { width: 1280, height: 720 };
/** One tile on screen, in pixels. */
export const TILE = 34;
/** The world in tiles: 96 x 64, the surface at row 12. */
export const WORLD = { width: 96, height: 64, surface: 12 };
/** How many Heart-Gems the deep hides: collect them all to win. */
export const GEMS = 6;

// Block kinds. Air is 0 so a cleared tile is a zero byte.
export const AIR = 0;
export const SOIL = 1;
export const STONE = 2;
export const DEEPSTONE = 3;
export const SPORE = 4;
export const BLOOM = 5;
export const GEM = 6;
export const ROOT = 7;
export const CRYSTAL = 8;

/**
 * Each block kind: name, two flat colours (face and edge), whether it is solid, how many seconds
 * it takes to mine, and how many tiles of light it gives off. `glow` 0 means it is dark.
 */
export const BLOCKS = [
  { name: 'Air', face: null, edge: null, solid: false, hardness: 0, glow: 0 },
  { name: 'Soil', face: '#6b4526', edge: '#8a5c33', solid: true, hardness: 0.3, glow: 0 },
  { name: 'Stone', face: '#4c515c', edge: '#666c79', solid: true, hardness: 0.7, glow: 0 },
  { name: 'Deepstone', face: '#333746', edge: '#474c60', solid: true, hardness: 1.05, glow: 0 },
  { name: 'Spore', face: '#3f6b55', edge: '#9ff0b8', solid: true, hardness: 0.25, glow: 0.9 },
  { name: 'Bloom', face: '#2bd9ce', edge: '#d6fffa', solid: true, hardness: 0.35, glow: 2.6 },
  { name: 'Heart-Gem', face: '#ffcf5c', edge: '#fff4c8', solid: true, hardness: 0.9, glow: 2.0 },
  { name: 'Root', face: '#6d4f2d', edge: '#a37d49', solid: true, hardness: 0.3, glow: 0 },
  { name: 'Crystal', face: '#7288ee', edge: '#ccd6ff', solid: true, hardness: 1.3, glow: 1.6 },
];

/** The two Bloom hues, picked per cluster by its planting Spore: living cyan and deep magenta. */
export const BLOOM_COLORS = [
  { core: '#a8fff6', body: '#2fe6d6', halo: '#25c8ff' },
  { core: '#ffd9f6', body: '#ff5fd0', halo: '#ff3fa4' },
];

/** The player's body and movement, in tiles and tiles per second. */
export const PLAYER = {
  width: 0.72,
  height: 1.6,
  speed: 5.4,
  jump: 11.2,
  gravity: 34,
  reach: 4.6,
  /** Grace after leaving a ledge in which a jump still counts, so hops feel forgiving. */
  coyote: 0.11,
};

/** Hotbar: the blocks the player may place, in slot order (keys 1 to 3). */
export const HOTBAR = [SOIL, STONE, SPORE];

/** The lantern: starts full, drains at these rates per second at the surface and in the deep. */
export const LIGHT = {
  start: 1,
  drainSurface: 0.003,
  drainDeep: 0.0095,
  depthStart: 6,
  depthFull: 48,
  bloomRefill: 0.24,
  crystalRefill: 0.1,
  radiusMin: 3.6,
  radiusMax: 9.4,
  /** Below this share of the bar the HUD and the edges of the screen warn of the dark. */
  warnAt: 0.25,
};

/**
 * Spore and Bloom growth. A planted Spore germinates after a few seconds; a Bloom then spreads
 * onto a neighbouring block of any kind a living cluster can eat, until the cluster is
 * `spreadRadius` tiles from the Spore it was planted from. Radius 3 is the hard safety cap: a
 * cluster can never grow past 3 tiles, so a tunnel is never sealed for longer than it takes to
 * mine one Bloom.
 */
export const GROWTH = {
  germinateMin: 3.5,
  germinateMax: 7.5,
  spreadEvery: 2.6,
  spreadChance: 0.5,
  spreadRadius: 3,
  /** The blocks a Bloom can consume: everything living-cored, never rock-hard Crystal or a Gem. */
  spreadKinds: [SOIL, ROOT, STONE, DEEPSTONE],
  /** How many sleeping Spores the world hides in the deep. */
  wildSpores: 14,
  /** Chance that breaking Soil or a Bloom yields a Spore to plant again. */
  sporeFromSoil: 0.16,
  sporeFromBloom: 0.4,
};

/** How far the camera eases behind the player. */
export const MINE = { cameraEase: 8 };

export const BEST_KEY = 'bloomdeep-best-time';
