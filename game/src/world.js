// The rules of a run: building a maze instance (keys before doors, traps, sentries, loot),
// moving the keeper cell to cell, and everything a wrong turn can cost. No drawing, no DOM:
// step() advances one fixed tick and returns event flags the caller turns into sound and text.

import { KEY_COLORS, POWERUPS, SCORE, WORLDS } from './config.js';
import { bfsDistances, bfsPath, canGo, cellXY, deadEnds, DIRS, generateMaze, idx } from './maze.js';
import { randInt, shuffle } from './random.js';

export const EV = { STEP: 1, GEM: 2, KEY: 4, DOOR: 8, HURT: 16, STAR: 32, RELIC: 64, POWER: 128, PORTAL: 256, FLASH: 512, BOMB: 1024, WIN: 2048, LOSE: 4096, CHECKPOINT: 8192, BLOCKED: 16384 };

const HAZARD_SETS = {
  spikes: ['spikes'], ice: ['ice'], portals: ['portals'], gates: ['gates'],
  all: ['spikes', 'ice', 'portals', 'gates'],
};

/** Build one playable maze from a spec. Solvability is constructed, not hoped for: doors sit
 *  on the solution path in order, and each key is placed in the region reachable before its
 *  door, so every maze can always be finished. */
export function buildMaze(spec, random) {
  const grid = generateMaze(spec.cols, spec.rows, spec.gen, random);
  const start = idx(grid, 0, 0);
  const dist = bfsDistances(grid, 0, 0);
  let exit = start, far = -1;
  for (let i = 0; i < dist.length; i += 1) if (dist[i] > far) { far = dist[i]; exit = i; }
  const solution = bfsPath(grid, 0, 0, cellXY(grid, exit).x, cellXY(grid, exit).y);
  const onPath = new Set(solution);
  const used = new Set([start, exit]);

  // Doors on the solution path, keys in the reachable region before each door.
  const doors = [], keys = [];
  const blockedDoors = new Set();
  for (let k = 0; k < spec.keys; k += 1) {
    const at = Math.floor(solution.length * (0.3 + 0.18 * k));
    const doorCell = solution[Math.min(solution.length - 2, Math.max(2, at))];
    if (used.has(doorCell)) continue;
    const region = bfsDistances(grid, 0, 0, (i) => blockedDoors.has(i) || i === doorCell);
    const candidates = [];
    for (let i = 0; i < region.length; i += 1) if (region[i] > 2 && !used.has(i) && !onPath.has(i)) candidates.push(i);
    const fallback = [];
    for (let i = 0; i < region.length; i += 1) if (region[i] > 2 && !used.has(i)) fallback.push(i);
    const pool = candidates.length ? candidates : fallback;
    if (!pool.length) continue;
    const keyCell = pool[randInt(random, pool.length)];
    doors.push({ cell: doorCell, color: k, open: false });
    keys.push({ cell: keyCell, color: k, taken: false });
    used.add(doorCell); used.add(keyCell); blockedDoors.add(doorCell);
  }

  const ends = shuffle(random, deadEnds(grid).filter((i) => !used.has(i)));
  const take = (n) => { const out = []; while (out.length < n && ends.length) { const c = ends.pop(); if (!used.has(c)) { used.add(c); out.push(c); } } return out; };

  const gems = take(Math.min(spec.gems, ends.length)).map((cell) => ({ cell, taken: false }));
  while (gems.length < Math.min(spec.gems, 8)) {
    const c = randInt(random, grid.cols * grid.rows);
    if (!used.has(c)) { used.add(c); gems.push({ cell: c, taken: false }); }
  }
  const stars = take(3).map((cell) => ({ cell, taken: false }));
  const relic = spec.slot === 7 ? take(1).map((cell) => ({ cell, taken: false })) : [];

  const hazards = HAZARD_SETS[WORLDS[spec.world].hazard] || ['spikes'];
  const spikes = [], ice = [], portals = [], gates = [], cracked = [];
  // Hazards and blockers never sit on the solution path: a spike or a cracked block on the
  // only corridor would make damage or a bomb mandatory. They guard the branches instead,
  // which is where a wrong turn should cost something.
  const freeCell = () => {
    for (let tries = 0; tries < 80; tries += 1) {
      const c = randInt(random, grid.cols * grid.rows);
      if (!used.has(c) && dist[c] > 3 && !onPath.has(c)) { used.add(c); return c; }
    }
    return -1;
  };
  const trapBudget = Math.max(4, Math.floor(spec.traps / 2));
  if (hazards.includes('spikes')) for (let i = 0; i < trapBudget; i += 1) { const c = freeCell(); if (c >= 0) spikes.push({ cell: c }); }
  if (hazards.includes('ice')) for (let i = 0; i < trapBudget; i += 1) { const c = freeCell(); if (c >= 0) ice.push({ cell: c }); }
  if (hazards.includes('portals')) for (let i = 0; i < 2; i += 1) { const a = freeCell(), b = freeCell(); if (a >= 0 && b >= 0) portals.push({ a, b }); }
  if (hazards.includes('gates')) for (let i = 0; i < 3; i += 1) { const c = freeCell(); if (c >= 0) gates.push({ cell: c, phase: random() * 6 }); }
  for (let i = 0; i < 2; i += 1) { const c = freeCell(); if (c >= 0) cracked.push({ cell: c, broken: false }); }

  const powerCells = shuffle(random, Object.keys(POWERUPS)).slice(0, 3);
  const powerups = powerCells.map((kind) => ({ cell: freeCell(), kind, taken: false })).filter((p) => p.cell >= 0);
  const checkpointAt = solution[Math.floor(solution.length / 2)];
  const checkpoints = used.has(checkpointAt) ? [] : [{ cell: checkpointAt, lit: false }];

  const sentries = [];
  for (let i = 0; i < spec.sentries; i += 1) {
    const a = freeCell(), b = freeCell();
    if (a < 0 || b < 0) break;
    const route = bfsPath(grid, cellXY(grid, a).x, cellXY(grid, a).y, cellXY(grid, b).x, cellXY(grid, b).y, (c) => blockedDoors.has(c));
    // A patrol never camps the start, the checkpoint, or the exit — respawning onto a
    // warden would chain one mistake into a lost run.
    const camps = route && route.some((c) => c === start || c === exit || dist[c] < 4 || checkpoints.some((cp) => cp.cell === c));
    if (route && route.length > 2 && !camps) sentries.push({ route, pos: randInt(random, route.length), dir: 1, cell: route[0], timer: 0, stunned: 0, kind: 'patrol' });
  }
  const chasers = [];
  for (let i = 0; i < spec.chasers; i += 1) {
    const c = freeCell();
    if (c >= 0 && dist[c] >= 10) chasers.push({ cell: c, timer: 0, stunned: 0, kind: 'chaser' });
  }

  // Solvability proof, run on every build: open doors in the order their keys become
  // reachable, with cracked blocks and spikes impassable (a spike on the only way to a
  // key would make damage mandatory — spikes guard optional loot, never the route).
  // Repairs, in order: drop blocking spikes, break cracked blocks, and relocate any key
  // a loop maze hid behind a later door into the region reachable at its stage.
  const reachWith = (opened) => bfsDistances(grid, 0, 0, (i) => {
    if (doors.some((d) => d.cell === i && !opened.has(d.color))) return true;
    if (cracked.some((c) => c.cell === i && !c.broken)) return true;
    if (portals.some((p) => p.a === i || p.b === i)) return true;
    if (ice.some((s) => s.cell === i)) return true;
    return spikes.some((s) => s.cell === i);
  });
  const solvable = () => {
    const opened = new Set();
    for (let round = 0; round <= doors.length; round += 1) {
      const reach = reachWith(opened);
      let grew = false;
      for (const k of keys) if (reach[k.cell] >= 0 && !opened.has(k.color)) { opened.add(k.color); grew = true; }
      if (reach[exit] >= 0 && opened.size === doors.length) return true;
      if (!grew) return false;
    }
    return false;
  };
  while (!solvable() && spikes.length) spikes.pop();
  if (!solvable()) for (const c of cracked) c.broken = true;
  if (!solvable()) {
    const opened = new Set();
    for (let round = 0; round <= doors.length; round += 1) {
      const reach = reachWith(opened);
      let grew = false;
      for (const k of keys) {
        if (opened.has(k.color)) continue;
        if (reach[k.cell] >= 0) { opened.add(k.color); grew = true; continue; }
        const spots = [];
        for (let i = 0; i < reach.length; i += 1) if (reach[i] > 2 && !used.has(i)) spots.push(i);
        if (spots.length) { used.delete(k.cell); k.cell = spots[randInt(random, spots.length)]; used.add(k.cell); opened.add(k.color); grew = true; }
      }
      if (!grew) break;
    }
  }

  const parSteps = solution.length;
  return {
    spec, grid, start, exit, solution, doors, keys, gems, stars, relic, spikes, ice, portals,
    gates, cracked, powerups, checkpoints, sentries, chasers,
    parSteps, parTime: Math.max(15, Math.round(parSteps * 0.36)),
    gemsTotal: gems.length,
  };
}

