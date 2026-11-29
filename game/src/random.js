// A tiny seeded random source (mulberry32): the same seed always grows the same world, which is
// what lets a screenshot scene be staged from a scene name and a seed. Helpers take the function.

/** Build a random function from an integer seed, returning floats in [0, 1). */
export function createRandom(seed) {
  let a = seed >>> 0;
  return function random() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** An integer in [min, max], both ends included. */
export function randInt(random, min, max) {
  return min + Math.floor(random() * (max - min + 1));
}

/** True with probability p. */
export function chance(random, p) {
  return random() < p;
}

/** One element of a non-empty list, chosen with the same seeded source as everything else. */
export function pick(random, list) {
  return list[Math.min(list.length - 1, Math.floor(random() * list.length))];
}

/** A shuffled copy of a list (Fisher-Yates). */
export function shuffled(random, list) {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
