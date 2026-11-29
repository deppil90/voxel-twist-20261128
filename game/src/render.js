// Every pixel Bloomdeep draws: flat-colour tiles, the delver and their lantern, Bloom and Gem
// glows, the darkness the lantern cuts through, particles, the HUD, and the title / win / lose
// screens. Pure drawing: it reads the game state and paints it, changing nothing.
//
// Light is drawn from two cached radial sprites instead of a fresh gradient per glowing tile, so a
// cavern full of Blooms costs one image draw each rather than a gradient allocation each frame.

import {
  AIR, BLOCKS, BLOOM, BLOOM_COLORS, CRYSTAL, DEEPSTONE, GEM, GEMS, HOTBAR, PLAYER, ROOT, SOIL,
  SPORE, STONE, TILE, VIEW,
} from './config.js';
import { currentHint, depthOf, formatTime, MODE_LOSE, MODE_PLAY, MODE_TITLE, MODE_WIN } from './game.js';
import { isLow, lanternPower, lanternRadius, secondsLeft } from './light.js';

const FONT = "'Segoe UI', system-ui, -apple-system, sans-serif";
const SPRITE_SIZE = 128;

/** Cache parsed colours: tiles ask for the same few hexes thousands of times a second. */
const colorCache = new Map();
/** Cache one radial-gradient sprite per glow colour. */
const spriteCache = new Map();

function parseColor(hex) {
  let rgb = colorCache.get(hex);
  if (!rgb) {
    const value = Number.parseInt(hex.slice(1), 16);
    rgb = [(value >> 16) & 255, (value >> 8) & 255, value & 255];
    colorCache.set(hex, rgb);
  }
  return rgb;
}

/** Lighten (amount > 0) or darken (amount < 0) a hex colour. */
function shade(hex, amount) {
  const [r, g, b] = parseColor(hex);
  const move = amount > 0 ? (c) => c + (255 - c) * amount : (c) => c * (1 + amount);
  return `rgb(${Math.round(move(r))},${Math.round(move(g))},${Math.round(move(b))})`;
}

/** A hex colour at an alpha. */
function alpha(hex, a) {
  const [r, g, b] = parseColor(hex);
  return `rgba(${r},${g},${b},${a})`;
}

/** A soft radial light, drawn once and reused: the centre is solid, the rim is transparent. */
function lightSprite(color) {
  let sprite = spriteCache.get(color);
  if (sprite) return sprite;
  sprite = document.createElement('canvas');
  sprite.width = SPRITE_SIZE;
  sprite.height = SPRITE_SIZE;
  const sctx = sprite.getContext('2d');
  const r = SPRITE_SIZE / 2;
  const gradient = sctx.createRadialGradient(r, r, 0, r, r, r);
  gradient.addColorStop(0, alpha(color, 1));
  gradient.addColorStop(0.55, alpha(color, 0.62));
  gradient.addColorStop(1, alpha(color, 0));
  sctx.fillStyle = gradient;
  sctx.fillRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);
  spriteCache.set(color, sprite);
  return sprite;
}

/** Draw a cached light sprite centred on a point. */
function drawGlowSprite(ctx, color, x, y, radius, strength) {
  if (radius <= 0 || strength <= 0) return;
  ctx.globalAlpha = Math.min(1, strength);
  ctx.drawImage(lightSprite(color), x - radius, y - radius, radius * 2, radius * 2);
  ctx.globalAlpha = 1;
}

/** Deterministic per-tile noise, 0 to 1, so flat tiles still read as rock. */
function noise(x, y) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function panel(ctx, x, y, w, h, r, fill = 0.55) {
  roundRect(ctx, x, y, w, h, r);
  ctx.fillStyle = `rgba(6,10,18,${fill})`;
  ctx.fill();
  ctx.strokeStyle = 'rgba(190,230,255,0.1)';
  ctx.lineWidth = 1;
  ctx.stroke();
}

function diamondPath(ctx, cx, cy, radius) {
  ctx.beginPath();
  ctx.moveTo(cx, cy - radius);
  ctx.lineTo(cx + radius, cy);
  ctx.lineTo(cx, cy + radius);
  ctx.lineTo(cx - radius, cy);
  ctx.closePath();
}

/** Build the renderer around the fixed-size canvas. */
export function createRenderer(canvas) {
  canvas.width = VIEW.width;
  canvas.height = VIEW.height;
  const ctx = canvas.getContext('2d');
  const dark = document.createElement('canvas');
  dark.width = VIEW.width;
  dark.height = VIEW.height;
  const dctx = dark.getContext('2d');

  return {
    draw(game, mouse) {
      drawFrame(ctx, dctx, dark, game, mouse);
    },
  };
}

