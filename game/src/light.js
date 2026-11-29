// The lantern: the only thing keeping the dark back. It drains while the delver is below, faster
// the deeper they go, and harvested Blooms or mined Crystals top it up. At zero the dark wins.
// The radius curve is tuned so half a bar still reaches a comfortable four tiles of tunnel ahead,
// and only the last quarter closes in — losing should feel like a warning, not an ambush.

import { LIGHT } from './config.js';

export function createLight() {
  return { value: LIGHT.start, flicker: 0 };
}

/** The drain rate at a depth in tiles below the surface. */
export function drainAt(depth) {
  const t = Math.max(0, Math.min(1, (depth - LIGHT.depthStart) / (LIGHT.depthFull - LIGHT.depthStart)));
  return LIGHT.drainSurface + (LIGHT.drainDeep - LIGHT.drainSurface) * t;
}

/** Advance the lantern one step; returns true when the lantern has gone out. */
export function updateLight(light, dt, depth) {
  light.value = Math.max(0, light.value - drainAt(depth) * dt);
  light.flicker += dt;
  return light.value <= 0;
}

/** Add light from a harvest, clamped to full. */
export function refillLight(light, amount) {
  light.value = Math.min(LIGHT.start, light.value + amount);
}

/** True when the lantern is low enough to warn the delver. */
export function isLow(light) {
  return light.value <= LIGHT.warnAt;
}

/** How far the lantern reaches in tiles, easing off as it empties (fuller at half a bar). */
export function lanternRadius(light) {
  return LIGHT.radiusMin + (LIGHT.radiusMax - LIGHT.radiusMin) * Math.pow(Math.max(0, light.value), 0.55);
}

/** How strong the lantern's warm halo is: never fully dark while any light is left. */
export function lanternPower(light) {
  return 0.55 + light.value * 0.45;
}

/** How many seconds of light are left at this depth, for the HUD's hint; Infinity in the sun. */
export function secondsLeft(light, depth) {
  const rate = drainAt(depth);
  if (!(rate > 0)) return Infinity;
  return Math.max(0, light.value / rate);
}
