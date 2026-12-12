// Boot and the one loop. The game moves between title, level select, help, play, paused,
// win, lose and campaign-complete screens. Progress (stars per maze, best times) persists in
// localStorage. Modes: Campaign runs the 48 authored specs; Endless grows a fresh maze each
// descent; Time Trial replays a maze against your own best; Daily Seed is one shared maze.
//
// ?shot=cover|levels|win&seed=N stages a screenshot scene (see shots.js) and sets
// window.__shotReady once painted, for the dossier screenshots.

import { BEST_KEY, campaignSpec, DIFFICULTIES, FIELD, MODES, PROGRESS_KEY, STEP } from './config.js';
import { createRandom, dailySeed } from './random.js';
import { buildMaze, createRun, EV, routeTo, starRating, stepRun } from './world.js';
import { ACT, createInput } from './input.js';
import { createAudio } from './audio.js';
import { createRenderer, SCREEN } from './render.js';
import { stageShot } from './shots.js';

const MAX_FRAME = 0.25;
const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);

// Surface boot errors in the status line instead of failing silently on a black canvas.
window.addEventListener('error', (event) => {
  const el = document.getElementById('status');
  if (el) el.textContent = `Emberwynd error: ${event.message}`;
});

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const renderer = createRenderer(canvas);
const audio = createAudio();

function loadJSON(key, fallback) {
  try { return JSON.parse(window.localStorage.getItem(key)) || fallback; } catch { return fallback; }
}
function saveJSON(key, value) {
  try { window.localStorage.setItem(key, JSON.stringify(value)); } catch { /* private window: progress lasts this visit */ }
}

const state = {
  screen: SCREEN.TITLE,
  mode: 'campaign',
  difficultyIdx: 1,
  run: null,
  levelSel: 0,
  endlessDepth: 0,
  muted: false,
  progress: loadJSON(PROGRESS_KEY, { stars: Array(48).fill(0), unlocked: 0, relics: 0 }),
  best: loadJSON(BEST_KEY, {}),
};
if (!Array.isArray(state.progress.stars) || state.progress.stars.length !== 48) state.progress.stars = Array(48).fill(0);

function announce(msg) { status.textContent = msg; }

function specFor(mode, levelIndex) {
  if (mode === 'endless') {
    const depth = state.endlessDepth;
    const base = campaignSpec(Math.min(47, depth * 3));
    return { ...base, index: Math.min(47, depth * 3), seed: 555000 + depth * 104729, name: `Endless Descent ${depth + 1}` };
  }
  if (mode === 'daily') {
    const base = campaignSpec(17);
    return { ...base, seed: dailySeed(), name: `Daily Seed ${new Date().toISOString().slice(0, 10)}` };
  }
  return campaignSpec(levelIndex);
}

function startRun(levelIndex) {
  const spec = specFor(state.mode, levelIndex);
  const maze = buildMaze(spec, createRandom(spec.seed));
  state.run = createRun(maze, DIFFICULTIES[state.difficultyIdx]);
  state.screen = SCREEN.PLAY;
  announce(`Playing ${spec.name}. Find the exit.`);
}

function recordFinish() {
  const run = state.run;
  if (!run.won) return;
  const i = run.maze.spec.index;
  const stars = starRating(run);
  if (state.mode === 'campaign') {
    if (stars > state.progress.stars[i]) state.progress.stars[i] = stars;
    if (run.relicGot) state.progress.relics = Math.min(6, state.progress.relics + 1);
    state.progress.unlocked = Math.max(state.progress.unlocked, Math.min(47, i + 1));
    saveJSON(PROGRESS_KEY, state.progress);
  }
  const prev = state.best[i];
  if (!prev || run.time < prev.time) {
    state.best[i] = { time: Math.round(run.time * 10) / 10, steps: run.steps, score: run.score };
    saveJSON(BEST_KEY, state.best);
  }
}

function handleButton(id) {
  if (!id) return;
  audio.unlock();
  if (id.startsWith('mode:')) { state.mode = id.slice(5); return; }
  if (id.startsWith('diff:')) { state.difficultyIdx = Number(id.slice(5)); return; }
  if (id.startsWith('level:')) { state.levelSel = Number(id.slice(6)); return; }
  switch (id) {
    case 'start': startRun(state.mode === 'campaign' ? Math.min(state.progress.unlocked, 47) : 0); break;
    case 'playlevel': state.mode = 'campaign'; startRun(state.levelSel); break;
    case 'levels': state.screen = SCREEN.LEVELS; break;
    case 'help': state.screen = SCREEN.HELP; break;
    case 'back': state.screen = state.run && state.screen !== SCREEN.TITLE ? SCREEN.TITLE : SCREEN.TITLE; break;
    case 'resume': state.screen = SCREEN.PLAY; break;
    case 'restart': startRun(state.run ? state.run.maze.spec.index : 0); break;
    case 'next':
      if (state.mode === 'endless') { state.endlessDepth += 1; startRun(0); }
      else if (state.run.maze.spec.index >= 47) state.screen = SCREEN.COMPLETE;
      else startRun(state.run.maze.spec.index + 1);
      break;
    case 'endless': state.mode = 'endless'; state.endlessDepth = 0; startRun(0); break;
    default: break;
  }
}

