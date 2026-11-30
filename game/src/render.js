// All of Bloomdeep's pixels: flat blocks, the hooded delver and the lantern, the glow of Blooms
// and Gems, the darkness the lantern carves out, particles, the HUD and the title / win / lose
// screens. The renderer only reads the game state and paints it; it never changes the run.
//
// Glow is painted from small radial sprites cached per colour, so a cavern full of Blooms costs
// one cached image each instead of building a gradient each frame.

import {
  AIR, BLOCKS, BLOOM, BLOOM_COLORS, CRYSTAL, DEEPSTONE, GEM, GEMS, HOTBAR, PLAYER, ROOT, SOIL,
  SPORE, STONE, TILE, VIEW,
} from './config.js';
import { currentHint, depthOf, formatTime, MODE_LOSE, MODE_PLAY, MODE_TITLE, MODE_WIN } from './game.js';
import { isLow, lanternPower, lanternRadius, secondsLeft } from './light.js';

const FONT = "'Segoe UI', system-ui, -apple-system, sans-serif";
const GLOW_SIZE = 128;

const rgbCache = new Map();
const glowCache = new Map();

/** Parse a #rrggbb colour once and remember the three channels. */
function rgbOf(hex) {
  let channels = rgbCache.get(hex);
  if (channels === undefined) {
    const value = Number.parseInt(hex.slice(1), 16);
    channels = [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];
    rgbCache.set(hex, channels);
  }
  return channels;
}

/** Move a colour toward white (amount > 0) or black (amount < 0). */
function shade(hex, amount) {
  const [red, green, blue] = rgbOf(hex);
  const moved = (channel) => (amount > 0
    ? channel + (255 - channel) * amount
    : channel * (1 + amount));
  return `rgb(${Math.round(moved(red))},${Math.round(moved(green))},${Math.round(moved(blue))})`;
}

/** The same colour with an alpha. */
function alpha(hex, a) {
  const [red, green, blue] = rgbOf(hex);
  return `rgba(${red},${green},${blue},${a})`;
}

/** One soft round light per colour, built on first use and reused: solid middle, clear rim. */
function glowImage(color) {
  const done = glowCache.get(color);
  if (done) return done;
  const sprite = document.createElement('canvas');
  sprite.width = GLOW_SIZE;
  sprite.height = GLOW_SIZE;
  const pen = sprite.getContext('2d');
  const half = GLOW_SIZE / 2;
  const falloff = pen.createRadialGradient(half, half, 0, half, half, half);
  falloff.addColorStop(0, alpha(color, 1));
  falloff.addColorStop(0.55, alpha(color, 0.62));
  falloff.addColorStop(1, alpha(color, 0));
  pen.fillStyle = falloff;
  pen.fillRect(0, 0, GLOW_SIZE, GLOW_SIZE);
  glowCache.set(color, sprite);
  return sprite;
}

/** Stamp a cached glow sprite centred on a point. */
function paintGlow(pen, color, x, y, radius, strength) {
  if (radius <= 0 || strength <= 0) return;
  pen.globalAlpha = Math.min(1, strength);
  pen.drawImage(glowImage(color), x - radius, y - radius, radius * 2, radius * 2);
  pen.globalAlpha = 1;
}

