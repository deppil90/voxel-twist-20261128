// The screenshot scenes behind ?shot=start|cover|play|end&seed=N. Each one rebuilds the real
// world and then carves and plants it into a scene that shows the game at its best: the title,
// the twist (a Bloom cavern in the lantern's circle), a dig toward a Heart-Gem, and the win.
// The seed only nudges the fixed scene layout, so every screenshot is a real render of this code.

import {
  AIR, CRYSTAL, DEEPSTONE, GEM, PLAYER, SOIL, SPORE, STONE, TILE, VIEW,
} from './config.js';
import { createRandom, pick } from './random.js';
import { MODE_PLAY, MODE_TITLE, MODE_WIN, plantBloom, resetGame, updateCamera } from './game.js';

const BOARD = 20261128;

/** Stage one named scene on `game`; called once at boot in shot mode. */
export function stageShot(name, game) {
  resetGame(game, BOARD + (game.seed % 97));
  game.clock = 2.4;
  game.run.message = '';
  if (name === 'start') return stageTitle(game);
  if (name === 'play') return stagePlay(game);
  if (name === 'end') return stageWin(game);
  return stageCover(game);
}

/** Carve an elliptical cave with a ragged edge and a solid floor; returns the floor row. */
function carveCave(game, cx, cy, rx, ry, random) {
  const world = game.world;
  for (let y = cy - ry - 1; y <= cy + ry + 1; y += 1) {
    for (let x = cx - rx - 1; x <= cx + rx + 1; x += 1) {
      const dx = (x - cx) / rx;
      const dy = (y - cy) / ry;
      if (dx * dx + dy * dy <= 1 - random() * 0.14) world.set(x, y, AIR);
    }
  }
  const floor = cy + ry;
  for (let x = cx - rx; x <= cx + rx; x += 1) {
    if (world.get(x, floor) === AIR) world.set(x, floor, SOIL);
  }
  return floor;
}

/** Grow Blooms along every cave wall, in two cluster colours, the way the game grows them. */
function bloomWalls(game, cx, cy, rx, ry, density, random, originA, originB) {
  const world = game.world;
  for (let y = cy - ry - 2; y <= cy + ry + 2; y += 1) {
    for (let x = cx - rx - 2; x <= cx + rx + 2; x += 1) {
      if (!world.inBounds(x, y)) continue;
      if (world.get(x, y) === AIR) continue;
      const open = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => world.get(x + dx, y + dy) === AIR);
      if (!open || random() > density) continue;
      const origin = random() < 0.62 ? originA : originB;
      plantBloom(game, x, y, origin[0], origin[1]);
    }
  }
}

/** Put the delver on a floor row at tile x. */
function stand(game, x, floor) {
  game.player.body.x = x;
  game.player.body.y = floor - PLAYER.height;
  game.player.body.vx = 0;
  game.player.body.vy = 0;
  game.player.onGround = true;
  game.player.facing = 1;
}

function snap(game) {
  updateCamera(game, 0, true);
}

/** Frame a scene on a cavern rather than on the delver, clamped to the world. */
function frameAt(game, cx, cy) {
  const maxX = Math.max(0, game.world.width * TILE - VIEW.width);
  const maxY = Math.max(0, game.world.height * TILE - VIEW.height);
  game.camera = {
    x: Math.max(0, Math.min(maxX, cx * TILE - VIEW.width / 2)),
    y: Math.max(0, Math.min(maxY, cy * TILE - VIEW.height / 2)),
  };
}

/** Title screen over a cave lit by two Bloom clusters. */
function stageTitle(game) {
  const random = createRandom(7101 + game.seed);
  const cx = 48;
  const cy = 30;
  const rx = 18;
  const ry = 9;
  const floor = carveCave(game, cx, cy, rx, ry, random);
  bloomWalls(game, cx, cy, rx, ry, 0.55, random, [cx - 13, floor - 1], [cx + 12, cy - 6]);
  for (let i = 0; i < 5; i += 1) {
    const x = cx - 12 + i * 6;
    game.world.set(x, floor - 1, CRYSTAL);
  }
  game.world.set(cx + 12, floor - 1, GEM);
  stand(game, cx, floor);
  game.light.value = 1;
  game.run.mode = MODE_TITLE;
  frameAt(game, cx, cy + 2);
}

/**
 * The cover: a deep Bloom cavern in the lantern's warm circle, with a second chamber dropping away
 * below and a walled-in Heart-Gem on each side. The composition is layered — foreground ledge and
 * delver, mid cavern of two Bloom colours, and a lit shaft down — so the still reads as a place with
 * somewhere to go, not a flat cross-section.
 */