function runShot(name) {
  try {
    stageShot(name, state);
  } catch (err) {
    status.textContent = `Emberwynd shot error: ${err && err.message}`;
    throw err;
  }
  // Paint synchronously first so the frame exists even where rAF is throttled, then
  // repaint on the next frames and flag readiness for the screenshot tool.
  try {
    renderer.draw(state);
    status.textContent = 'Emberwynd shot painted';
  } catch (err) {
    status.textContent = `Emberwynd draw error: ${err && err.message}`;
    throw err;
  }
  let painted = 1;
  function paint() {
    renderer.draw(state);
    painted += 1;
    if (painted < 3) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  const input = createInput(canvas, FIELD);
  // A live maze behind the title, so the first frame already shows the game.
  const previewSpec = campaignSpec(11);
  state.run = createRun(buildMaze(previewSpec, createRandom(previewSpec.seed)), DIFFICULTIES[1]);
  state.screen = SCREEN.TITLE;
  let accumulator = 0;
  let last = performance.now();

  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(MAX_FRAME, (now - last) / 1000);
    last = now;
    const actions = input.takeActions();
    const click = input.takeClick();

    if (actions & ACT.MUTE) state.muted = audio.toggleMute();
    if (click) {
      const id = renderer.hit(click.x, click.y);
      if (id) handleButton(id);
      else if (state.screen === SCREEN.PLAY && state.run) {
        const cell = renderer.viewToCell(state, click.x, click.y);
        if (cell) {
          const path = routeTo(state.run, cell.x, cell.y);
          if (path && path.length > 1) state.run.pathQueue = path.slice(1);
        }
      }
    }
    if (actions & ACT.HELP) state.screen = state.screen === SCREEN.HELP ? SCREEN.TITLE : SCREEN.HELP;
    if (actions & ACT.BACK) state.screen = SCREEN.LEVELS;
    if (actions & ACT.CONFIRM && state.screen === SCREEN.TITLE && !click) startRun(state.mode === 'campaign' ? Math.min(state.progress.unlocked, 47) : 0);
    if (actions & ACT.PAUSE) {
      if (state.screen === SCREEN.PLAY) state.screen = SCREEN.PAUSED;
      else if (state.screen === SCREEN.PAUSED) state.screen = SCREEN.PLAY;
    }
    if (actions & ACT.RESTART && state.run) startRun(state.run.maze.spec.index);
    if ((actions & ACT.CONFIRM) && (state.screen === SCREEN.WIN || state.screen === SCREEN.LOSE) && !click) {
      if (state.screen === SCREEN.WIN) handleButton('next'); else handleButton('restart');
    }

    if (state.screen === SCREEN.PLAY && state.run) {
      accumulator += dt;
      const want = input.direction();
      while (accumulator >= STEP) {
        accumulator -= STEP;
        const ev = stepRun(state.run, STEP, want, {
          flash: Boolean(actions & ACT.FLASH),
          bomb: Boolean(actions & ACT.BOMB),
        });
        if (ev & EV.STEP) audio.step();
        if (ev & EV.GEM) audio.gem();
        if (ev & EV.KEY) audio.key();
        if (ev & EV.DOOR) audio.door();
        if (ev & EV.HURT) audio.hurt();
        if (ev & (EV.STAR | EV.RELIC)) audio.star();
        if (ev & EV.PORTAL) audio.portal();
        if (ev & EV.FLASH) audio.flash();
        if (ev & EV.BOMB) audio.bomb();
        if (ev & EV.BLOCKED) audio.blocked();
        if (ev & EV.WIN) {
          audio.win();
          recordFinish();
          const done = state.mode === 'campaign' && state.run.maze.spec.index === 47;
          state.screen = done ? SCREEN.COMPLETE : SCREEN.WIN;
          announce('Maze escaped!');
        }
        if (ev & EV.LOSE) { audio.lose(); state.screen = SCREEN.LOSE; announce('The lantern went out.'); }
        if (state.screen !== SCREEN.PLAY) break;
      }
      audio.ambient(dt);
    }
    renderer.draw(state);
  }
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();