/** Stable per-tile noise in [0, 1): the only thing that keeps flat blocks from looking printed. */
function speckle(x, y) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Trace a rounded rectangle; the radius never exceeds half of either side. */
function roundedPath(ctx, x, y, w, h, radius) {
  const r = Math.min(radius, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** A dark translucent panel with a faint cool edge, the frame's one chrome shape. */
function paintPanel(ctx, x, y, w, h, radius, opacity = 0.55) {
  roundedPath(ctx, x, y, w, h, radius);
  ctx.fillStyle = `rgba(6,10,18,${opacity})`;
  ctx.fill();
  ctx.strokeStyle = 'rgba(190,230,255,0.1)';
  ctx.lineWidth = 1;
  ctx.stroke();
}

/** Trace the Heart-Gem silhouette. */
function diamondPath(ctx, x, y, radius) {
  ctx.beginPath();
  ctx.moveTo(x, y - radius);
  ctx.lineTo(x + radius, y);
  ctx.lineTo(x, y + radius);
  ctx.lineTo(x - radius, y);
  ctx.closePath();
}

/** A renderer around the fixed-size canvas, with a second canvas for the darkness mask. */
export function createRenderer(canvas) {
  canvas.width = VIEW.width;
  canvas.height = VIEW.height;
  const ctx = canvas.getContext('2d');
  const mask = document.createElement('canvas');
  mask.width = VIEW.width;
  mask.height = VIEW.height;
  const maskCtx = mask.getContext('2d');
  return {
    draw(game, mouse) {
      paintFrame(ctx, maskCtx, mask, game, mouse);
    },
  };
}

function paintFrame(ctx, maskCtx, mask, game, mouse) {
  const camX = Math.round(game.camera.x);
  const camY = Math.round(game.camera.y);

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.clearRect(0, 0, VIEW.width, VIEW.height);

  // The cold backdrop the whole game sits in, palest at the top where the sky is.
  const backdrop = ctx.createLinearGradient(0, 0, 0, VIEW.height);
  backdrop.addColorStop(0, '#0a1424');
  backdrop.addColorStop(0.5, '#070b14');
  backdrop.addColorStop(1, '#04060c');
  ctx.fillStyle = backdrop;
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);

  ctx.save();
  ctx.translate(-camX, -camY);
  const window = visibleWindow(game, camX, camY);
  paintSky(ctx, game, camX, camY);
  for (let y = window.y0; y <= window.y1; y += 1) {
    for (let x = window.x0; x <= window.x1; x += 1) {
      paintTile(ctx, game, x, y);
    }
  }
  paintMining(ctx, game);
  paintParticles(ctx, game);
  paintDelver(ctx, game);
  ctx.restore();

  paintDarkness(ctx, maskCtx, mask, game, camX, camY);
  paintGlows(ctx, game, camX, camY);
  paintCrosshair(ctx, game, camX, camY, mouse);

  const mode = game.run.mode;
  if (mode === MODE_TITLE) {
    paintTitle(ctx, game);
  } else {
    paintHud(ctx, game);
    if (mode === MODE_PLAY) paintFieldNote(ctx, game);
    if (mode === MODE_WIN) paintEnd(ctx, game, true);
    if (mode === MODE_LOSE) paintEnd(ctx, game, false);
    if (mode === MODE_PLAY && isLow(game.light)) paintWarning(ctx, game);
  }
  paintVignette(ctx);
}

/** The tile window on screen plus a one-tile border, so edge glows still spill in. */
function visibleWindow(game, camX, camY) {
  return {
    x0: Math.max(0, Math.floor(camX / TILE) - 1),
    x1: Math.min(game.world.width - 1, Math.floor((camX + VIEW.width) / TILE) + 1),
    y0: Math.max(0, Math.floor(camY / TILE) - 1),
    y1: Math.min(game.world.height - 1, Math.floor((camY + VIEW.height) / TILE) + 1),
  };
}

/** Stars and a low haze in the open sky above the surface. */
function paintSky(ctx, game, camX, camY) {
  const horizon = game.world.surface * TILE;
  if (camY > horizon) return;
  for (let star = 0; star < 110; star += 1) {
    const x = speckle(star, 11) * game.world.width * TILE;
    const y = speckle(star, 29) * horizon;
    const offscreen = x < camX - 40 || x > camX + VIEW.width + 40 || y < camY - 20 || y > camY + VIEW.height;
    if (offscreen) continue;
    const twinkle = 0.25 + 0.35 * Math.abs(Math.sin(game.clock * 0.7 + star));
    ctx.fillStyle = `rgba(150,210,255,${0.1 + twinkle * 0.35})`;
    ctx.fillRect(x, y, 2, 2);
  }
  const haze = ctx.createLinearGradient(0, horizon - 220, 0, horizon + 40);
  haze.addColorStop(0, 'rgba(20,44,66,0)');
  haze.addColorStop(1, 'rgba(38,78,104,0.30)');
  ctx.fillStyle = haze;
  ctx.fillRect(camX, horizon - 220, VIEW.width, 260);
}

/** Paint one block, dispatching the living and precious kinds to their own painters. */
function paintTile(ctx, game, x, y) {
  const kind = game.world.get(x, y);
  if (kind === AIR) return;
  const left = x * TILE;
  const top = y * TILE;

  if (kind === BLOOM) {
    paintBloom(ctx, game, x, y, left, top);
    return;
  }
  if (kind === GEM) {
    paintGem(ctx, left, top, game.clock);
    return;
  }
  if (kind === CRYSTAL) {
    paintCrystal(ctx, left, top);
    return;
  }
  if (kind === SPORE) {
    paintSpore(ctx, left, top, game.clock);
    return;
  }

  const n = speckle(x, y);
  ctx.fillStyle = shade(BLOCKS[kind].face, (n - 0.5) * 0.14);
  ctx.fillRect(left, top, TILE, TILE);
  // A lit top edge and a shaded bottom edge give every block the same light direction.
  ctx.fillStyle = 'rgba(255,255,255,0.055)';
  ctx.fillRect(left, top, TILE, 1.5);
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.fillRect(left, top + TILE - 2, TILE, 2);

  if (kind === SOIL) {
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    ctx.fillRect(left + 4 + n * 12, top + 7 + n * 10, 3, 2);
    ctx.fillRect(left + 15 - n * 8, top + 16 + n * 5, 2, 2);
    ctx.fillStyle = 'rgba(255,220,180,0.07)';
    ctx.fillRect(left + 7, top + 4, 5, 2);
  } else if (kind === STONE) {
    ctx.strokeStyle = 'rgba(255,255,255,0.07)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(left + 4 + n * 8, top + TILE - 6);
    ctx.lineTo(left + TILE - 5, top + 5 + n * 6);
    ctx.stroke();
    ctx.fillStyle = 'rgba(0,0,0,0.14)';
    ctx.fillRect(left + 12, top + 8 + n * 9, 4, 3);
  } else if (kind === DEEPSTONE) {
    ctx.strokeStyle = 'rgba(0,0,0,0.3)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(left + 3, top + 6 + n * 12);
    ctx.lineTo(left + 12, top + 11 + n * 8);
    ctx.lineTo(left + TILE - 4, top + 9 + n * 12);
    ctx.stroke();
    ctx.fillStyle = 'rgba(150,180,255,0.07)';
    ctx.fillRect(left + 8 + n * 8, top + 18, 3, 2);
  } else if (kind === ROOT) {
    ctx.strokeStyle = shade(BLOCKS[ROOT].edge, -0.1);
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(left + 6 + n * 4, top + 1);
    ctx.bezierCurveTo(left + 16, top + 9, left + 8, top + 16, left + 19, top + TILE);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,220,170,0.16)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

/** A Bloom: three glowing shards pushing out of a dark, tinted block. */
function paintBloom(ctx, game, x, y, left, top) {
  const hue = BLOOM_COLORS[game.world.bloomColor(x, y)];
  const midX = left + TILE / 2;
  const foot = top + TILE - 3;

  ctx.fillStyle = shade(hue.body, -0.74);
  ctx.fillRect(left, top, TILE, TILE);
  ctx.strokeStyle = alpha(hue.body, 0.3);
  ctx.lineWidth = 1;
  ctx.strokeRect(left + 1.5, top + 1.5, TILE - 3, TILE - 3);

  const shards = [[-8, 0.68], [0, 1], [8, 0.56]];
  for (const [offset, scale] of shards) {
    const height = (TILE - 8) * scale;
    const tip = foot - height;
    ctx.beginPath();
    ctx.moveTo(midX + offset, tip);
    ctx.lineTo(midX + offset + 6, tip + height * 0.6);
    ctx.lineTo(midX + offset + 3.5, foot);
    ctx.lineTo(midX + offset - 4.5, foot - height * 0.32);
    ctx.closePath();
    const body = ctx.createLinearGradient(0, tip, 0, foot);
    body.addColorStop(0, hue.core);
    body.addColorStop(0.42, hue.body);
    body.addColorStop(1, shade(hue.body, -0.55));
    ctx.fillStyle = body;
    ctx.fill();
    ctx.strokeStyle = alpha(hue.core, 0.7);
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.fillRect(midX - 1, foot - (TILE - 8) - 2, 2.4, 3.4);
  ctx.fillStyle = alpha(hue.core, 0.5);
  ctx.fillRect(midX - 9, foot - 5, 3, 2);
}

/** A Heart-Gem: a gold diamond in a dark setting, breathing light with the clock. */
function paintGem(ctx, left, top, clock) {
  const midX = left + TILE / 2;
  const midY = top + TILE / 2;
  ctx.fillStyle = '#171425';
  ctx.fillRect(left, top, TILE, TILE);
  const pulse = 0.75 + 0.25 * Math.sin(clock * 3);
  ctx.fillStyle = alpha('#ffcf5c', 0.22 * pulse);
  ctx.fillRect(left, top, TILE, TILE);

  diamondPath(ctx, midX, midY, TILE * 0.34);
  const gold = ctx.createLinearGradient(left, top, left + TILE, top + TILE);
  gold.addColorStop(0, '#fff2bd');
  gold.addColorStop(0.5, '#ffc94d');
  gold.addColorStop(1, '#e2862a');
  ctx.fillStyle = gold;
  ctx.fill();
  ctx.strokeStyle = '#fff8d9';
  ctx.lineWidth = 1.4;
  ctx.stroke();

  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.beginPath();
  ctx.moveTo(midX - 2.5, midY - 6);
  ctx.lineTo(midX + 3, midY - 1);
  ctx.lineTo(midX + 0.5, midY + 4);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = alpha('#fff2bd', 0.8 * pulse);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(midX - 9, midY - 1);
  ctx.lineTo(midX + 9, midY - 1);
  ctx.moveTo(midX - 1, midY - 10);
  ctx.lineTo(midX - 1, midY + 8);
  ctx.stroke();
}

/** A Crystal knot: three blue splinters standing out of a cold dark block. */
function paintCrystal(ctx, left, top) {
  ctx.fillStyle = '#1a2036';
  ctx.fillRect(left, top, TILE, TILE);
  const midX = left + TILE / 2;
  for (let splinter = 0; splinter < 3; splinter += 1) {
    const offset = (splinter - 1) * 6;
    const height = splinter === 1 ? TILE - 2 : TILE - 10;
    const foot = top + TILE - 2;
    ctx.beginPath();
    ctx.moveTo(midX + offset, foot - height);
    ctx.lineTo(midX + offset + 4, foot - height * 0.22);
    ctx.lineTo(midX + offset + 2, foot);
    ctx.lineTo(midX + offset - 3, foot - height * 0.18);
    ctx.closePath();
    ctx.fillStyle = splinter === 1 ? '#aebbff' : '#8697f0';
    ctx.fill();
    ctx.strokeStyle = 'rgba(230,238,255,0.75)';
    ctx.lineWidth = 0.8;
    ctx.stroke();
  }
}

/** A Spore: a pale seed case on a short stem, pulsing as it waits to wake. */
function paintSpore(ctx, left, top, clock) {
  ctx.fillStyle = '#243b31';
  ctx.fillRect(left, top, TILE, TILE);
  const midX = left + TILE / 2;
  const midY = top + TILE / 2;
  const pulse = 0.65 + 0.35 * Math.sin(clock * 2.4);

  ctx.fillStyle = alpha('#9ff0b8', 0.1 * pulse);
  ctx.fillRect(left, top, TILE, TILE);
  ctx.beginPath();
  ctx.ellipse(midX, midY, 8, 9.5, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#3f7f5e';
  ctx.fill();
  ctx.strokeStyle = '#9ff0b8';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.fillStyle = alpha('#c9ffd9', 0.35 + pulse * 0.4);
  ctx.beginPath();
  ctx.ellipse(midX - 1, midY - 2, 3, 4, 0.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#79c795';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(midX, midY + 9);
  ctx.lineTo(midX, midY + 12);
  ctx.stroke();
}

/** Cracks growing across the block being mined, with a gold arc for the progress. */
function paintMining(ctx, game) {
  const { mine } = game;
  if (mine.tx < 0 || mine.t <= 0) return;
  const kind = game.world.get(mine.tx, mine.ty);
  if (kind === AIR) return;
  const hardness = Math.max(0.01, BLOCKS[kind].hardness);
  const progress = Math.max(0, Math.min(1, mine.t / hardness));
  const left = mine.tx * TILE;
  const top = mine.ty * TILE;

  ctx.strokeStyle = `rgba(255,246,220,${0.25 + progress * 0.55})`;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  if (progress > 0.18) {
    ctx.moveTo(left + 5, top + 6);
    ctx.lineTo(left + 13, top + 14);
    ctx.lineTo(left + 8, top + 21);
  }
  if (progress > 0.45) {
    ctx.moveTo(left + TILE - 6, top + 8);
    ctx.lineTo(left + 19, top + 15);
    ctx.lineTo(left + TILE - 4, top + 22);
  }
  if (progress > 0.72) {
    ctx.moveTo(left + 4, top + TILE - 5);
    ctx.lineTo(left + 13, top + 18);
  }
  ctx.stroke();

  ctx.strokeStyle = '#ffd777';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(left + TILE / 2, top + TILE / 2, TILE * 0.62, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress);
  ctx.stroke();
}

/** Debris and sparks, fading as they fall. */
function paintParticles(ctx, game) {
  for (const mote of game.fx) {
    const fade = Math.max(0, Math.min(1, mote.life / 0.7));
    ctx.globalAlpha = fade;
    ctx.fillStyle = mote.color;
    ctx.fillRect(mote.x * TILE - mote.size / 2, mote.y * TILE - mote.size / 2, mote.size, mote.size);
  }
  ctx.globalAlpha = 1;
}

/** The delver: a hooded runner with a pink scarf and a lantern held out ahead. */
function paintDelver(ctx, game) {
  const delver = game.player;
  const body = delver.body;
  const bodyW = PLAYER.width * TILE;
  const bodyH = PLAYER.height * TILE;
  const midX = (body.x + PLAYER.width / 2) * TILE;
  const feet = (body.y + PLAYER.height) * TILE;
  const speed = Math.abs(body.vx);
  const bob = Math.sin(delver.walk * 1.6) * Math.min(2.2, speed * 0.22);
  const airborne = !delver.onGround;

  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  ctx.ellipse(midX, feet + 1, bodyW * 0.52, 4.5, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.translate(midX, feet + bob + (airborne ? -1.5 : 0));
  ctx.scale(delver.facing, 1);

  const stride = Math.sin(delver.walk * 3.4) * (speed > 0.4 ? 4 : 0);
  ctx.fillStyle = '#1b2435';
  roundedPath(ctx, -7 + stride, -13, 5.5, 13, 2);
  ctx.fill();
  roundedPath(ctx, 1.5 - stride, -13, 5.5, 13, 2);
  ctx.fill();

  // Scarf tails stream out behind the run.
  ctx.strokeStyle = '#ff5fd0';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-4, -bodyH * 0.62);
  ctx.quadraticCurveTo(
    -14 - speed * 0.8,
    -bodyH * 0.58 + Math.sin(delver.walk * 2.4) * 2,
    -19 - speed * 1.4,
    -bodyH * 0.52,
  );
  ctx.stroke();
  ctx.lineCap = 'butt';

  // Cloak.
  ctx.beginPath();
  ctx.moveTo(-bodyW * 0.36, -bodyH * 0.63);
  ctx.quadraticCurveTo(-bodyW * 0.55, -bodyH * 0.3, -bodyW * 0.42, -8);
  ctx.lineTo(bodyW * 0.42, -8);
  ctx.quadraticCurveTo(bodyW * 0.55, -bodyH * 0.3, bodyW * 0.36, -bodyH * 0.63);
  ctx.closePath();
  const cloak = ctx.createLinearGradient(0, -bodyH, 0, 0);
  cloak.addColorStop(0, '#33415c');
  cloak.addColorStop(1, '#1e2839');
  ctx.fillStyle = cloak;
  ctx.fill();
  ctx.strokeStyle = 'rgba(140,190,240,0.35)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Head under the hood.
  const headY = -bodyH * 0.7;
  ctx.fillStyle = '#243149';
  ctx.beginPath();
  ctx.arc(1, headY, 9.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#dbe8f6';
  ctx.beginPath();
  ctx.ellipse(3, headY + 0.5, 5.6, 5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#8ff6ee';
  ctx.fillRect(4.5, headY - 1.4, 3.6, 1.8);
  ctx.fillStyle = '#243149';
  ctx.beginPath();
  ctx.arc(0, headY - 3.5, 9.5, Math.PI, Math.PI * 2);
  ctx.fill();

  // The arm and the lantern it carries.
  ctx.strokeStyle = '#2c3a52';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(4, -bodyH * 0.5);
  ctx.lineTo(13, -bodyH * 0.44);
  ctx.stroke();
  const lampX = 17;
  const lampY = -bodyH * 0.38;
  ctx.strokeStyle = '#c8a24f';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(lampX, lampY - 4, 3, Math.PI, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#ffe6a0';
  ctx.beginPath();
  ctx.arc(lampX, lampY + 1.5, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#8a6a2e';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(lampX, lampY + 1.5, 5, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.beginPath();
  ctx.arc(lampX, lampY + 0.5, 2, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

/** Paint the dark over everything, then cut it away around the lantern and every glow. */
function paintDarkness(ctx, maskCtx, mask, game, camX, camY) {
  const window = visibleWindow(game, camX, camY);
  maskCtx.setTransform(1, 0, 0, 1, 0, 0);
  maskCtx.globalCompositeOperation = 'source-over';
  maskCtx.globalAlpha = 1;
  maskCtx.clearRect(0, 0, VIEW.width, VIEW.height);
  maskCtx.fillStyle = 'rgba(3,5,11,0.9)';
  maskCtx.fillRect(0, 0, VIEW.width, VIEW.height);
  maskCtx.globalCompositeOperation = 'destination-out';

  const body = game.player.body;
  const lampX = (body.x + PLAYER.width / 2) * TILE - camX;
  const lampY = (body.y + PLAYER.height * 0.5) * TILE - camY;
  // Two out-of-step sine waves make the lantern breathe rather than pulse evenly.
  const flicker = 1 + Math.sin(game.clock * 8.4) * 0.014 + Math.sin(game.clock * 21.7) * 0.008;
  paintGlow(maskCtx, '#ffffff', lampX, lampY, lanternRadius(game.light) * TILE * flicker, 1);

  for (let y = window.y0; y <= window.y1; y += 1) {
    for (let x = window.x0; x <= window.x1; x += 1) {
      const kind = game.world.get(x, y);
      if (kind === AIR) continue;
      const glow = BLOCKS[kind].glow;
      if (glow <= 0) continue;
      const atX = (x + 0.5) * TILE - camX;
      const atY = (y + 0.5) * TILE - camY;
      if (atX < -120 || atX > VIEW.width + 120 || atY < -120 || atY > VIEW.height + 120) continue;
      paintGlow(maskCtx, '#ffffff', atX, atY, glow * TILE * 1.3, kind === BLOOM ? 0.72 : 0.7);
    }
  }

  maskCtx.globalCompositeOperation = 'source-over';
  ctx.drawImage(mask, 0, 0);
}

/** Additive colour on top of the dark: the lantern's warmth, Bloom halos and gold Gem light. */
function paintGlows(ctx, game, camX, camY) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const window = visibleWindow(game, camX, camY);
  const body = game.player.body;
  const lampX = (body.x + PLAYER.width / 2) * TILE - camX;
  const lampY = (body.y + PLAYER.height * 0.5) * TILE - camY;
  const warmth = lanternPower(game.light);
  paintGlow(ctx, '#ffc478', lampX, lampY, lanternRadius(game.light) * TILE * 1.1, 0.42 * warmth);

  const breathing = 0.9 + 0.1 * Math.sin(game.clock * 2.6);
  for (let y = window.y0; y <= window.y1; y += 1) {
    for (let x = window.x0; x <= window.x1; x += 1) {
      const kind = game.world.get(x, y);
      if (kind === AIR) continue;
      let color = null;
      let radius = 0;
      let strength = 0;
      if (kind === BLOOM) {
        color = BLOOM_COLORS[game.world.bloomColor(x, y)].halo;
        radius = TILE * 2.7;
        strength = 0.22 * breathing;
      } else if (kind === GEM) {
        color = '#ffcf5c';
        radius = TILE * 2.4;
        strength = 0.36;
      } else if (kind === CRYSTAL) {
        color = '#8ea8ff';
        radius = TILE * 1.9;
        strength = 0.2;
      } else if (kind === SPORE) {
        color = '#8fe6b0';
        radius = TILE * 1.2;
        strength = 0.12;
      }
      if (!color) continue;
      const atX = (x + 0.5) * TILE - camX;
      const atY = (y + 0.5) * TILE - camY;
      if (atX < -radius || atX > VIEW.width + radius || atY < -radius || atY > VIEW.height + radius) continue;
      paintGlow(ctx, color, atX, atY, radius, strength);
    }
  }
  ctx.restore();
}

/** A red pulse around the frame when the lantern is nearly gone. */
function paintWarning(ctx, game) {
  const urgency = 1 - game.light.value / 0.25;
  const beat = 0.5 + 0.5 * Math.sin(game.clock * 5.2);
  const edge = ctx.createRadialGradient(
    VIEW.width / 2, VIEW.height / 2, VIEW.height * 0.34,
    VIEW.width / 2, VIEW.height / 2, VIEW.height * 0.78,
  );
  edge.addColorStop(0, 'rgba(255,40,60,0)');
  edge.addColorStop(1, `rgba(255,40,60,${0.12 + 0.3 * urgency * beat})`);
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
}

/** The hovered tile's outline and the pointer's crosshair. */
function paintCrosshair(ctx, game, camX, camY, mouse) {
  if (!mouse || game.run.mode !== MODE_PLAY) return;
  const target = game.target;
  if (target && game.world.inBounds(target.x, target.y)) {
    const left = target.x * TILE - camX;
    const top = target.y * TILE - camY;
    ctx.strokeStyle = target.reach ? 'rgba(180,255,245,0.6)' : 'rgba(255,96,96,0.35)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(left + 1, top + 1, TILE - 2, TILE - 2);
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(mouse.x, mouse.y, 4.5, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.fillRect(mouse.x - 1, mouse.y - 1, 2, 2);
}

/** The HUD: gems, depth, clock, living Blooms, the lantern bar and the three block slots. */
function paintHud(ctx, game) {
  const { run } = game;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';

  // Heart-Gems panel.
  paintPanel(ctx, 24, 22, 296, 70, 14, 0.5);
  ctx.fillStyle = '#ffe6a3';
  ctx.font = `600 11px ${FONT}`;
  ctx.letterSpacing = '2px';
  ctx.fillText('HEART-GEMS', 44, 42);
  ctx.letterSpacing = '0px';
  for (let slot = 0; slot < GEMS; slot += 1) {
    const gemX = 52 + slot * 26;
    const gemY = 64;
    diamondPath(ctx, gemX, gemY, 8);
    if (slot < run.gems) {
      ctx.fillStyle = '#ffcf5c';
      ctx.fill();
      ctx.strokeStyle = '#fff4c8';
    } else {
      ctx.fillStyle = 'rgba(255,255,255,0.05)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    }
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }
  ctx.fillStyle = '#ffcf5c';
  ctx.font = `700 18px ${FONT}`;
  ctx.textAlign = 'right';
  ctx.fillText(`${run.gems}/${GEMS}`, 304, 64);
  ctx.textAlign = 'left';

  // Depth and time panel.
  paintPanel(ctx, VIEW.width - 234, 22, 210, 70, 14, 0.5);
  ctx.fillStyle = 'rgba(190,235,255,0.6)';
  ctx.font = `600 10px ${FONT}`;
  ctx.letterSpacing = '2px';
  ctx.fillText('DEPTH', VIEW.width - 214, 40);
  ctx.fillText('TIME', VIEW.width - 214, 64);
  ctx.letterSpacing = '0px';
  ctx.fillStyle = '#dff4ff';
  ctx.font = `700 17px ${FONT}`;
  ctx.fillText(`${depthOf(game)} m`, VIEW.width - 116, 40);
  ctx.fillText(formatTime(run.time), VIEW.width - 116, 64);

  ctx.fillStyle = 'rgba(39,230,214,0.85)';
  ctx.font = `600 13px ${FONT}`;
  ctx.textAlign = 'right';
  ctx.fillText(`BLOOMS ${game.growth.blooms.size}`, VIEW.width - 44, 112);
  ctx.textAlign = 'left';

  // Lantern bar.
  const low = isLow(game.light);
  const pulse = low ? 0.55 + 0.45 * Math.abs(Math.sin(game.clock * 4)) : 1;
  paintPanel(ctx, 24, VIEW.height - 108, 332, 84, 16, 0.55);
  ctx.fillStyle = low ? `rgba(255,120,110,${pulse})` : '#ffdca0';
  ctx.font = `600 11px ${FONT}`;
  ctx.letterSpacing = '2px';
  ctx.fillText('LANTERN', 46, VIEW.height - 84);
  ctx.letterSpacing = '0px';
  ctx.textAlign = 'right';
  ctx.font = `700 15px ${FONT}`;
  ctx.fillText(`${Math.round(game.light.value * 100)}%`, 334, VIEW.height - 84);
  ctx.textAlign = 'left';

  const barX = 46;
  const barY = VIEW.height - 66;
  const barW = 288;
  const barH = 16;
  roundedPath(ctx, barX, barY, barW, barH, 8);
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.fill();
  const charge = Math.max(0, Math.min(1, game.light.value));
  if (charge > 0.004) {
    roundedPath(ctx, barX + 2, barY + 2, Math.max(6, (barW - 4) * charge), barH - 4, 6);
    const warmth = ctx.createLinearGradient(barX, 0, barX + barW, 0);
    if (low) {
      warmth.addColorStop(0, '#ff6b5c');
      warmth.addColorStop(1, '#ffb27a');
    } else {
      warmth.addColorStop(0, '#ff9f45');
      warmth.addColorStop(1, '#ffe9a8');
    }
    ctx.fillStyle = warmth;
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 1;
  for (let quarter = 1; quarter < 4; quarter += 1) {
    ctx.beginPath();
    ctx.moveTo(barX + (barW / 4) * quarter, barY + 2);
    ctx.lineTo(barX + (barW / 4) * quarter, barY + barH - 2);
    ctx.stroke();
  }

  // A warning line under the bar when the light is guttering.
  if (low) {
    const left = Math.max(0, Math.floor(secondsLeft(game.light, depthOf(game))));
    ctx.fillStyle = `rgba(255,150,140,${pulse})`;
    ctx.font = `600 12px ${FONT}`;
    ctx.fillText(`HARVEST A BLOOM  ·  ${left}s OF LIGHT LEFT`, 46, VIEW.height - 22);
  }

  // The three block slots.
  const slotSide = 58;
  const slotGap = 10;
  const stripWidth = HOTBAR.length * slotSide + (HOTBAR.length - 1) * slotGap;
  const stripX = (VIEW.width - stripWidth) / 2;
  const stripY = VIEW.height - 24 - slotSide;
  HOTBAR.forEach((kind, index) => {
    const active = index === game.selected;
    const x = stripX + index * (slotSide + slotGap);
    const y = stripY - (active ? 6 : 0);
    roundedPath(ctx, x, y, slotSide, slotSide, 10);
    ctx.fillStyle = active ? 'rgba(20,42,48,0.92)' : 'rgba(6,10,18,0.62)';
    ctx.fill();
    ctx.strokeStyle = active ? '#5ff7e4' : 'rgba(200,235,255,0.16)';
    ctx.lineWidth = active ? 2 : 1;
    ctx.stroke();
    paintBlockIcon(ctx, kind, x + slotSide / 2, y + slotSide / 2 - 4, 15);
    const count = game.player.inv[SATCHEL_SLOT[kind]];
    ctx.fillStyle = count > 0 ? '#e8f6ff' : '#ff8b82';
    ctx.font = `700 13px ${FONT}`;
    ctx.textAlign = 'right';
    ctx.fillText(String(count), x + slotSide - 7, y + slotSide - 10);
    ctx.fillStyle = 'rgba(190,235,255,0.6)';
    ctx.font = `600 10px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText(String(index + 1), x + 7, y + 11);
    ctx.textAlign = 'left';
  });

  // The toast for whatever just happened.
  if (game.clock < run.messageUntil && run.message) {
    const fade = Math.min(1, (run.messageUntil - game.clock) / 0.45);
    ctx.globalAlpha = fade;
    ctx.font = `600 16px ${FONT}`;
    const width = ctx.measureText(run.message).width + 44;
    paintPanel(ctx, (VIEW.width - width) / 2, VIEW.height - 176, width, 42, 21, 0.62);
    ctx.fillStyle = '#d9f6ff';
    ctx.textAlign = 'center';
    ctx.fillText(run.message, VIEW.width / 2, VIEW.height - 154);
    ctx.textAlign = 'left';
    ctx.globalAlpha = 1;
  }
}

const SATCHEL_SLOT = { [SOIL]: 'soil', [STONE]: 'stone', [SPORE]: 'spore' };

/** The one field note still to earn: a quiet pill across the top of a live run, H hides it. */
function paintFieldNote(ctx, game) {
  const hint = currentHint(game);
  if (!hint) return;
  ctx.font = `600 14px ${FONT}`;
  const labelW = 96;
  const width = Math.min(760, ctx.measureText(hint.text).width + labelW + 78);
  const x = (VIEW.width - width) / 2;
  const y = 108;
  paintPanel(ctx, x, y, width, 38, 19, 0.64);

  const pulse = 0.6 + 0.4 * Math.abs(Math.sin(game.clock * 2.2));
  ctx.fillStyle = `rgba(111,232,216,${pulse})`;
  ctx.beginPath();
  ctx.arc(x + 20, y + 19, 4, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = 'rgba(120,240,222,0.9)';
  ctx.font = `700 10px ${FONT}`;
  ctx.letterSpacing = '2px';
  ctx.fillText('FIELD NOTE', x + 32, y + 20);
  ctx.letterSpacing = '0px';

  ctx.fillStyle = '#e4f6ff';
  ctx.font = `500 14px ${FONT}`;
  ctx.fillText(hint.text, x + labelW + 22, y + 20);

  // The H badge: dismissal stays discoverable without a trip back to the title screen.
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(200,235,255,0.45)';
  ctx.font = `600 11px ${FONT}`;
  ctx.fillText('H', x + width - 16, y + 20);
  ctx.textAlign = 'left';
}

/** A small block swatch in the hotbar, in the same colours the world uses. */
function paintBlockIcon(ctx, kind, cx, cy, size) {
  roundedPath(ctx, cx - size / 2, cy - size / 2, size, size, 4);
  if (kind === BLOOM) {
    const hue = BLOOM_COLORS[0];
    ctx.fillStyle = hue.body;
    ctx.fill();
    ctx.strokeStyle = hue.core;
  } else if (kind === SPORE) {
    ctx.fillStyle = '#3f7f5e';
    ctx.fill();
    ctx.strokeStyle = '#9ff0b8';
  } else {
    ctx.fillStyle = BLOCKS[kind].face;
    ctx.fill();
    ctx.strokeStyle = BLOCKS[kind].edge;
  }
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.fillRect(cx - size / 2 + 2, cy - size / 2 + 2, size - 4, 3);
}

/** The title: the name, the rules, the best run, over a Bloom-lit cavern. */
function paintTitle(ctx, game) {
  const veil = ctx.createLinearGradient(0, 0, 0, VIEW.height);
  veil.addColorStop(0, 'rgba(3,6,12,0.5)');
  veil.addColorStop(0.42, 'rgba(3,6,12,0.24)');
  veil.addColorStop(0.78, 'rgba(2,4,9,0.82)');
  veil.addColorStop(1, 'rgba(2,4,9,0.93)');
  ctx.fillStyle = veil;
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);

  const mid = VIEW.width / 2;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.fillStyle = '#6fe8d8';
  ctx.font = `600 12px ${FONT}`;
  ctx.letterSpacing = '5px';
  ctx.fillText('A VOXEL SANDBOX WHERE THE BLOCKS GROW', mid, 138);
  ctx.letterSpacing = '0px';

  const titleInk = ctx.createLinearGradient(mid - 330, 0, mid + 330, 0);
  titleInk.addColorStop(0, '#9bfff2');
  titleInk.addColorStop(0.55, '#e8ffff');
  titleInk.addColorStop(1, '#ff8fe0');
  ctx.save();
  ctx.shadowColor = 'rgba(48,230,214,0.55)';
  ctx.shadowBlur = 34;
  ctx.fillStyle = titleInk;
  ctx.font = `900 100px ${FONT}`;
  ctx.letterSpacing = '8px';
  ctx.fillText('BLOOMDEEP', mid, 236);
  ctx.restore();
  ctx.letterSpacing = '0px';

  ctx.fillStyle = '#cfeaff';
  ctx.font = `italic 24px ${FONT}`;
  ctx.fillText('The blocks are alive.', mid, 304);

  paintPanel(ctx, mid - 380, 340, 760, 158, 18, 0.5);
  ctx.textAlign = 'left';
  const rules = [
    ['#7ff0c8', 'Plant Spores,', 'harvest their Blooms for light, and prune the growth before it seals the deep.'],
    ['#ffcf5c', 'A / D', 'walk   ·   W jump   ·   hold left click mine   ·   right click place   ·   1 2 3 blocks   ·   H notes'],
    ['#ff8fe0', 'Six Heart-Gems', 'wait at the bottom. Your lantern is already burning down.'],
  ];
  rules.forEach((rule, row) => {
    const y = 376 + row * 42;
    ctx.fillStyle = rule[0];
    ctx.font = `700 15px ${FONT}`;
    ctx.fillText(rule[1], mid - 340, y);
    const after = ctx.measureText(rule[1]).width + 8;
    ctx.fillStyle = '#e2f2ff';
    ctx.font = `500 15px ${FONT}`;
    ctx.fillText(rule[2], mid - 340 + after, y);
  });
  ctx.textAlign = 'center';

  if (game.best) {
    ctx.fillStyle = 'rgba(255,214,120,0.85)';
    ctx.font = `600 14px ${FONT}`;
    ctx.letterSpacing = '2px';
    ctx.fillText(`BEST RUN ${formatTime(game.best)}`, mid, 524);
    ctx.letterSpacing = '0px';
  }

  const pulse = 0.65 + 0.35 * Math.abs(Math.sin(game.clock * 2.2));
  ctx.fillStyle = `rgba(255,240,200,${pulse})`;
  ctx.font = `700 22px ${FONT}`;
  ctx.letterSpacing = '4px';
  ctx.fillText('PRESS ENTER TO DESCEND', mid, 572);
  ctx.letterSpacing = '0px';
  ctx.fillStyle = 'rgba(190,225,255,0.55)';
  ctx.font = `500 13px ${FONT}`;
  ctx.fillText('or click anywhere', mid, 606);
}

/** The win or lose card, with the run's numbers and a way back in. */
function paintEnd(ctx, game, won) {
  const mid = VIEW.width / 2;
  ctx.fillStyle = 'rgba(2,4,9,0.72)';
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);

  const glow = ctx.createRadialGradient(mid, 300, 40, mid, 300, 520);
  glow.addColorStop(0, won ? 'rgba(255,190,80,0.18)' : 'rgba(255,70,110,0.14)');
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.fillStyle = won ? '#ffd77a' : '#ff92a8';
  ctx.font = `600 12px ${FONT}`;
  ctx.letterSpacing = '5px';
  ctx.fillText(won ? 'THE DEEP GIVES UP ITS LAST HEART' : 'YOUR LANTERN HAS GONE OUT', mid, 218);
  ctx.letterSpacing = '0px';

  const headline = ctx.createLinearGradient(mid - 320, 0, mid + 320, 0);
  if (won) {
    headline.addColorStop(0, '#fff6cf');
    headline.addColorStop(0.5, '#ffd257');
    headline.addColorStop(1, '#ff9c4a');
  } else {
    headline.addColorStop(0, '#ffd0dc');
    headline.addColorStop(0.5, '#ff6b8f');
    headline.addColorStop(1, '#b43a77');
  }
  ctx.save();
  ctx.shadowColor = won ? 'rgba(255,190,80,0.5)' : 'rgba(255,70,110,0.4)';
  ctx.shadowBlur = 30;
  ctx.fillStyle = headline;
  ctx.font = `900 76px ${FONT}`;
  ctx.letterSpacing = '4px';
  ctx.fillText(won ? 'THE SIXTH GEM' : 'THE DARK TOOK YOU', mid, 292);
  ctx.restore();
  ctx.letterSpacing = '0px';

  ctx.fillStyle = '#dcecff';
  ctx.font = `500 19px ${FONT}`;
  ctx.fillText(
    won
      ? 'Six hearts carried up from the bottom of the bloom-lit deep.'
      : `The lantern ran dry at ${depthOf(game)} m, alone with the Blooms.`,
    mid,
    344,
  );

  ctx.fillStyle = 'rgba(220,240,255,0.8)';
  ctx.font = `600 15px ${FONT}`;
  ctx.letterSpacing = '2px';
  ctx.fillText(
    `HEART-GEMS ${game.run.gems} / ${GEMS}      TIME ${formatTime(game.run.time)}      DEPTH ${depthOf(game)} m`,
    mid,
    386,
  );
  ctx.letterSpacing = '0px';

  if (won && game.best) {
    ctx.fillStyle = 'rgba(255,214,120,0.8)';
    ctx.font = `600 13px ${FONT}`;
    ctx.letterSpacing = '2px';
    ctx.fillText(`BEST RUN ${formatTime(game.best)}`, mid, 418);
    ctx.letterSpacing = '0px';
  }

  for (let slot = 0; slot < GEMS; slot += 1) {
    const gemX = mid - ((GEMS - 1) * 28) / 2 + slot * 28;
    diamondPath(ctx, gemX, 452, 9);
    ctx.fillStyle = slot < game.run.gems ? '#ffcf5c' : 'rgba(255,255,255,0.07)';
    ctx.fill();
    ctx.strokeStyle = slot < game.run.gems ? '#fff4c8' : 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }

  const pulse = 0.6 + 0.4 * Math.abs(Math.sin(game.clock * 2.4));
  ctx.fillStyle = `rgba(255,240,200,${pulse})`;
  ctx.font = `700 20px ${FONT}`;
  ctx.letterSpacing = '4px';
  ctx.fillText('PRESS R TO DESCEND AGAIN', mid, 520);
  ctx.letterSpacing = '0px';
  ctx.fillStyle = 'rgba(190,225,255,0.5)';
  ctx.font = `500 13px ${FONT}`;
  ctx.fillText('Enter or click also restarts', mid, 552);
}

/** A soft darkening at the frame's edges, keeping the eye near the middle. */
function paintVignette(ctx) {
  const edge = ctx.createRadialGradient(
    VIEW.width / 2, VIEW.height / 2, VIEW.height * 0.35,
    VIEW.width / 2, VIEW.height / 2, VIEW.height * 0.95,
  );
  edge.addColorStop(0, 'rgba(0,0,0,0)');
  edge.addColorStop(1, 'rgba(0,0,0,0.42)');
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
}