export function createRun(maze, difficulty) {
  const s = cellXY(maze.grid, maze.start);
  return {
    maze, difficulty,
    x: s.x, y: s.y, px: s.x, py: s.y, fromX: s.x, fromY: s.y, moveT: 1, moving: false, face: 1,
    hearts: difficulty.hearts, steps: 0, time: 0, score: 0, gemsGot: 0, starsGot: 0, relicGot: false,
    keysHeld: new Set(), keysUsed: 0, checkpoint: maze.start,
    explored: new Set(), pathQueue: [], invuln: 0, flashCd: 0, flashT: 0,
    oilT: 0, bootsT: 0, shield: false, compassT: 0, bombs: 1, finished: false, won: false,
    hurtFlash: 0, message: '', messageT: 0, gateT: 0,
  };
}

export function lanternRadius(run) {
  return run.difficulty.lantern + (run.oilT > 0 ? 2 : 0);
}

function reveal(run) {
  const r = lanternRadius(run);
  const { grid } = run.maze;
  for (let dy = -r; dy <= r; dy += 1) for (let dx = -r; dx <= r; dx += 1) {
    const x = run.x + dx, y = run.y + dy;
    if (x >= 0 && y >= 0 && x < grid.cols && y < grid.rows) run.explored.add(idx(grid, x, y));
  }
}