function drawFrame(ctx, dctx, dark, game, mouse) {
  const { camera } = game;
  const camX = Math.round(camera.x);
  const camY = Math.round(camera.y);

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.clearRect(0, 0, VIEW.width, VIEW.height);

  // The dark the game lives in: a cool vignette, lighter near the surface.
  const sky = ctx.createLinearGradient(0, 0, 0, VIEW.height);
  sky.addColorStop(0, '#0a1424');
  sky.addColorStop(0.5, '#070b14');
  sky.addColorStop(1, '#04060c');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);

  ctx.save();
  ctx.translate(-camX, -camY);

  const bounds = visibleBounds(game, camX, camY);
  drawSky(ctx, game, camX, camY);
  for (let y = bounds.y0; y <= bounds.y1; y += 1) {
    for (let x = bounds.x0; x <= bounds.x1; x += 1) {
      drawTile(ctx, game, x, y);
    }
  }
  drawMining(ctx, game);
  drawParticles(ctx, game);
  drawPlayer(ctx, game);
  ctx.restore();

  drawLighting(ctx, dctx, dark, game, camX, camY);
  drawGlows(ctx, game, camX, camY);
  drawTarget(ctx, game, camX, camY, mouse);

  const { run } = game;
  if (run.mode === MODE_TITLE) drawTitle(ctx, game);
  else {
    drawHud(ctx, game);
    if (run.mode === MODE_PLAY) drawFieldNote(ctx, game);
    if (run.mode === MODE_WIN) drawEnd(ctx, game, true);
    if (run.mode === MODE_LOSE) drawEnd(ctx, game, false);
    if (run.mode === MODE_PLAY && isLow(game.light)) drawWarning(ctx, game);
  }
  drawVignette(ctx);
}

/** The tile window on screen, plus a one-tile border so glows at the edge still draw. */
function visibleBounds(game, camX, camY) {
  return {
    x0: Math.max(0, Math.floor(camX / TILE) - 1),
    x1: Math.min(game.world.width - 1, Math.floor((camX + VIEW.width) / TILE) + 1),
    y0: Math.max(0, Math.floor(camY / TILE) - 1),
    y1: Math.min(game.world.height - 1, Math.floor((camY + VIEW.height) / TILE) + 1),
  };
}

/** Stars and a faint haze in the open air above the surface. */
function drawSky(ctx, game, camX, camY) {
  const surfacePx = game.world.surface * TILE;
  if (camY > surfacePx) return;
  for (let i = 0; i < 110; i += 1) {
    const wx = noise(i, 11) * game.world.width * TILE;
    const wy = noise(i, 29) * surfacePx;
    if (wx < camX - 40 || wx > camX + VIEW.width + 40 || wy < camY - 20 || wy > camY + VIEW.height) continue;
    const twinkle = 0.25 + 0.35 * Math.abs(Math.sin(game.clock * 0.7 + i));
    ctx.fillStyle = `rgba(150,210,255,${0.1 + twinkle * 0.35})`;
    ctx.fillRect(wx, wy, 2, 2);
  }
  const haze = ctx.createLinearGradient(0, surfacePx - 220, 0, surfacePx + 40);
  haze.addColorStop(0, 'rgba(20,44,66,0)');
  haze.addColorStop(1, 'rgba(38,78,104,0.30)');
  ctx.fillStyle = haze;
  ctx.fillRect(camX, surfacePx - 220, VIEW.width, 260);
}

