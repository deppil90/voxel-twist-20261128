// The screenshot scenes behind ?shot=start|cover|play|end&seed=N. Each one rebuilds the real
// world and then carves and plants it into a scene that shows the game at its best: the title,
// the twist (a Bloom cavern in the lantern's circle), a dig toward a Heart-Gem, and the win.
// The seed only nudges the fixed scene layout, so every screenshot is a real render of this code.

import {
  AIR, CRYSTAL, DEEPSTONE, GEM, PLAYER, SOIL, SPORE, STONE, TILE, VIEW,
} from './config.js';
import { createRandom } from './random.js';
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

/** The cover: a deep Bloom cavern in the lantern's warm circle, HUD up. */
function stageCover(game) {
  const random = createRandom(4242 + game.seed);
  const cx = 50;
  const cy = 45;
  const rx = 15;
  const ry = 7;
  const floor = carveCave(game, cx, cy, rx, ry, random);
  bloomWalls(game, cx, cy, rx, ry, 0.42, random, [cx - 13, floor - 1], [cx + 13, cy - 5]);
  for (let i = 0; i < 7; i += 1) {
    const x = cx - 9 + i * 3;
    const y = floor - 1 - Math.floor(random() * 3);
    game.world.set(x, y, CRYSTAL);
  }
  // A Heart-Gem still walled in at the far right: the reason to go on.
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) game.world.set(cx + 14 + dx, floor - 3 + dy, STONE);
  }
  game.world.set(cx + 14, floor - 3, GEM);

  // A ledge in the middle of the cavern, so the delver stands inside the Bloom ring.
  for (let x = cx - 5; x <= cx + 4; x += 1) game.world.set(x, cy + 2, STONE);
  // A planted Spore mid-sprout: the ledge carries the twist itself, not just its walls.
  game.world.set(cx - 4, cy + 1, SPORE);
  for (let i = 0; i < 4; i += 1) {
    plantBloom(game, cx + 2 + i, cy + 1, cx + 2, cy + 1);
  }
  plantBloom(game, cx + 3, cy, cx + 2, cy + 1);
  plantBloom(game, cx + 4, cy, cx + 2, cy + 1);
  stand(game, cx - 1, cy + 2);
  game.light.value = 0.8;
  game.run.gems = 2;
  game.run.time = 186;
  game.run.mode = MODE_PLAY;
  frameAt(game, cx, cy + 1);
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
  frameAt(game, cx, cy);
}