function blockedFor(run, cell) {
  const m = run.maze;
  for (const d of m.doors) if (d.cell === cell && !d.open) return true;
  for (const c of m.cracked) if (c.cell === cell && !c.broken) return true;
  for (const g of m.gates) if (g.cell === cell && gateClosed(run, g)) return true;
  return false;
}
export function gateClosed(run, gate) {
  return Math.sin(run.gateT * 1.4 + gate.phase) > 0.15;
}
export function isBlocked(run, cell) { return blockedFor(run, cell); }

/** Route for click-to-move and the screenshot autopilot: honours locked doors and cracked
 *  blocks. Timed gates count as passable (the keeper waits for them to open), and callers
 *  may pass extra cells to avoid — the autopilot routes around wardens this way. */
export function routeTo(run, gx, gy, extraBlocked = null) {
  return bfsPath(run.maze.grid, run.x, run.y, gx, gy, (c) => {
    for (const d of run.maze.doors) if (d.cell === c && !d.open) return true;
    for (const b of run.maze.cracked) if (b.cell === c && !b.broken) return true;
    // A routed walk never steps on a portal by accident: it would fold the keeper to the
    // other side and the route would fold straight back. Portals are for deliberate steps.
    for (const p of run.maze.portals) if (p.a === c || p.b === c) return true;
    // Spikes are routed around too: click-to-move should never walk the keeper onto a
    // hazard the player can plainly see. Manual steps can still brave them for loot.
    for (const s of run.maze.spikes) if (s.cell === c) return true;
    // Ice likewise: a routed walk that slides past its turning would loop forever.
    // Sliding is a manual-play thrill; routing keeps its footing.
    for (const i of run.maze.ice) if (i.cell === c) return true;
    return extraBlocked ? extraBlocked(c) : false;
  });
}

function hurt(run, events) {
  if (run.invuln > 0) return events;
  if (run.shield) { run.shield = false; run.invuln = 1.2; run.message = 'Ember Shield absorbed the hit!'; run.messageT = 2; return events | EV.HURT; }
  run.hearts -= 1;
  run.time += 5;
  run.invuln = 1.2;
  // The wardens scatter after a hit — patrols return to their route start, stunned — so
  // one mistake never chains into three at the respawn point.
  for (const s of run.maze.sentries) { s.stunned = Math.max(s.stunned, 2.5); s.pos = 0; s.cell = s.route[0]; }
  for (const c of run.maze.chasers) c.stunned = Math.max(c.stunned, 2.5);
  run.hurtFlash = 0.35;
  const cp = cellXY(run.maze.grid, run.checkpoint);
  run.x = cp.x; run.y = cp.y; run.px = cp.x; run.py = cp.y; run.moving = false; run.pathQueue = [];
  run.message = run.hearts > 0 ? 'Ouch! Back to the last checkpoint (+5s).' : 'The lantern goes out…';
  run.messageT = 2.2;
  if (run.hearts <= 0) { run.finished = true; run.won = false; return events | EV.HURT | EV.LOSE; }
  return events | EV.HURT;
}

