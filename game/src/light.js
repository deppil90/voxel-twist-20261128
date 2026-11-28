// The lantern: the only thing keeping the dark back. It drains while the delver is below, faster
// the deeper they go, and harvested Blooms or mined Crystals top it up. At zero the dark wins.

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

/** How far the lantern reaches in tiles, easing off as it empties. */
export function lanternRadius(light) {
  return LIGHT.radiusMin + (LIGHT.radiusMax - LIGHT.radiusMin) * Math.sqrt(light.value);
}

/** How strong the lantern's warm halo is: never fully dark while any light is left. */
export function lanternPower(light) {
  return 0.55 + light.value * 0.45;
}
