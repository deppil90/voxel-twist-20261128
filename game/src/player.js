// The delver: a small body with gravity, running and jumping through the tile grid, plus the
// reach rules for mining and placing. It owns no rendering and no game state beyond its body,
// facing, the blocks it carries and its jump grace timer.

import { AIR, BLOCKS, PLAYER } from './config.js';

/** Create the delver's body and starting satchel (a few blocks, so the twist can start at once). */
export function createPlayer(x, y) {
  return {
    body: { x, y, vx: 0, vy: 0 },
    onGround: false,
    coyote: 0,
    facing: 1,
    walk: 0,
    // A slightly wider first satchel: three Spores let a new delver see the twist twice before
    // having to dig for more, and a fifth Soil makes the first block bridge a fair try.
    inv: { soil: 5, stone: 3, spore: 3 },
    step: 0,
  };
}

export function isSolidTile(world, tx, ty) {
  return BLOCKS[world.get(tx, ty)].solid;
}

/** Body centre in tiles. */
export function playerCenter(player) {
  return { x: player.body.x + PLAYER.width / 2, y: player.body.y + PLAYER.height / 2 };
}

/** True when the tile's centre is within the delver's reach. */
export function inReach(player, tx, ty) {
  const c = playerCenter(player);
  const dx = tx + 0.5 - c.x;
  const dy = ty + 0.5 - c.y;
  return dx * dx + dy * dy <= PLAYER.reach * PLAYER.reach;
}

/** Move the body by dx tiles and push it out of any solid tile it entered. */
function moveX(player, world, dx) {
  const body = player.body;
  body.x += dx;
  if (dx === 0) return;
  const top = Math.floor(body.y + 0.02);
  const bottom = Math.floor(body.y + PLAYER.height - 0.02);
  const side = dx > 0 ? Math.floor(body.x + PLAYER.width) : Math.floor(body.x);
  for (let ty = top; ty <= bottom; ty += 1) {
    if (!isSolidTile(world, side, ty)) continue;
    body.x = dx > 0 ? side - PLAYER.width - 0.0001 : side + 1;
    body.vx = 0;
    return;
  }
}

/** Move the body by dy tiles vertically, stopping on solid ground or under a ceiling. */
function moveY(player, world, dy) {
  const body = player.body;
  body.y += dy;
  if (dy === 0) return;
  const left = Math.floor(body.x + 0.02);
  const right = Math.floor(body.x + PLAYER.width - 0.02);
  const side = dy > 0 ? Math.floor(body.y + PLAYER.height) : Math.floor(body.y);
  for (let tx = left; tx <= right; tx += 1) {
    if (!isSolidTile(world, tx, side)) continue;
    body.y = dy > 0 ? side - PLAYER.height - 0.0001 : side + 1;
    if (dy > 0) player.onGround = true;
    body.vy = 0;
    return;
  }
}

/**
 * Step the body with the intent `{ move, jump }` (move in -1..1, jump a fresh press). The body
 * collides with every solid block: Soil, Stone, Deepstone, Spore, Bloom, Gem, Root and Crystal.
 * A jump pressed just after stepping off a ledge still counts, for `PLAYER.coyote` seconds.
 */
export function updatePlayer(player, world, dt, intent) {
  const body = player.body;
  const moving = Math.abs(intent.move) > 0.01;
  body.vx = intent.move * PLAYER.speed;
  if (moving) {
    player.facing = intent.move > 0 ? 1 : -1;
    player.walk += dt * PLAYER.speed;
  } else {
    player.walk = 0;
  }

  if (player.onGround) player.coyote = PLAYER.coyote;
  else player.coyote = Math.max(0, player.coyote - dt);
  if (intent.jump && (player.onGround || player.coyote > 0)) {
    body.vy = -PLAYER.jump;
    player.onGround = false;
    player.coyote = 0;
  }

  body.vy = Math.min(body.vy + PLAYER.gravity * dt, 24);
  moveX(player, world, body.vx * dt);
  player.onGround = false;
  moveY(player, world, body.vy * dt);

  // The world edge and the open sky are soft walls; the floor of the deep is solid.
  const maxX = world.width - PLAYER.width - 0.001;
  body.x = Math.max(0.001, Math.min(maxX, body.x));
  body.y = Math.max(0.001, Math.min(world.height - PLAYER.height - 0.001, body.y));
  player.step += Math.abs(body.vx) * dt;
}

/**
 * Advance the mining bar on `tile` (a tile coordinate or null). Returns the kind of block that
 * broke this step, or 0; the caller uses `mine.tx`/`mine.ty` for where it happened.
 */
export function updateMining(mine, player, world, dt, tile) {
  const mineable = tile && world.inBounds(tile.x, tile.y)
    && inReach(player, tile.x, tile.y) && BLOCKS[world.get(tile.x, tile.y)].solid;
  if (!mineable) {
    mine.tx = -1;
    mine.ty = -1;
    mine.t = 0;
    return 0;
  }
  if (mine.tx !== tile.x || mine.ty !== tile.y) {
    mine.tx = tile.x;
    mine.ty = tile.y;
    mine.t = 0;
  }
  const kind = world.get(tile.x, tile.y);
  mine.t += dt;
  if (mine.t < BLOCKS[kind].hardness) return 0;
  mine.t = 0;
  return kind;
}

/** True when a block can be placed on this empty tile: in reach and clear of the delver's body. */
export function canPlace(player, world, tx, ty) {
  if (world.get(tx, ty) !== AIR) return false;
  if (!inReach(player, tx, ty)) return false;
  const body = player.body;
  const overlaps = tx < body.x + PLAYER.width && tx + 1 > body.x
    && ty < body.y + PLAYER.height && ty + 1 > body.y;
  return !overlaps;
}