function arrive(run, events) {
  const m = run.maze;
  const here = idx(m.grid, run.x, run.y);
  for (const g of m.gems) if (g.cell === here && !g.taken) { g.taken = true; run.gemsGot += 1; run.score += SCORE.gem; events |= EV.GEM; }
  for (const s of m.stars) if (s.cell === here && !s.taken) { s.taken = true; run.starsGot += 1; run.score += SCORE.star; events |= EV.STAR; run.message = 'Star shard found!'; run.messageT = 1.6; }
  for (const r of m.relic) if (r.cell === here && !r.taken) { r.taken = true; run.relicGot = true; run.score += SCORE.relic; events |= EV.RELIC; run.message = 'World relic recovered!'; run.messageT = 2; }
  for (const k of m.keys) if (k.cell === here && !k.taken) { k.taken = true; run.keysHeld.add(k.color); run.score += SCORE.key; events |= EV.KEY; run.message = `${KEY_COLORS[k.color].name} key! Find the ${KEY_COLORS[k.color].name} door.`; run.messageT = 2; }
  for (const p of m.powerups) if (p.cell === here && !p.taken) {
    p.taken = true; events |= EV.POWER;
    if (p.kind === 'oil') run.oilT = 30;
    if (p.kind === 'boots') run.bootsT = 20;
    if (p.kind === 'shield') run.shield = true;
    if (p.kind === 'compass') run.compassT = 25;
    if (p.kind === 'bomb') run.bombs += 1;
    run.message = `${POWERUPS[p.kind].name}: ${POWERUPS[p.kind].blurb}`; run.messageT = 2.2;
  }
  for (const c of m.checkpoints) if (c.cell === here && !c.lit) { c.lit = true; run.checkpoint = here; events |= EV.CHECKPOINT; run.message = 'Checkpoint lit.'; run.messageT = 1.4; }
  for (const p of m.portals) {
    if (p.a === here || p.b === here) {
      const dest = cellXY(m.grid, p.a === here ? p.b : p.a);
      run.x = dest.x; run.y = dest.y; run.px = dest.x; run.py = dest.y; run.moving = false; run.pathQueue = [];
      events |= EV.PORTAL; run.message = 'Portal! The maze folds.'; run.messageT = 1.4;
      reveal(run);
      return events;
    }
  }
  if (m.spikes.some((s) => s.cell === here)) events = hurt(run, events);
  if (here === m.exit) {
    run.finished = true; run.won = true;
    const timeBonus = Math.max(0, Math.round((m.parTime - run.time) * SCORE.timeBonusPerSec));
    run.score += SCORE.finish + timeBonus - run.steps * SCORE.stepPenalty;
    run.score = Math.max(0, run.score);
    events |= EV.WIN;
  }
  return events;
}

function tryMove(run, dir) {
  const m = run.maze;
  if (!canGo(m.grid, run.x, run.y, dir)) return EV.BLOCKED;
  const nx = run.x + dir.dx, ny = run.y + dir.dy;
  const target = idx(m.grid, nx, ny);
  const door = m.doors.find((d) => d.cell === target && !d.open);
  if (door) {
    if (!run.keysHeld.has(door.color)) { run.message = `Locked. You need the ${KEY_COLORS[door.color].name} key.`; run.messageT = 1.6; return EV.BLOCKED; }
    door.open = true; run.keysHeld.delete(door.color); run.keysUsed += 1; run.score += SCORE.door;
    run.message = `${KEY_COLORS[door.color].name} door opened!`; run.messageT = 1.6;
  }
  if (blockedFor(run, target)) return EV.BLOCKED;
  run.fromX = run.x; run.fromY = run.y;
  run.x = nx; run.y = ny; run.moveT = 0; run.moving = true; run.face = dir.dx !== 0 ? dir.dx : run.face;
  run.steps += 1;
  return EV.STEP | (door ? EV.DOOR : 0);
}