function stageCover(game) {
  const random = createRandom(4242 + game.seed);
  const cx = 52;
  const cy = 44;
  const rx = 16;
  const ry = 7;
  const world = game.world;
  const floor = carveCave(game, cx, cy, rx, ry, random);

  // A lower chamber hangs off the left of the floor: depth in one frame.
  const lowX = cx - 11;
  const lowY = cy + 10;
  const lowFloor = carveCave(game, lowX, lowY, 5, 3, random);
  for (let x = cx - 13; x <= cx - 9; x += 1) {
    for (let y = floor - 1; y <= floor + 1; y += 1) world.set(x, y, AIR);
  }

  bloomWalls(game, cx, cy, rx, ry, 0.44, random, [cx - 14, floor - 1], [cx + 14, cy - 5]);
  bloomWalls(game, lowX, lowY, 5, 3, 0.5, random, [lowX - 4, lowFloor - 1], [lowX + 4, lowY - 2]);

  // Crystal seams catch the lantern along the floor and the near wall.
  for (const [dx, dy] of [[-9, -1], [-6, -2], [-3, -1], [9, -1], [12, -2], [lowX - cx + 2, lowFloor - cy - 1]]) {
    const x = cx + dx;
    const y = cy + dy;
    if (world.get(x, y) !== AIR) world.set(x, y, CRYSTAL);
  }

  // Two Heart-Gems still walled in — one across the cavern, one down in the lower chamber.
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) world.set(cx + 13 + dx, floor - 3 + dy, STONE);
  }
  world.set(cx + 13, floor - 3, GEM);
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) world.set(lowX + 3 + dx, lowFloor - 2 + dy, DEEPSTONE);
  }
  world.set(lowX + 3, lowFloor - 2, GEM);

  // A broken shelf hangs from the ceiling on the left, running its own small Bloom garden.
  for (let x = cx - 12; x <= cx - 7; x += 1) world.set(x, cy - 3, STONE);
  world.set(cx - 12, cy - 4, CRYSTAL);
  world.set(cx - 7, cy - 4, CRYSTAL);
  for (let i = 0; i < 3; i += 1) plantBloom(game, cx - 11 + i, cy - 4, cx - 9, cy - 4);
  plantBloom(game, cx - 10, cy - 5, cx - 9, cy - 4);

  // A ledge in the middle of the cavern, so the delver stands inside the Bloom ring.
  for (let x = cx - 6; x <= cx + 5; x += 1) world.set(x, cy + 2, STONE);
  // A planted Spore mid-sprout: the ledge carries the twist itself, not just its walls.
  world.set(cx - 5, cy + 1, SPORE);
  for (let i = 0; i < 5; i += 1) {
    plantBloom(game, cx + 1 + i, cy + 1, cx + 1, cy + 1);
  }
  plantBloom(game, cx + 2, cy, cx + 1, cy + 1);
  plantBloom(game, cx + 3, cy, cx + 1, cy + 1);
  // A second, magenta cluster on the far ledge, so both Bloom hues share the frame.
  const farX = cx + 8;
  for (let i = 0; i < 3; i += 1) plantBloom(game, farX + i, cy + 1, farX, cy + 1);
  plantBloom(game, farX + 1, cy, farX, cy + 1);
  stand(game, pick(random, [cx - 2, cx - 1]), cy + 2);
  game.player.facing = 1;
  game.light.value = 0.88;
  game.run.gems = 2;
  game.run.time = 214;
  game.run.mode = MODE_PLAY;
  frameAt(game, cx, cy + 2);
}

/** Digging deep: a tunnel toward a Heart-Gem, Blooms spreading along its walls. */
function stagePlay(game) {
  const random = createRandom(9182 + game.seed);
  const gems = game.world.gems.slice().sort((a, b) => a[1] - b[1]);
  const [gx, gy] = gems[0] ?? [60, 48];
  const foot = gy;
  const world = game.world;

  // A working chamber, then a tunnel east toward the gem.
  carveCave(game, gx - 8, foot - 3, 6, 4, random);
  for (let x = gx - 10; x <= gx; x += 1) {
    for (let y = foot - 3; y <= foot - 1; y += 1) world.set(x, y, AIR);
  }
  for (let x = gx - 11; x <= gx + 1; x += 1) {
    if (world.get(x, foot) === AIR) world.set(x, foot, DEEPSTONE);
  }
  // The gem, still guarded by Deepstone in the tunnel wall ahead.
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) world.set(gx + dx, foot - 2 + dy, DEEPSTONE);
  }
  world.set(gx, foot - 2, GEM);

  bloomWalls(game, gx - 5, foot - 2, 8, 5, 0.52, random, [gx - 10, foot - 1], [gx - 2, foot - 4]);
  for (let i = 0; i < 3; i += 1) world.set(gx - 9 + i * 4, foot - 1, SPORE);

  // The tile being worked, at the tunnel face.
  world.set(gx - 3, foot - 2, DEEPSTONE);
  game.mine = { tx: gx - 3, ty: foot - 2, t: 0.78 };
  stand(game, gx - 6.5, foot);
  game.light.value = 0.62;
  game.run.gems = 2;
  game.run.time = 251;
  game.run.mode = MODE_PLAY;
  game.hints.done = { moved: true, mined: true, planted: true };
  game.run.message = 'Bloom harvested: light restored.';
  game.run.messageUntil = 9999;
  snap(game);
}

/** The win screen after the sixth Heart-Gem. */
function stageWin(game) {
  const random = createRandom(3377 + game.seed);
  const cx = 58;
  const cy = 52;
  const rx = 13;
  const ry = 6;
  const floor = carveCave(game, cx, cy, rx, ry, random);
  bloomWalls(game, cx, cy, rx, ry, 0.6, random, [cx - 8, floor - 1], [cx + 8, cy - 4]);
  game.world.set(cx + 5, floor - 1, DEEPSTONE);
  stand(game, cx, floor);
  game.light.value = 0.52;
  game.run.gems = 6;
  game.run.time = 337;
  game.run.mode = MODE_WIN;
  game.hints.show = false;
  frameAt(game, cx, cy);
}
