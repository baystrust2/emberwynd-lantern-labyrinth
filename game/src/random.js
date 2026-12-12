// Seeded randomness (mulberry32): the same seed always builds the same maze, which is what
// makes the Daily Seed fair, the Time Trial ghost honest, and the screenshot scenes repeatable.

export function createRandom(seed) {
  let a = seed | 0;
  return function random() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randInt(random, n) {
  return Math.floor(random() * n);
}

export function shuffle(random, list) {
  for (let i = list.length - 1; i > 0; i -= 1) {
    const j = randInt(random, i + 1);
    const tmp = list[i];
    list[i] = list[j];
    list[j] = tmp;
  }
  return list;
}

/** Daily Seed: one maze per calendar day, identical for every player on that day. */
export function dailySeed(date = new Date()) {
  return date.getUTCFullYear() * 10000 + (date.getUTCMonth() + 1) * 100 + date.getUTCDate();
}