/** One fixed tick. `want` is a direction index 0..3 (or -1), `actions` bit flags from input. */
export function stepRun(run, dt, want, actions) {
  let events = 0;
  if (run.finished) return events;
  run.time += dt;
  run.gateT += dt;
  run.invuln = Math.max(0, run.invuln - dt);
  run.flashCd = Math.max(0, run.flashCd - dt);
  run.flashT = Math.max(0, run.flashT - dt);
  run.hurtFlash = Math.max(0, run.hurtFlash - dt);
  run.oilT = Math.max(0, run.oilT - dt);
  run.bootsT = Math.max(0, run.bootsT - dt);
  run.compassT = Math.max(0, run.compassT - dt);
  run.messageT = Math.max(0, run.messageT - dt);

  if (actions.flash && run.flashCd <= 0) {
    run.flashCd = 3.5; run.flashT = 0.35; events |= EV.FLASH;
    for (const s of [...run.maze.sentries, ...run.maze.chasers]) {
      const p = cellXY(run.maze.grid, s.cell);
      if (Math.abs(p.x - run.x) + Math.abs(p.y - run.y) <= 4) s.stunned = 3;
    }
    reveal(run);
  }
  if (actions.bomb && run.bombs > 0) {
    run.bombs -= 1; events |= EV.BOMB;
    for (const c of run.maze.cracked) { const p = cellXY(run.maze.grid, c.cell); if (Math.abs(p.x - run.x) + Math.abs(p.y - run.y) <= 2) c.broken = true; }
    run.maze.spikes = run.maze.spikes.filter((s) => { const p = cellXY(run.maze.grid, s.cell); return Math.abs(p.x - run.x) + Math.abs(p.y - run.y) > 2; });
    run.message = 'Boom! Cracked walls and spikes cleared.'; run.messageT = 1.6;
  }

  const moveTime = 0.16 / (run.bootsT > 0 ? 1.4 : 1);
  if (run.moving) {
    run.moveT += dt / moveTime;
    if (run.moveT >= 1) {
      run.px = run.x; run.py = run.y; run.moving = false;
      events |= arrive(run, 0);
      // Ice: arriving on ice slides you one more cell the same way, if the way is open.
      const here = idx(run.maze.grid, run.x, run.y);
      if (!run.finished && run.maze.ice.some((i) => i.cell === here) && run.lastDir !== undefined) {
        events |= tryMove(run, DIRS[run.lastDir]);
      }
    } else {
      run.px = run.fromX + (run.x - run.fromX) * run.moveT;
      run.py = run.fromY + (run.y - run.fromY) * run.moveT;
    }
  }
  if (!run.moving && !run.finished) {
    let dirIdx = want;
    let fromQueue = false;
    if (dirIdx < 0 && run.pathQueue.length) {
      const next = run.pathQueue[0];
      const p = cellXY(run.maze.grid, next);
      dirIdx = DIRS.findIndex((d) => run.x + d.dx === p.x && run.y + d.dy === p.y);
      if (dirIdx >= 0) fromQueue = true; else run.pathQueue = [];
    }
    if (dirIdx >= 0) {
      run.lastDir = dirIdx;
      const ev = tryMove(run, DIRS[dirIdx]);
      events |= ev;
      if (fromQueue) {
        if (ev & EV.STEP) run.pathQueue.shift();
        else if (ev & EV.BLOCKED) {
          // A closed timed gate is worth waiting for; anything else means re-route.
          const target = run.pathQueue[0];
          const gate = run.maze.gates.find((g) => g.cell === target);
          if (!gate) run.pathQueue = [];
        }
      }
    }
  }

  // Sentries patrol their routes; chasers hunt by BFS when the keeper is near.
  const speedScale = run.difficulty.sentrySpeed;
  for (const s of run.maze.sentries) {
    if (s.stunned > 0) { s.stunned -= dt; continue; }
    s.timer += dt * speedScale;
    if (s.timer >= 0.7) {
      s.timer = 0;
      s.pos += s.dir;
      if (s.pos >= s.route.length - 1) { s.pos = s.route.length - 1; s.dir = -1; }
      if (s.pos <= 0) { s.pos = 0; s.dir = 1; }
      s.cell = s.route[s.pos];
    }
  }
  for (const c of run.maze.chasers) {
    if (c.stunned > 0) { c.stunned -= dt; continue; }
    c.timer += dt * speedScale;
    if (c.timer >= 0.85) {
      c.timer = 0;
      const p = cellXY(run.maze.grid, c.cell);
      const distTo = Math.abs(p.x - run.x) + Math.abs(p.y - run.y);
      if (distTo <= 6) {
        const path = bfsPath(run.maze.grid, p.x, p.y, run.x, run.y, (cell) => blockedFor(run, cell));
        if (path && path.length > 1) c.cell = path[1];
      }
    }
  }
  const here = idx(run.maze.grid, run.x, run.y);
  // A stunned warden is harmless — the flash has to mean safety, or it means nothing.
  const touching = run.maze.sentries.some((s) => s.cell === here && s.stunned <= 0)
    || run.maze.chasers.some((c) => c.cell === here && c.stunned <= 0);
  if (touching) events = hurt(run, events);

  reveal(run);
  return events;
}

/** Star rating for a finished run: finish, beat par time, gather most gems. */
export function starRating(run) {
  if (!run.won) return 0;
  let stars = 1;
  if (run.time <= run.maze.parTime) stars += 1;
  if (run.maze.gemsTotal === 0 || run.gemsGot >= Math.ceil(run.maze.gemsTotal * 0.7)) stars += 1;
  return stars;
}