function drawTile(ctx, game, x, y) {
  const kind = game.world.get(x, y);
  if (kind === AIR) return;
  const px = x * TILE;
  const py = y * TILE;
  const n = noise(x, y);
  const base = BLOCKS[kind].face;

  if (kind === BLOOM) {
    drawBloom(ctx, game, x, y, px, py);
    return;
  }
  if (kind === GEM) {
    drawGem(ctx, px, py, game.clock);
    return;
  }
  if (kind === CRYSTAL) {
    drawCrystal(ctx, px, py);
    return;
  }
  if (kind === SPORE) {
    drawSpore(ctx, px, py, game.clock);
    return;
  }

  ctx.fillStyle = shade(base, (n - 0.5) * 0.14);
  ctx.fillRect(px, py, TILE, TILE);
  ctx.fillStyle = 'rgba(255,255,255,0.055)';
  ctx.fillRect(px, py, TILE, 1.5);
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.fillRect(px, py + TILE - 2, TILE, 2);

  if (kind === SOIL) {
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    ctx.fillRect(px + 4 + n * 12, py + 7 + n * 10, 3, 2);
    ctx.fillRect(px + 15 - n * 8, py + 16 + n * 5, 2, 2);
    ctx.fillStyle = 'rgba(255,220,180,0.07)';
    ctx.fillRect(px + 7, py + 4, 5, 2);
  } else if (kind === STONE) {
    ctx.strokeStyle = 'rgba(255,255,255,0.07)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(px + 4 + n * 8, py + TILE - 6);
    ctx.lineTo(px + TILE - 5, py + 5 + n * 6);
    ctx.stroke();
    ctx.fillStyle = 'rgba(0,0,0,0.14)';
    ctx.fillRect(px + 12, py + 8 + n * 9, 4, 3);
  } else if (kind === DEEPSTONE) {
    ctx.strokeStyle = 'rgba(0,0,0,0.3)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(px + 3, py + 6 + n * 12);
    ctx.lineTo(px + 12, py + 11 + n * 8);
    ctx.lineTo(px + TILE - 4, py + 9 + n * 12);
    ctx.stroke();
    ctx.fillStyle = 'rgba(150,180,255,0.07)';
    ctx.fillRect(px + 8 + n * 8, py + 18, 3, 2);
  } else if (kind === ROOT) {
    ctx.strokeStyle = shade(BLOCKS[ROOT].edge, -0.1);
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(px + 6 + n * 4, py + 1);
    ctx.bezierCurveTo(px + 16, py + 9, px + 8, py + 16, px + 19, py + TILE);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,220,170,0.16)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

/** A Bloom: a crystal outcrop growing out of a dark, tinted block of stone. */
function drawBloom(ctx, game, x, y, px, py) {
  const colors = BLOOM_COLORS[game.world.bloomColor(x, y)];
  const cx = px + TILE / 2;
  const base = py + TILE - 3;

  ctx.fillStyle = shade(colors.body, -0.74);
  ctx.fillRect(px, py, TILE, TILE);
  ctx.strokeStyle = alpha(colors.body, 0.3);
  ctx.lineWidth = 1;
  ctx.strokeRect(px + 1.5, py + 1.5, TILE - 3, TILE - 3);

  const shards = [[-8, 0.68], [0, 1], [8, 0.56]];
  for (const [offset, scale] of shards) {
    const height = (TILE - 8) * scale;
    ctx.beginPath();
    ctx.moveTo(cx + offset, base - height);
    ctx.lineTo(cx + offset + 6, base - height * 0.4);
    ctx.lineTo(cx + offset + 3.5, base);
    ctx.lineTo(cx + offset - 4.5, base - height * 0.32);
    ctx.closePath();
    const fill = ctx.createLinearGradient(0, base - height, 0, base);
    fill.addColorStop(0, colors.core);
    fill.addColorStop(0.42, colors.body);
    fill.addColorStop(1, shade(colors.body, -0.55));
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = alpha(colors.core, 0.7);
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.fillRect(cx - 1, base - (TILE - 8) - 2, 2.4, 3.4);
  ctx.fillStyle = alpha(colors.core, 0.5);
  ctx.fillRect(cx - 9, base - 5, 3, 2);
}

function drawGem(ctx, px, py, clock) {
  const cx = px + TILE / 2;
  const cy = py + TILE / 2;
  ctx.fillStyle = '#171425';
  ctx.fillRect(px, py, TILE, TILE);
  const pulse = 0.75 + 0.25 * Math.sin(clock * 3);
  ctx.fillStyle = alpha('#ffcf5c', 0.22 * pulse);
  ctx.fillRect(px, py, TILE, TILE);

  diamondPath(ctx, cx, cy, TILE * 0.34);
  const gold = ctx.createLinearGradient(px, py, px + TILE, py + TILE);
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
  ctx.moveTo(cx - 2.5, cy - 6);
  ctx.lineTo(cx + 3, cy - 1);
  ctx.lineTo(cx + 0.5, cy + 4);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = alpha('#fff2bd', 0.8 * pulse);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cx - 9, cy - 1);
  ctx.lineTo(cx + 9, cy - 1);
  ctx.moveTo(cx - 1, cy - 10);
  ctx.lineTo(cx - 1, cy + 8);
  ctx.stroke();
}

function drawCrystal(ctx, px, py) {
  ctx.fillStyle = '#1a2036';
  ctx.fillRect(px, py, TILE, TILE);
  const cx = px + TILE / 2;
  for (let i = 0; i < 3; i += 1) {
    const offset = (i - 1) * 6;
    const height = i === 1 ? TILE - 2 : TILE - 10;
    ctx.beginPath();
    ctx.moveTo(cx + offset, py + TILE - 2 - height);
    ctx.lineTo(cx + offset + 4, py + TILE - 2 - height * 0.22);
    ctx.lineTo(cx + offset + 2, py + TILE - 2);
    ctx.lineTo(cx + offset - 3, py + TILE - 2 - height * 0.18);
    ctx.closePath();
    ctx.fillStyle = i === 1 ? '#aebbff' : '#8697f0';
    ctx.fill();
    ctx.strokeStyle = 'rgba(230,238,255,0.75)';
    ctx.lineWidth = 0.8;
    ctx.stroke();
  }
}

function drawSpore(ctx, px, py, clock) {
  ctx.fillStyle = '#243b31';
  ctx.fillRect(px, py, TILE, TILE);
  const cx = px + TILE / 2;
  const cy = py + TILE / 2;
  const pulse = 0.65 + 0.35 * Math.sin(clock * 2.4);

  ctx.fillStyle = alpha('#9ff0b8', 0.1 * pulse);
  ctx.fillRect(px, py, TILE, TILE);
  ctx.beginPath();
  ctx.ellipse(cx, cy, 8, 9.5, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#3f7f5e';
  ctx.fill();
  ctx.strokeStyle = '#9ff0b8';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.fillStyle = alpha('#c9ffd9', 0.35 + pulse * 0.4);
  ctx.beginPath();
  ctx.ellipse(cx - 1, cy - 2, 3, 4, 0.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#79c795';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(cx, cy + 9);
  ctx.lineTo(cx, cy + 12);
  ctx.stroke();
}

/** The mining cracks and gold progress arc on the tile being worked. */
function drawMining(ctx, game) {
  const { mine } = game;
  if (mine.tx < 0 || mine.t <= 0) return;
  const kind = game.world.get(mine.tx, mine.ty);
  if (kind === AIR) return;
  const hardness = Math.max(0.01, BLOCKS[kind].hardness);
  const progress = Math.max(0, Math.min(1, mine.t / hardness));
  const px = mine.tx * TILE;
  const py = mine.ty * TILE;

  ctx.strokeStyle = `rgba(255,246,220,${0.25 + progress * 0.55})`;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  if (progress > 0.18) {
    ctx.moveTo(px + 5, py + 6);
    ctx.lineTo(px + 13, py + 14);
    ctx.lineTo(px + 8, py + 21);
  }
  if (progress > 0.45) {
    ctx.moveTo(px + TILE - 6, py + 8);
    ctx.lineTo(px + 19, py + 15);
    ctx.lineTo(px + TILE - 4, py + 22);
  }
  if (progress > 0.72) {
    ctx.moveTo(px + 4, py + TILE - 5);
    ctx.lineTo(px + 13, py + 18);
  }
  ctx.stroke();

  ctx.strokeStyle = '#ffd777';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(px + TILE / 2, py + TILE / 2, TILE * 0.62, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress);
  ctx.stroke();
}

function drawParticles(ctx, game) {
  for (const p of game.fx) {
    const a = Math.max(0, Math.min(1, p.life / 0.7));
    ctx.globalAlpha = a;
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x * TILE - p.size / 2, p.y * TILE - p.size / 2, p.size, p.size);
  }
  ctx.globalAlpha = 1;
}

/** The delver: a hooded figure with a scarf and a warm lantern. */
function drawPlayer(ctx, game) {
  const p = game.player;
  const body = p.body;
  const w = PLAYER.width * TILE;
  const h = PLAYER.height * TILE;
  const cx = (body.x + PLAYER.width / 2) * TILE;
  const foot = (body.y + PLAYER.height) * TILE;
  const speed = Math.abs(body.vx);
  const bob = Math.sin(p.walk * 1.6) * Math.min(2.2, speed * 0.22);
  const airborne = !p.onGround;

  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  ctx.ellipse(cx, foot + 1, w * 0.52, 4.5, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.translate(cx, foot + bob + (airborne ? -1.5 : 0));
  ctx.scale(p.facing, 1);

  const legSwing = Math.sin(p.walk * 3.4) * (speed > 0.4 ? 4 : 0);
  ctx.fillStyle = '#1b2435';
  roundRect(ctx, -7 + legSwing, -13, 5.5, 13, 2);
  ctx.fill();
  roundRect(ctx, 1.5 - legSwing, -13, 5.5, 13, 2);
  ctx.fill();

  // Scarf tails flutter behind the runner.
  ctx.strokeStyle = '#ff5fd0';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-4, -h * 0.62);
  ctx.quadraticCurveTo(-14 - speed * 0.8, -h * 0.58 + Math.sin(p.walk * 2.4) * 2, -19 - speed * 1.4, -h * 0.52);
  ctx.stroke();
  ctx.lineCap = 'butt';

  // Cloak.
  ctx.beginPath();
  ctx.moveTo(-w * 0.36, -h * 0.63);
  ctx.quadraticCurveTo(-w * 0.55, -h * 0.3, -w * 0.42, -8);
  ctx.lineTo(w * 0.42, -8);
  ctx.quadraticCurveTo(w * 0.55, -h * 0.3, w * 0.36, -h * 0.63);
  ctx.closePath();
  const coat = ctx.createLinearGradient(0, -h, 0, 0);
  coat.addColorStop(0, '#33415c');
  coat.addColorStop(1, '#1e2839');
  ctx.fillStyle = coat;
  ctx.fill();
  ctx.strokeStyle = 'rgba(140,190,240,0.35)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Head and hood.
  const headY = -h * 0.7;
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

  // Lantern arm and the lantern itself, held out ahead.
  ctx.strokeStyle = '#2c3a52';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(4, -h * 0.5);
  ctx.lineTo(13, -h * 0.44);
  ctx.stroke();
  const lanternX = 17;
  const lanternY = -h * 0.38;
  ctx.strokeStyle = '#c8a24f';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(lanternX, lanternY - 4, 3, Math.PI, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#ffe6a0';
  ctx.beginPath();
  ctx.arc(lanternX, lanternY + 1.5, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#8a6a2e';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(lanternX, lanternY + 1.5, 5, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.beginPath();
  ctx.arc(lanternX, lanternY + 0.5, 2, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

/** Paint the darkness, cut by the lantern and every glowing block, then draw it over the world. */
function drawLighting(ctx, dctx, dark, game, camX, camY) {
  const bounds = visibleBounds(game, camX, camY);
  dctx.setTransform(1, 0, 0, 1, 0, 0);
  dctx.globalCompositeOperation = 'source-over';
  dctx.globalAlpha = 1;
  dctx.clearRect(0, 0, VIEW.width, VIEW.height);
  dctx.fillStyle = 'rgba(3,5,11,0.9)';
  dctx.fillRect(0, 0, VIEW.width, VIEW.height);
  dctx.globalCompositeOperation = 'destination-out';

  const body = game.player.body;
  const sx = (body.x + PLAYER.width / 2) * TILE - camX;
  const sy = (body.y + PLAYER.height * 0.5) * TILE - camY;
  const flicker = 1 + Math.sin(game.clock * 8.4) * 0.014 + Math.sin(game.clock * 21.7) * 0.008;
  drawGlowSprite(dctx, '#ffffff', sx, sy, lanternRadius(game.light) * TILE * flicker, 1);

  for (let y = bounds.y0; y <= bounds.y1; y += 1) {
    for (let x = bounds.x0; x <= bounds.x1; x += 1) {
      const kind = game.world.get(x, y);
      if (kind === AIR) continue;
      const glow = BLOCKS[kind].glow;
      if (glow <= 0) continue;
      const px = (x + 0.5) * TILE - camX;
      const py = (y + 0.5) * TILE - camY;
      if (px < -120 || px > VIEW.width + 120 || py < -120 || py > VIEW.height + 120) continue;
      const quality = kind === BLOOM ? 0.72 : 0.7;
      drawGlowSprite(dctx, '#ffffff', px, py, glow * TILE * 1.3, quality);
    }
  }

  dctx.globalCompositeOperation = 'source-over';
  ctx.drawImage(dark, 0, 0);
}

/** Additive light on top: warm lantern halo, cyan / magenta Bloom halos, gold Gems. */
function drawGlows(ctx, game, camX, camY) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const bounds = visibleBounds(game, camX, camY);
  const body = game.player.body;
  const sx = (body.x + PLAYER.width / 2) * TILE - camX;
  const sy = (body.y + PLAYER.height * 0.5) * TILE - camY;
  const power = lanternPower(game.light);
  const lanternR = lanternRadius(game.light) * TILE * 1.1;

  drawGlowSprite(ctx, '#ffc478', sx, sy, lanternR, 0.42 * power);

  const pulse = 0.9 + 0.1 * Math.sin(game.clock * 2.6);
  for (let y = bounds.y0; y <= bounds.y1; y += 1) {
    for (let x = bounds.x0; x <= bounds.x1; x += 1) {
      const kind = game.world.get(x, y);
      if (kind === AIR) continue;
      let color = null;
      let radius = 0;
      let strength = 0;
      if (kind === BLOOM) {
        color = BLOOM_COLORS[game.world.bloomColor(x, y)].halo;
        radius = TILE * 2.7;
        strength = 0.22 * pulse;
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
      const px = (x + 0.5) * TILE - camX;
      const py = (y + 0.5) * TILE - camY;
      if (px < -radius || px > VIEW.width + radius || py < -radius || py > VIEW.height + radius) continue;
      drawGlowSprite(ctx, color, px, py, radius, strength);
    }
  }
  ctx.restore();
}

/** A red pulse around the frame while the lantern is nearly out. */
function drawWarning(ctx, game) {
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

/** The hovered tile and the crosshair. */
function drawTarget(ctx, game, camX, camY, mouse) {
  if (!mouse || game.run.mode !== MODE_PLAY) return;
  const target = game.target;
  if (target && game.world.inBounds(target.x, target.y)) {
    const px = target.x * TILE - camX;
    const py = target.y * TILE - camY;
    ctx.strokeStyle = target.reach ? 'rgba(180,255,245,0.6)' : 'rgba(255,96,96,0.35)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(px + 1, py + 1, TILE - 2, TILE - 2);
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(mouse.x, mouse.y, 4.5, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.fillRect(mouse.x - 1, mouse.y - 1, 2, 2);
}

/** The HUD: Heart-Gems, depth, clock, Blooms growing, the lantern bar and the block slots. */
function drawHud(ctx, game) {
  const { run } = game;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';

  // Heart-Gems.
  panel(ctx, 24, 22, 296, 70, 14, 0.5);
  ctx.fillStyle = '#ffe6a3';
  ctx.font = `600 11px ${FONT}`;
  ctx.letterSpacing = '2px';
  ctx.fillText('HEART-GEMS', 44, 42);
  ctx.letterSpacing = '0px';
  for (let i = 0; i < GEMS; i += 1) {
    const cx = 52 + i * 26;
    const cy = 64;
    diamondPath(ctx, cx, cy, 8);
    if (i < run.gems) {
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

  // Depth, clock and the growing count of living blocks.
  panel(ctx, VIEW.width - 234, 22, 210, 70, 14, 0.5);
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
  const living = game.growth.blooms.size;
  ctx.fillText(`BLOOMS ${living}`, VIEW.width - 44, 112);
  ctx.textAlign = 'left';

  // Lantern bar.
  const low = isLow(game.light);
  const pulse = low ? 0.55 + 0.45 * Math.abs(Math.sin(game.clock * 4)) : 1;
  panel(ctx, 24, VIEW.height - 108, 332, 84, 16, 0.55);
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
  roundRect(ctx, barX, barY, barW, barH, 8);
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.fill();
  const fill = Math.max(0, Math.min(1, game.light.value));
  if (fill > 0.004) {
    roundRect(ctx, barX + 2, barY + 2, Math.max(6, (barW - 4) * fill), barH - 4, 6);
    const warm = ctx.createLinearGradient(barX, 0, barX + barW, 0);
    if (low) {
      warm.addColorStop(0, '#ff6b5c');
      warm.addColorStop(1, '#ffb27a');
    } else {
      warm.addColorStop(0, '#ff9f45');
      warm.addColorStop(1, '#ffe9a8');
    }
    ctx.fillStyle = warm;
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 1;
  for (let i = 1; i < 4; i += 1) {
    ctx.beginPath();
    ctx.moveTo(barX + (barW / 4) * i, barY + 2);
    ctx.lineTo(barX + (barW / 4) * i, barY + barH - 2);
    ctx.stroke();
  }

  // A hint under the bar when the lantern is guttering.
  if (low) {
    const seconds = Math.max(0, Math.floor(secondsLeft(game.light, depthOf(game))));
    ctx.fillStyle = `rgba(255,150,140,${pulse})`;
    ctx.font = `600 12px ${FONT}`;
    ctx.fillText(`HARVEST A BLOOM  ·  ${seconds}s OF LIGHT LEFT`, 46, VIEW.height - 22);
  }

  // Block slots.
  const slot = 58;
  const gap = 10;
  const total = HOTBAR.length * slot + (HOTBAR.length - 1) * gap;
  const startX = (VIEW.width - total) / 2;
  const startY = VIEW.height - 24 - slot;
  HOTBAR.forEach((kind, index) => {
    const selected = index === game.selected;
    const x = startX + index * (slot + gap);
    const y = startY - (selected ? 6 : 0);
    roundRect(ctx, x, y, slot, slot, 10);
    ctx.fillStyle = selected ? 'rgba(20,42,48,0.92)' : 'rgba(6,10,18,0.62)';
    ctx.fill();
    ctx.strokeStyle = selected ? '#5ff7e4' : 'rgba(200,235,255,0.16)';
    ctx.lineWidth = selected ? 2 : 1;
    ctx.stroke();
    drawBlockIcon(ctx, kind, x + slot / 2, y + slot / 2 - 4, 15);
    const key = kind === SOIL ? 'soil' : kind === STONE ? 'stone' : 'spore';
    const count = game.player.inv[key];
    ctx.fillStyle = count > 0 ? '#e8f6ff' : '#ff8b82';
    ctx.font = `700 13px ${FONT}`;
    ctx.textAlign = 'right';
    ctx.fillText(String(count), x + slot - 7, y + slot - 10);
    ctx.fillStyle = 'rgba(190,235,255,0.6)';
    ctx.font = `600 10px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText(String(index + 1), x + 7, y + 11);
    ctx.textAlign = 'left';
  });

  // Toast for the last thing that happened.
  if (game.clock < run.messageUntil && run.message) {
    const fade = Math.min(1, (run.messageUntil - game.clock) / 0.45);
    ctx.globalAlpha = fade;
    ctx.font = `600 16px ${FONT}`;
    const width = ctx.measureText(run.message).width + 44;
    panel(ctx, (VIEW.width - width) / 2, VIEW.height - 176, width, 42, 21, 0.62);
    ctx.fillStyle = '#d9f6ff';
    ctx.textAlign = 'center';
    ctx.fillText(run.message, VIEW.width / 2, VIEW.height - 154);
    ctx.textAlign = 'left';
    ctx.globalAlpha = 1;
  }
}

/** The one field note still to earn: a quiet pill at the top of a live run, H to dismiss. */
function drawFieldNote(ctx, game) {
  const hint = currentHint(game);
  if (!hint) return;
  ctx.font = `600 14px ${FONT}`;
  const label = 'FIELD NOTE';
  const labelW = 96;
  const width = Math.min(760, ctx.measureText(hint.text).width + labelW + 78);
  const x = (VIEW.width - width) / 2;
  const y = 108;
  panel(ctx, x, y, width, 38, 19, 0.64);

  const pulse = 0.6 + 0.4 * Math.abs(Math.sin(game.clock * 2.2));
  ctx.fillStyle = `rgba(111,232,216,${pulse})`;
  ctx.beginPath();
  ctx.arc(x + 20, y + 19, 4, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = 'rgba(120,240,222,0.9)';
  ctx.font = `700 10px ${FONT}`;
  ctx.letterSpacing = '2px';
  ctx.fillText(label, x + 32, y + 20);
  ctx.letterSpacing = '0px';

  ctx.fillStyle = '#e4f6ff';
  ctx.font = `500 14px ${FONT}`;
  ctx.fillText(hint.text, x + labelW + 22, y + 20);

  // A tiny H key badge, so the dismissal is discoverable without the title screen.
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(200,235,255,0.45)';
  ctx.font = `600 11px ${FONT}`;
  ctx.fillText('H', x + width - 16, y + 20);
  ctx.textAlign = 'left';
}

/** A tiny block swatch for the hotbar, matching the in-world colours. */
function drawBlockIcon(ctx, kind, cx, cy, size) {
  const colors = BLOCKS[kind];
  roundRect(ctx, cx - size / 2, cy - size / 2, size, size, 4);
  if (kind === BLOOM) {
    const bloom = BLOOM_COLORS[0];
    ctx.fillStyle = bloom.body;
    ctx.fill();
    ctx.strokeStyle = bloom.core;
  } else if (kind === SPORE) {
    ctx.fillStyle = '#3f7f5e';
    ctx.fill();
    ctx.strokeStyle = '#9ff0b8';
  } else {
    ctx.fillStyle = colors.face;
    ctx.fill();
    ctx.strokeStyle = colors.edge;
  }
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.fillRect(cx - size / 2 + 2, cy - size / 2 + 2, size - 4, 3);
}

/** The title screen: the game's name, its rules and the best run, over a staged Bloom cavern. */
function drawTitle(ctx, game) {
  const backdrop = ctx.createLinearGradient(0, 0, 0, VIEW.height);
  backdrop.addColorStop(0, 'rgba(3,6,12,0.5)');
  backdrop.addColorStop(0.42, 'rgba(3,6,12,0.24)');
  backdrop.addColorStop(0.78, 'rgba(2,4,9,0.82)');
  backdrop.addColorStop(1, 'rgba(2,4,9,0.93)');
  ctx.fillStyle = backdrop;
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);

  const cx = VIEW.width / 2;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.fillStyle = '#6fe8d8';
  ctx.font = `600 12px ${FONT}`;
  ctx.letterSpacing = '5px';
  ctx.fillText('A VOXEL SANDBOX WHERE THE BLOCKS GROW', cx, 138);
  ctx.letterSpacing = '0px';

  const titleGradient = ctx.createLinearGradient(cx - 330, 0, cx + 330, 0);
  titleGradient.addColorStop(0, '#9bfff2');
  titleGradient.addColorStop(0.55, '#e8ffff');
  titleGradient.addColorStop(1, '#ff8fe0');
  ctx.save();
  ctx.shadowColor = 'rgba(48,230,214,0.55)';
  ctx.shadowBlur = 34;
  ctx.fillStyle = titleGradient;
  ctx.font = `900 100px ${FONT}`;
  ctx.letterSpacing = '8px';
  ctx.fillText('BLOOMDEEP', cx, 236);
  ctx.restore();
  ctx.letterSpacing = '0px';

  ctx.fillStyle = '#cfeaff';
  ctx.font = `italic 24px ${FONT}`;
  ctx.fillText('The blocks are alive.', cx, 304);

  panel(ctx, cx - 380, 340, 760, 158, 18, 0.5);
  ctx.textAlign = 'left';
  const lines = [
    ['#7ff0c8', 'Plant Spores,', 'harvest their Blooms for light, and prune the growth before it seals the deep.'],
    ['#ffcf5c', 'A / D', 'walk   ·   W jump   ·   hold left click mine   ·   right click place   ·   1 2 3 blocks   ·   H notes'],
    ['#ff8fe0', 'Six Heart-Gems', 'wait at the bottom. Your lantern is already burning down.'],
  ];
  lines.forEach((line, index) => {
    const y = 376 + index * 42;
    ctx.fillStyle = line[0];
    ctx.font = `700 15px ${FONT}`;
    ctx.fillText(line[1], cx - 340, y);
    const offset = ctx.measureText(line[1]).width + 8;
    ctx.fillStyle = '#e2f2ff';
    ctx.font = `500 15px ${FONT}`;
    ctx.fillText(line[2], cx - 340 + offset, y);
  });
  ctx.textAlign = 'center';

  if (game.best) {
    ctx.fillStyle = 'rgba(255,214,120,0.85)';
    ctx.font = `600 14px ${FONT}`;
    ctx.letterSpacing = '2px';
    ctx.fillText(`BEST RUN ${formatTime(game.best)}`, cx, 524);
    ctx.letterSpacing = '0px';
  }

  const pulse = 0.65 + 0.35 * Math.abs(Math.sin(game.clock * 2.2));
  ctx.fillStyle = `rgba(255,240,200,${pulse})`;
  ctx.font = `700 22px ${FONT}`;
  ctx.letterSpacing = '4px';
  ctx.fillText('PRESS ENTER TO DESCEND', cx, 572);
  ctx.letterSpacing = '0px';
  ctx.fillStyle = 'rgba(190,225,255,0.55)';
  ctx.font = `500 13px ${FONT}`;
  ctx.fillText('or click anywhere', cx, 606);
}

/** The win or lose screen with the run's numbers. */
function drawEnd(ctx, game, won) {
  const cx = VIEW.width / 2;
  ctx.fillStyle = 'rgba(2,4,9,0.72)';
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);

  const glow = ctx.createRadialGradient(cx, 300, 40, cx, 300, 520);
  glow.addColorStop(0, won ? 'rgba(255,190,80,0.18)' : 'rgba(255,70,110,0.14)');
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.fillStyle = won ? '#ffd77a' : '#ff92a8';
  ctx.font = `600 12px ${FONT}`;
  ctx.letterSpacing = '5px';
  ctx.fillText(won ? 'THE DEEP GIVES UP ITS LAST HEART' : 'YOUR LANTERN HAS GONE OUT', cx, 218);
  ctx.letterSpacing = '0px';

  const grad = ctx.createLinearGradient(cx - 320, 0, cx + 320, 0);
  if (won) {
    grad.addColorStop(0, '#fff6cf');
    grad.addColorStop(0.5, '#ffd257');
    grad.addColorStop(1, '#ff9c4a');
  } else {
    grad.addColorStop(0, '#ffd0dc');
    grad.addColorStop(0.5, '#ff6b8f');
    grad.addColorStop(1, '#b43a77');
  }
  ctx.save();
  ctx.shadowColor = won ? 'rgba(255,190,80,0.5)' : 'rgba(255,70,110,0.4)';
  ctx.shadowBlur = 30;
  ctx.fillStyle = grad;
  ctx.font = `900 76px ${FONT}`;
  ctx.letterSpacing = '4px';
  ctx.fillText(won ? 'THE SIXTH GEM' : 'THE DARK TOOK YOU', cx, 292);
  ctx.restore();
  ctx.letterSpacing = '0px';

  ctx.fillStyle = '#dcecff';
  ctx.font = `500 19px ${FONT}`;
  ctx.fillText(
    won ? 'Six hearts carried up from the bottom of the bloom-lit deep.' : `The lantern ran dry at ${depthOf(game)} m, alone with the Blooms.`,
    cx, 344,
  );

  ctx.fillStyle = 'rgba(220,240,255,0.8)';
  ctx.font = `600 15px ${FONT}`;
  ctx.letterSpacing = '2px';
  ctx.fillText(`HEART-GEMS ${game.run.gems} / ${GEMS}      TIME ${formatTime(game.run.time)}      DEPTH ${depthOf(game)} m`, cx, 386);
  ctx.letterSpacing = '0px';

  if (won && game.best) {
    ctx.fillStyle = 'rgba(255,214,120,0.8)';
    ctx.font = `600 13px ${FONT}`;
    ctx.letterSpacing = '2px';
    ctx.fillText(`BEST RUN ${formatTime(game.best)}`, cx, 418);
    ctx.letterSpacing = '0px';
  }

  for (let i = 0; i < GEMS; i += 1) {
    const gx = cx - ((GEMS - 1) * 28) / 2 + i * 28;
    diamondPath(ctx, gx, 452, 9);
    ctx.fillStyle = i < game.run.gems ? '#ffcf5c' : 'rgba(255,255,255,0.07)';
    ctx.fill();
    ctx.strokeStyle = i < game.run.gems ? '#fff4c8' : 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }

  const pulse = 0.6 + 0.4 * Math.abs(Math.sin(game.clock * 2.4));
  ctx.fillStyle = `rgba(255,240,200,${pulse})`;
  ctx.font = `700 20px ${FONT}`;
  ctx.letterSpacing = '4px';
  ctx.fillText('PRESS R TO DESCEND AGAIN', cx, 520);
  ctx.letterSpacing = '0px';
  ctx.fillStyle = 'rgba(190,225,255,0.5)';
  ctx.font = `500 13px ${FONT}`;
  ctx.fillText('Enter or click also restarts', cx, 552);
}

/** A soft edge darkening, so the eye stays on the middle of the frame. */
function drawVignette(ctx) {
  const vignette = ctx.createRadialGradient(
    VIEW.width / 2, VIEW.height / 2, VIEW.height * 0.35,
    VIEW.width / 2, VIEW.height / 2, VIEW.height * 0.95,
  );
  vignette.addColorStop(0, 'rgba(0,0,0,0)');
  vignette.addColorStop(1, 'rgba(0,0,0,0.42)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
}
