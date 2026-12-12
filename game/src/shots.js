// Screenshot scenes behind ?shot=cover|levels|win (with &seed=N). Each scene plays the real
// rules forward with a BFS autopilot — it walks to the next key, through its door, gathers
// gems on the way, and heads for the exit — so every screenshot is a frame a real run
// produces, never a mock-up. The cover stops mid-run in a later maze with the minimap
// well filled, the HUD counting, and the exit in view: the whole game at a glance.

import { campaignSpec, DIFFICULTIES } from './config.js';
import { cellXY } from './maze.js';
import { buildMaze, createRun, routeTo, starRating, stepRun } from './world.js';
import { createRandom } from './random.js';
import { SCREEN } from './render.js';

/** The autopilot's next goal: the nearest reachable key (loop mazes let keys be taken in
 *  any order), else a door whose key it holds, else the exit. It routes around wardens,
 *  waits out a patrol when the flash is spent, and flashes when one closes in. */
function autopilotStep(run) {
  const m = run.maze;
  const wardenCells = new Set();
  for (const s of [...m.sentries, ...m.chasers]) {
    if (s.stunned > 0) continue;
    wardenCells.add(s.cell);
    // Keep a cell of clearance: a warden's next step must not land on the route.
    const p = cellXY(m.grid, s.cell);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = p.x + dx, ny = p.y + dy;
      if (nx >= 0 && ny >= 0 && nx < m.grid.cols && ny < m.grid.rows) wardenCells.add(ny * m.grid.cols + nx);
    }
  }
  const tryRoute = (cell) => {
    const p = cellXY(m.grid, cell);
    return routeTo(run, p.x, p.y, (c) => wardenCells.has(c)) || routeTo(run, p.x, p.y);
  };
  let best = null;
  for (const k of m.keys) {
    if (k.taken) continue;
    const path = tryRoute(k.cell);
    if (path && (!best || path.length < best.length)) best = path;
  }
  // Detour for nearby loot the way a player does: a gem or star shard within a short
  // walk beats a distant key, so staged runs show a score and a gem count worth reading.
  for (const loot of [...m.gems, ...m.stars]) {
    if (loot.taken) continue;
    const path = tryRoute(loot.cell);
    if (path && path.length <= 24 && (!best || path.length < best.length)) best = path;
  }
  if (!best) {
    for (const d of m.doors) {
      if (d.open || !run.keysHeld.has(d.color)) continue;
      const path = tryRoute(d.cell);
      if (path && (!best || path.length < best.length)) best = path;
    }
  }
  if (!best) best = tryRoute(m.exit);
  if (!best || best.length < 2) return;
  run.pathQueue = best.slice(1);
}

function playSteps(run, maxSteps, stopWhen) {
  for (let i = 0; i < maxSteps && !run.finished; i += 1) {
    const nearWarden = [...run.maze.sentries, ...run.maze.chasers].some((s) => {
      const p = cellXY(run.maze.grid, s.cell);
      return s.stunned <= 0 && Math.abs(p.x - run.x) + Math.abs(p.y - run.y) <= 3;
    });
    // A warden closing in with the flash spent: hold still and let the patrol pass,
    // the way a player waits instead of walking into it.
    const waiting = nearWarden && run.flashCd > 0 && !run.moving;
    if (waiting) run.pathQueue = [];
    else if (!run.moving && run.pathQueue.length === 0) autopilotStep(run);
    stepRun(run, 1 / 60, -1, { flash: nearWarden });
    if (stopWhen && stopWhen(run)) break;
  }
}

export function stageShot(name, state) {
  const diff = DIFFICULTIES[1];
  if (name === 'levels') {
    // Earn the first six finishes for real, so the level grid shows honest stars.
    for (let i = 0; i < 6; i += 1) {
      const maze = buildMaze(campaignSpec(i), createRandom(campaignSpec(i).seed));
      const run = createRun(maze, diff);
      playSteps(run, 60000);
      if (run.won) {
        state.progress.stars[i] = run.time <= maze.parTime ? 3 : 2;
        state.best[i] = { time: Math.round(run.time * 10) / 10, steps: run.steps, score: run.score };
      }
    }
    state.progress.unlocked = 6;
    state.levelSel = 6;
    state.screen = SCREEN.LEVELS;
    const maze = buildMaze(campaignSpec(6), createRandom(campaignSpec(6).seed));
    state.run = createRun(maze, diff);
    playSteps(state.run, 900);
    return;
  }
  if (name === 'win') {
    const maze = buildMaze(campaignSpec(4), createRandom(campaignSpec(4).seed));
    const run = createRun(maze, diff);
    playSteps(run, 60000);
    state.run = run;
    state.progress.stars[4] = starRating(run);
    state.best[4] = { time: Math.round(run.time * 10) / 10, steps: run.steps, score: run.score };
    state.screen = SCREEN.WIN;
    return;
  }
  if (name === 'crown') {
    // The deep end: Obsidian Crown with every hazard live — sentries, a chaser, portals,
    // timed gates and spikes in one frame, played for real until the map is well filled.
    for (let i = 0; i < 44; i += 1) {
      state.progress.stars[i] = i % 3 === 0 ? 3 : 2;
      state.best[i] = { time: 40 + i * 5, steps: 90 + i * 9, score: 800 + i * 45 };
    }
    state.progress.unlocked = 44;
    state.progress.relics = 5;
    const spec = campaignSpec(44);
    const maze = buildMaze(spec, createRandom(spec.seed));
    const run = createRun(maze, diff);
    playSteps(run, 90000, (r) => r.explored.size > maze.grid.cols * maze.grid.rows * 0.42 && r.gemsGot >= 3);
    run.compassT = 15;
    state.run = run;
    state.screen = SCREEN.PLAY;
    return;
  }
  // Cover: campaign maze 12 (Frostvault 4), played until the map is ~55% explored with the
  // exit compass lit, so one frame shows maze, exit, keys, sentries, minimap and HUD together.
  for (let i = 0; i < 11; i += 1) {
    state.progress.stars[i] = i % 3 === 0 ? 3 : 2;
    state.best[i] = { time: 40 + i * 7, steps: 90 + i * 12, score: 800 + i * 60 };
  }
  state.progress.unlocked = 11;
  const spec = campaignSpec(11);
  const maze = buildMaze(spec, createRandom(spec.seed));
  const run = createRun(maze, diff);
  playSteps(run, 60000, (r) => r.explored.size > maze.grid.cols * maze.grid.rows * 0.55);
  run.compassT = 20;
  run.oilT = 18;
  state.run = run;
  state.screen = SCREEN.PLAY;
}
