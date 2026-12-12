// Drawing only: game state in, pixels out. The 1280x720 field is scaled to fit the window.
// Layout: HUD strip on top (timer, steps, score, hearts, keys — a run that is timed and
// counted, always visible), the maze viewport with a following camera on the left, and a
// side panel on the right holding the minimap that fills as you explore, the 48-maze
// campaign map, par times, your best times, and the controls. The exit is a glowing green
// portal with a flag, findable at a glance in every palette.

import { CAMPAIGN_MAZES, DIFFICULTIES, FIELD, FONT, HUD, KEY_COLORS, MAZES_PER_WORLD, MODES, PALETTE, PANEL, POWERUPS, VIEW, WORLDS } from './config.js';
import { cellXY, DIRS, idx } from './maze.js';
import { gateClosed, lanternRadius, starRating } from './world.js';

export const SCREEN = { TITLE: 'title', LEVELS: 'levels', HELP: 'help', PLAY: 'play', PAUSED: 'paused', WIN: 'win', LOSE: 'lose', COMPLETE: 'complete' };

/** Cell size for a maze: big mazes use the base 30px with a following camera; small
 *  mazes scale up so they fill the viewport instead of huddling in a corner. */
export function cellSize(maze) {
  const fit = Math.floor(Math.min(VIEW.width / maze.grid.cols, VIEW.height / maze.grid.rows));
  return Math.max(VIEW.cell, Math.min(46, fit));
}
/** Camera offset (pixels into the maze) and centring for mazes smaller than the view. */
export function cameraFor(run) {
  const cell = cellSize(run.maze);
  const mazeW = run.maze.grid.cols * cell, mazeH = run.maze.grid.rows * cell;
  const camX = Math.max(0, Math.min(mazeW - VIEW.width, run.px * cell + cell / 2 - VIEW.width / 2));
  const camY = Math.max(0, Math.min(mazeH - VIEW.height, run.py * cell + cell / 2 - VIEW.height / 2));
  return { cell, camX, camY, padX: Math.max(0, (VIEW.width - mazeW) / 2), padY: Math.max(0, (VIEW.height - mazeH) / 2) };
}

export function fmtTime(sec) {
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  return `${String(m).padStart(2, '0')}:${s < 10 ? '0' : ''}${s.toFixed(1)}`;
}

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  const view = { scale: 1, x: 0, y: 0 };
  let regions = [];
  let pulse = 0;
  let lastState = null;

  function resize() {
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(window.innerWidth * ratio);
    canvas.height = Math.round(window.innerHeight * ratio);
    view.scale = Math.min(canvas.width / FIELD.width, canvas.height / FIELD.height);
    view.x = (canvas.width - FIELD.width * view.scale) / 2;
    view.y = (canvas.height - FIELD.height * view.scale) / 2;
    // Setting canvas.width clears the bitmap: repaint the last frame so a resize
    // (or a headless viewport settling late) never leaves a blank game.
    if (lastState) drawFrame(lastState);
  }
  window.addEventListener('resize', resize);
  resize();

  function text(value, x, y, size, color, align = 'left', bold = false) {
    ctx.font = `${bold ? '700 ' : ''}${size}px ${FONT}`;
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillText(value, x, y);
  }
  function panel(x, y, w, h, fill = PALETTE.panel) {
    ctx.fillStyle = fill;
    ctx.strokeStyle = PALETTE.panelEdge;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 10);
    ctx.fill();
    ctx.stroke();
  }
  function button(x, y, w, h, label, id, opts = {}) {
    ctx.fillStyle = opts.active ? '#2e4a35' : '#222839';
    ctx.strokeStyle = opts.active ? PALETTE.good : PALETTE.panelEdge;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 8);
    ctx.fill();
    ctx.stroke();
    text(label, x + w / 2, y + h / 2, opts.size || 16, opts.active ? '#eaffea' : PALETTE.text, 'center', true);
    regions.push({ x, y, w, h, id });
  }

  function drawHud(state) {
    const run = state.run;
    panel(HUD.x, HUD.y, HUD.width, HUD.height);
    text('EMBERWYND', HUD.x + 16, HUD.y + 22, 20, PALETTE.gold, 'left', true);
    text('Lantern Labyrinth', HUD.x + 16, HUD.y + 46, 12, PALETTE.muted);
    if (!run) { text('48 mazes · 6 worlds · 4 modes', HUD.x + HUD.width - 16, HUD.y + 32, 16, PALETTE.muted, 'right'); return; }
    const spec = run.maze.spec;
    const modeName = MODES.find((m) => m.id === state.mode)?.name || '';
    text(`${spec.name}  ·  Maze ${spec.index + 1}/48`, HUD.x + 210, HUD.y + 22, 17, PALETTE.text, 'left', true);
    text(`${modeName} · ${run.difficulty.name} · par ${fmtTime(run.maze.parTime)} / ${run.maze.parSteps} steps`, HUD.x + 210, HUD.y + 46, 12, PALETTE.muted);
    const stats = [
      ['TIME', fmtTime(run.time)], ['STEPS', String(run.steps)], ['SCORE', String(run.score)],
      ['GEMS', `${run.gemsGot}/${run.maze.gemsTotal}`], ['STARS', `${run.starsGot}/3`],
    ];
    let sx = HUD.x + 560;
    for (const [label, value] of stats) {
      text(label, sx, HUD.y + 20, 11, PALETTE.muted);
      text(value, sx, HUD.y + 44, 19, PALETTE.text, 'left', true);
      sx += label === 'SCORE' ? 120 : 96;
    }
    // Hearts and held keys, top right.
    let hx = HUD.x + HUD.width - 16;
    for (let i = 0; i < run.difficulty.hearts; i += 1) {
      hx -= 26;
      text(i < run.hearts ? '♥' : '♡', hx + 10, HUD.y + 24, 22, i < run.hearts ? '#ff5c7a' : '#4a4f5c', 'center');
    }
    let kx = HUD.x + HUD.width - 16;
    for (const c of [3, 2, 1, 0]) {
      kx -= 30;
      const held = run.keysHeld.has(c);
      ctx.fillStyle = held ? KEY_COLORS[c].color : '#2c3140';
      ctx.beginPath(); ctx.arc(kx + 11, HUD.y + 48, 7, 0, Math.PI * 2); ctx.fill();
      ctx.fillRect(kx + 15, HUD.y + 46, 11, 4);
    }
    if (run.shield) text('SHIELD', HUD.x + HUD.width - 140, HUD.y + 48, 12, '#ff7a93', 'right', true);
  }

  function drawMaze(state) {
    const run = state.run;
    const m = run.maze;
    const world = WORLDS[m.spec.world];
    const { cell, camX, camY, padX, padY } = cameraFor(run);
    panel(VIEW.x - 4, VIEW.y - 4, VIEW.width + 8, VIEW.height + 8, '#0a0c10');
    ctx.save();
    ctx.beginPath();
    ctx.rect(VIEW.x, VIEW.y, VIEW.width, VIEW.height);
    ctx.clip();
    const ox = VIEW.x - camX + padX, oy = VIEW.y - camY + padY;
    const x0 = Math.max(0, Math.floor(camX / cell)), x1 = Math.min(m.grid.cols - 1, Math.ceil((camX + VIEW.width) / cell));
    const y0 = Math.max(0, Math.floor(camY / cell)), y1 = Math.min(m.grid.rows - 1, Math.ceil((camY + VIEW.height) / cell));

    for (let y = y0; y <= y1; y += 1) for (let x = x0; x <= x1; x += 1) {
      ctx.fillStyle = (x + y) % 2 === 0 ? world.floor : world.floorAlt;
      ctx.fillRect(ox + x * cell, oy + y * cell, cell, cell);
    }
    const cx = (c) => ox + cellXY(m.grid, c).x * cell + cell / 2;
    const cy = (c) => oy + cellXY(m.grid, c).y * cell + cell / 2;
    const visible = (c) => { const p = cellXY(m.grid, c); return p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1; };

    // Ice and spikes under everything else.
    for (const i of m.ice) if (visible(i.cell)) { ctx.fillStyle = 'rgba(174,230,255,0.5)'; ctx.fillRect(cx(i.cell) - cell / 2 + 2, cy(i.cell) - cell / 2 + 2, cell - 4, cell - 4); }
    for (const s of m.spikes) if (visible(s.cell)) {
      ctx.fillStyle = '#c8ccd4';
      for (let k = -1; k <= 1; k += 1) {
        ctx.beginPath();
        ctx.moveTo(cx(s.cell) + k * 8 - 4, cy(s.cell) + 8);
        ctx.lineTo(cx(s.cell) + k * 8, cy(s.cell) - 8);
        ctx.lineTo(cx(s.cell) + k * 8 + 4, cy(s.cell) + 8);
        ctx.fill();
      }
    }
    for (const p of m.portals) for (const c of [p.a, p.b]) if (visible(c)) {
      ctx.strokeStyle = '#b49aff'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(cx(c), cy(c), 10 + Math.sin(pulse * 4) * 2, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(cx(c), cy(c), 5, 0, Math.PI * 2); ctx.stroke();
    }
    for (const g of m.gems) if (!g.taken && visible(g.cell)) {
      ctx.fillStyle = '#5cc8ff';
      ctx.beginPath();
      ctx.moveTo(cx(g.cell), cy(g.cell) - 7); ctx.lineTo(cx(g.cell) + 6, cy(g.cell)); ctx.lineTo(cx(g.cell), cy(g.cell) + 7); ctx.lineTo(cx(g.cell) - 6, cy(g.cell));
      ctx.fill();
    }
    for (const s of m.stars) if (!s.taken && visible(s.cell)) text('★', cx(s.cell), cy(s.cell), 20, PALETTE.gold, 'center');
    for (const r of m.relic) if (!r.taken && visible(r.cell)) text('♛', cx(r.cell), cy(r.cell), 22, '#ffd23f', 'center');
    for (const k of m.keys) if (!k.taken && visible(k.cell)) {
      ctx.fillStyle = KEY_COLORS[k.color].color;
      ctx.beginPath(); ctx.arc(cx(k.cell) - 4, cy(k.cell), 6, 0, Math.PI * 2); ctx.fill();
      ctx.fillRect(cx(k.cell) + 1, cy(k.cell) - 2, 12, 4);
      ctx.fillRect(cx(k.cell) + 9, cy(k.cell) + 2, 3, 5);
    }
    for (const p of m.powerups) if (!p.taken && visible(p.cell)) {
      ctx.fillStyle = POWERUPS[p.kind].color;
      ctx.beginPath(); ctx.arc(cx(p.cell), cy(p.cell), 8, 0, Math.PI * 2); ctx.fill();
      text(p.kind[0].toUpperCase(), cx(p.cell), cy(p.cell) + 1, 11, '#101216', 'center', true);
    }
    for (const c of m.checkpoints) if (visible(c.cell)) {
      ctx.strokeStyle = c.lit ? PALETTE.good : '#8b93a3'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(cx(c.cell) - 6, cy(c.cell) + 9); ctx.lineTo(cx(c.cell) - 6, cy(c.cell) - 9); ctx.stroke();
      ctx.fillStyle = c.lit ? PALETTE.good : '#8b93a3';
      ctx.beginPath(); ctx.moveTo(cx(c.cell) - 6, cy(c.cell) - 9); ctx.lineTo(cx(c.cell) + 7, cy(c.cell) - 5); ctx.lineTo(cx(c.cell) - 6, cy(c.cell) - 1); ctx.fill();
    }
    // The exit: a glowing portal and a flag — the way out, marked and worth finding.
    if (visible(m.exit)) {
      const glow = 12 + Math.sin(pulse * 3) * 3;
      const grad = ctx.createRadialGradient(cx(m.exit), cy(m.exit), 2, cx(m.exit), cy(m.exit), glow + 14);
      grad.addColorStop(0, 'rgba(92,255,157,0.85)');
      grad.addColorStop(1, 'rgba(92,255,157,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(cx(m.exit) - 30, cy(m.exit) - 30, 60, 60);
      ctx.strokeStyle = PALETTE.exit; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(cx(m.exit), cy(m.exit), 11, 0, Math.PI * 2); ctx.stroke();
      text('EXIT', cx(m.exit), cy(m.exit) - 20, 11, PALETTE.exit, 'center', true);
    }
    // Cracked blocks (bombable) and timed gates.
    for (const c of m.cracked) if (!c.broken && visible(c.cell)) {
      ctx.fillStyle = '#7a5c3a';
      ctx.fillRect(cx(c.cell) - cell / 2 + 2, cy(c.cell) - cell / 2 + 2, cell - 4, cell - 4);
      ctx.strokeStyle = '#4a3822'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(cx(c.cell) - 8, cy(c.cell) - 8); ctx.lineTo(cx(c.cell) + 2, cy(c.cell)); ctx.lineTo(cx(c.cell) - 4, cy(c.cell) + 9); ctx.stroke();
    }
    for (const g of m.gates) if (visible(g.cell)) {
      const closed = gateClosed(run, g);
      ctx.strokeStyle = closed ? '#ff5c7a' : 'rgba(255,92,122,0.3)'; ctx.lineWidth = 3;
      for (let k = -1; k <= 1; k += 1) { ctx.beginPath(); ctx.moveTo(cx(g.cell) + k * 8, cy(g.cell) - 11); ctx.lineTo(cx(g.cell) + k * 8, cy(g.cell) + 11); ctx.stroke(); }
    }
    // Doors: coloured bars until their key turns.
    for (const d of m.doors) if (!d.open && visible(d.cell)) {
      ctx.fillStyle = KEY_COLORS[d.color].color;
      ctx.fillRect(cx(d.cell) - cell / 2 + 2, cy(d.cell) - cell / 2 + 2, cell - 4, cell - 4);
      ctx.fillStyle = '#101216';
      ctx.beginPath(); ctx.arc(cx(d.cell), cy(d.cell) - 2, 4, 0, Math.PI * 2); ctx.fill();
      ctx.fillRect(cx(d.cell) - 2, cy(d.cell), 4, 7);
    }
    // Walls, drawn chunky with a lit top edge so corridors read instantly.
    ctx.lineCap = 'round';
    for (let y = y0; y <= y1; y += 1) for (let x = x0; x <= x1; x += 1) {
      const w = m.grid.walls[idx(m.grid, x, y)];
      const px = ox + x * cell, py = oy + y * cell;
      ctx.strokeStyle = world.wall; ctx.lineWidth = 7;
      ctx.beginPath();
      if (w & 1) { ctx.moveTo(px, py); ctx.lineTo(px + cell, py); }
      if (w & 2) { ctx.moveTo(px + cell, py); ctx.lineTo(px + cell, py + cell); }
      if (w & 4) { ctx.moveTo(px, py + cell); ctx.lineTo(px + cell, py + cell); }
      if (w & 8) { ctx.moveTo(px, py); ctx.lineTo(px, py + cell); }
      ctx.stroke();
      ctx.strokeStyle = world.wallTop; ctx.lineWidth = 2;
      ctx.beginPath();
      if (w & 1) { ctx.moveTo(px, py - 2); ctx.lineTo(px + cell, py - 2); }
      if (w & 8) { ctx.moveTo(px - 2, py); ctx.lineTo(px - 2, py + cell); }
      ctx.stroke();
    }
    // Sentries and chasers: little wardens with one watching eye.
    const drawWarden = (cellIdx, stunned, chaser) => {
      if (!visible(cellIdx)) return;
      ctx.fillStyle = stunned > 0 ? '#5a6274' : chaser ? '#ff5c7a' : '#e5534b';
      ctx.beginPath(); ctx.arc(cx(cellIdx), cy(cellIdx), 10, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(cx(cellIdx), cy(cellIdx) - 1, 5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#101216';
      ctx.beginPath(); ctx.arc(cx(cellIdx) + Math.sin(pulse * 2) * 2, cy(cellIdx) - 1, 2.4, 0, Math.PI * 2); ctx.fill();
      if (stunned > 0) text('✦', cx(cellIdx), cy(cellIdx) - 15, 12, PALETTE.gold, 'center');
    };
    for (const s of m.sentries) drawWarden(s.cell, s.stunned, false);
    for (const c of m.chasers) drawWarden(c.cell, c.stunned, true);
    // Compass: an arrow at the keeper pointing at the exit while it lasts.
    if (run.compassT > 0) {
      const ex = cellXY(m.grid, m.exit);
      const ang = Math.atan2(ex.y - run.py, ex.x - run.px);
      const px = ox + run.px * cell + cell / 2, py = oy + run.py * cell + cell / 2;
      ctx.strokeStyle = '#d8c8ff'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + Math.cos(ang) * 26, py + Math.sin(ang) * 26); ctx.stroke();
    }
    // The keeper and the lantern.
    const px = ox + run.px * cell + cell / 2, py = oy + run.py * cell + cell / 2;
    const blink = run.invuln > 0 && Math.floor(pulse * 10) % 2 === 0;
    if (!blink) {
      ctx.fillStyle = '#ffe9b0';
      ctx.beginPath(); ctx.arc(px, py - 3, 8, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffb347';
      ctx.beginPath(); ctx.arc(px + run.face * 9, py + 5, 5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#101216';
      ctx.beginPath(); ctx.arc(px + run.face * 3, py - 4, 1.8, 0, Math.PI * 2); ctx.fill();
    }
    // Lantern light: bright near the keeper, gentle falloff — the maze stays readable.
    const lr = lanternRadius(run) * cell * 1.6;
    const grad = ctx.createRadialGradient(px, py, lr * 0.3, px, py, lr * 2.4);
    grad.addColorStop(0, 'rgba(255,190,90,0.10)');
    grad.addColorStop(0.55, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(0,0,0,0.42)');
    ctx.fillStyle = grad;
    ctx.fillRect(VIEW.x, VIEW.y, VIEW.width, VIEW.height);
    if (run.flashT > 0) {
      ctx.strokeStyle = 'rgba(255,233,176,0.8)'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(px, py, (0.35 - run.flashT) * 260, 0, Math.PI * 2); ctx.stroke();
    }
    if (run.hurtFlash > 0) { ctx.fillStyle = `rgba(255,60,80,${run.hurtFlash * 0.5})`; ctx.fillRect(VIEW.x, VIEW.y, VIEW.width, VIEW.height); }
    ctx.restore();
    if (run.messageT > 0 && run.message) {
      ctx.fillStyle = 'rgba(10,12,16,0.82)';
      ctx.beginPath(); ctx.roundRect(VIEW.x + 16, VIEW.y + VIEW.height - 52, VIEW.width - 32, 38, 8); ctx.fill();
      text(run.message, VIEW.x + VIEW.width / 2, VIEW.y + VIEW.height - 33, 16, PALETTE.text, 'center', true);
    }
  }

  function drawMinimap(state) {
    const run = state.run;
    const m = run.maze;
    const x = PANEL.x + 14, y = PANEL.y + 34, w = PANEL.width - 28, h = 156;
    text('MAP — fills as you explore', x, PANEL.y + 18, 13, PALETTE.muted, 'left', true);
    ctx.fillStyle = '#0a0c10';
    ctx.fillRect(x, y, w, h);
    const cw = w / m.grid.cols, ch = h / m.grid.rows;
    for (const cellIdx of run.explored) {
      const p = cellXY(m.grid, cellIdx);
      ctx.fillStyle = '#2c3140';
      ctx.fillRect(x + p.x * cw, y + p.y * ch, Math.max(1, cw), Math.max(1, ch));
      const wall = m.grid.walls[cellIdx];
      ctx.fillStyle = WORLDS[m.spec.world].wallTop;
      if (wall & 1) ctx.fillRect(x + p.x * cw, y + p.y * ch, cw, 1.4);
      if (wall & 2) ctx.fillRect(x + (p.x + 1) * cw - 1.4, y + p.y * ch, 1.4, ch);
      if (wall & 4) ctx.fillRect(x + p.x * cw, y + (p.y + 1) * ch - 1.4, cw, 1.4);
      if (wall & 8) ctx.fillRect(x + p.x * cw, y + p.y * ch, 1.4, ch);
    }
    const dot = (cellIdx, color, r = 3) => { const p = cellXY(m.grid, cellIdx); ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x + (p.x + 0.5) * cw, y + (p.y + 0.5) * ch, r, 0, Math.PI * 2); ctx.fill(); };
    if (run.explored.has(m.exit) || run.compassT > 0) dot(m.exit, PALETTE.exit, 4);
    for (const k of m.keys) if (!k.taken && run.explored.has(k.cell)) dot(k.cell, KEY_COLORS[k.color].color);
    for (const d of m.doors) if (!d.open && run.explored.has(d.cell)) dot(d.cell, KEY_COLORS[d.color].color, 3.5);
    dot(idx(m.grid, run.x, run.y), '#ffe9b0', 4);
    const pct = Math.round((run.explored.size / (m.grid.cols * m.grid.rows)) * 100);
    text(`Explored ${pct}% · ${m.grid.cols}×${m.grid.rows} maze`, x, y + h + 16, 12, PALETTE.muted);
  }

  function drawSidePanel(state) {
    panel(PANEL.x, PANEL.y, PANEL.width, PANEL.height);
    if (!state.run) {
      text('THE JOURNEY', PANEL.x + 16, PANEL.y + 26, 15, PALETTE.gold, 'left', true);
      const lines = ['48 mazes across 6 worlds', '4 key colours · 4 locked doors', 'spikes · ice · portals · timed gates', 'patrolling sentries & hunting chasers', 'gems, 144 star shards, 6 world relics', 'lantern flash, bombs, compass, shields', 'Campaign · Endless · Time Trial · Daily'];
      lines.forEach((l, i) => text(`• ${l}`, PANEL.x + 16, PANEL.y + 58 + i * 26, 14, PALETTE.text));
      return;
    }
    drawMinimap(state);
    const run = state.run;
    let y = PANEL.y + 224;
    text('CAMPAIGN MAP — 48 mazes', PANEL.x + 14, y, 13, PALETTE.muted, 'left', true);
    y += 12;
    for (let wIdx = 0; wIdx < WORLDS.length; wIdx += 1) {
      text(WORLDS[wIdx].name, PANEL.x + 14, y + 10, 11, WORLDS[wIdx].accent);
      for (let s = 0; s < MAZES_PER_WORLD; s += 1) {
        const i = wIdx * MAZES_PER_WORLD + s;
        const bx = PANEL.x + 150 + s * 24;
        const done = state.progress.stars[i] > 0;
        const current = run.maze.spec.index === i;
        ctx.fillStyle = done ? WORLDS[wIdx].wallTop : '#222839';
        ctx.strokeStyle = current ? PALETTE.gold : PALETTE.panelEdge;
        ctx.lineWidth = current ? 2 : 1;
        ctx.beginPath(); ctx.roundRect(bx, y, 20, 19, 4); ctx.fill(); ctx.stroke();
        if (done) text(String(state.progress.stars[i]), bx + 10, y + 10, 11, '#101216', 'center', true);
      }
      y += 23;
    }
    y += 6;
    text('PAR & YOUR BEST', PANEL.x + 14, y, 13, PALETTE.muted, 'left', true);
    y += 18;
    const best = state.best[run.maze.spec.index];
    text(`This maze par: ${fmtTime(run.maze.parTime)} · ${run.maze.parSteps} steps`, PANEL.x + 14, y, 13, PALETTE.text); y += 18;
    text(best ? `Your best: ${fmtTime(best.time)} · ${best.steps} steps · ${best.score} pts` : 'Your best: — not finished yet', PANEL.x + 14, y, 13, best ? PALETTE.good : PALETTE.muted); y += 18;
    const totalStars = state.progress.stars.reduce((a, b) => a + b, 0);
    text(`Campaign: ${state.progress.stars.filter((s) => s > 0).length}/48 mazes · ${totalStars}/144 stars`, PANEL.x + 14, y, 13, PALETTE.text); y += 22;
    text('LANTERN KIT', PANEL.x + 14, y, 13, PALETTE.muted, 'left', true); y += 18;
    const kit = [
      `Flash (Space) ${run.flashCd > 0 ? `· ${run.flashCd.toFixed(1)}s` : '· ready'} · Bombs (B): ${run.bombs}`,
      run.oilT > 0 ? `Lantern Oil: ${run.oilT.toFixed(0)}s` : 'Lantern Oil: —',
      run.bootsT > 0 ? `Swift Boots: ${run.bootsT.toFixed(0)}s` : 'Swift Boots: —',
      run.compassT > 0 ? `Star Compass: ${run.compassT.toFixed(0)}s` : 'Star Compass: —',
      run.shield ? 'Ember Shield: armed' : 'Ember Shield: —',
    ];
    kit.forEach((l) => { text(l, PANEL.x + 14, y, 13, PALETTE.text); y += 17; });
    y += 4;
    text('WASD/click move · P pause · R restart · L levels · H help', PANEL.x + 14, y, 11.5, PALETTE.muted);
  }

  function overlay(w, h) {
    const x = (FIELD.width - w) / 2, y = (FIELD.height - h) / 2;
    ctx.fillStyle = 'rgba(6,8,12,0.72)';
    ctx.fillRect(0, 0, FIELD.width, FIELD.height);
    panel(x, y, w, h, '#141926');
    return { x, y };
  }

  function drawTitle(state) {
    const { x, y } = overlay(680, 560);
    text('EMBERWYND', x + 340, y + 52, 44, PALETTE.gold, 'center', true);
    text('Lantern Labyrinth — 48 mazes · 6 worlds · 4 modes', x + 340, y + 90, 16, PALETTE.text, 'center');
    text('Carry the lantern out of every maze: find the keys, dodge the wardens,', x + 340, y + 120, 14, PALETTE.muted, 'center');
    text('beat the par clock, and watch the map fill in behind you.', x + 340, y + 140, 14, PALETTE.muted, 'center');
    let by = y + 168;
    MODES.forEach((mode, i) => {
      button(x + 90, by, 500, 44, `${mode.name} — ${mode.blurb}`, `mode:${mode.id}`, { active: state.mode === mode.id, size: 14 });
      by += 54;
    });
    by += 6;
    DIFFICULTIES.forEach((d, i) => {
      button(x + 90 + i * 170, by, 160, 38, d.name, `diff:${i}`, { active: state.difficultyIdx === i, size: 14 });
    });
    by += 52;
    text(DIFFICULTIES[state.difficultyIdx].label, x + 340, by, 13, PALETTE.muted, 'center');
    by += 22;
    button(x + 190, by, 300, 50, '▶  ENTER THE MAZE', 'start', { size: 18 });
    by += 62;
    button(x + 120, by, 200, 40, 'Level Select (L)', 'levels', { size: 14 });
    button(x + 360, by, 200, 40, 'How to Play (H)', 'help', { size: 14 });
  }

  function drawLevels(state) {
    const { x, y } = overlay(820, 580);
    text('LEVEL SELECT — 48 mazes, 6 worlds', x + 410, y + 36, 22, PALETTE.gold, 'center', true);
    let ly = y + 70;
    for (let wIdx = 0; wIdx < WORLDS.length; wIdx += 1) {
      text(WORLDS[wIdx].name, x + 30, ly + 20, 15, WORLDS[wIdx].accent, 'left', true);
      for (let s = 0; s < MAZES_PER_WORLD; s += 1) {
        const i = wIdx * MAZES_PER_WORLD + s;
        const bx = x + 240 + s * 70;
        const stars = state.progress.stars[i];
        const locked = i > 0 && state.progress.stars[i - 1] === 0 && i !== state.progress.unlocked;
        button(bx, ly, 62, 44, locked ? '🔒' : `${i + 1}${stars ? ` ★${stars}` : ''}`, `level:${i}`, { active: state.levelSel === i, size: 14 });
      }
      ly += 58;
    }
    text('Finish a maze to unlock the next. ★ = star rating (finish · par time · gems).', x + 410, ly + 16, 13, PALETTE.muted, 'center');
    button(x + 260, ly + 36, 300, 46, 'Play Selected Maze', 'playlevel', { size: 16 });
    button(x + 30, ly + 36, 160, 46, '← Back', 'back', { size: 14 });
  }

  function drawHelp(state) {
    const { x, y } = overlay(760, 560);
    text('HOW TO PLAY', x + 380, y + 38, 24, PALETTE.gold, 'center', true);
    const lines = [
      'Goal: reach the glowing EXIT portal. The run is timed and every step counted.',
      'Move with WASD / arrow keys, or click a corridor and the keeper walks there.',
      'Coloured keys open matching doors. Doors block the only way onward —',
      'the key is always hidden somewhere you can reach first.',
      'Gems score 50. Three star shards hide in dead ends. World relics score 500.',
      'Spikes and wardens cost a heart and +5 seconds, and send you back to',
      'your last lit checkpoint. Ice slides you. Portals fold the maze.',
      'Timed gates open and close — wait, or find another way round.',
      'Space: lantern flash stuns nearby wardens. B: cinder bomb blasts',
      'cracked walls and spikes. Power-ups widen the light, speed you up,',
      'shield one hit, or point a compass arrow at the exit.',
      'The side map fills in as you explore. Beat par time and gather 70%',
      'of the gems for a 3-star finish. Modes: Campaign (48 mazes),',
      'Endless Descent, Time Trial (race your best), Daily Seed.',
      'P pause · R restart · L levels · M mute · H this help.',
    ];
    lines.forEach((l, i) => text(l, x + 40, y + 78 + i * 26, 14.5, PALETTE.text));
    button(x + 280, y + 492, 200, 44, 'Back', 'back', { size: 15 });
  }

  function drawEnd(state, won) {
    const run = state.run;
    const { x, y } = overlay(620, 480);
    text(won ? '✦ MAZE ESCAPED ✦' : 'THE LANTERN GOES OUT', x + 310, y + 46, 28, won ? PALETTE.exit : '#ff5c7a', 'center', true);
    text(run.maze.spec.name, x + 310, y + 80, 16, PALETTE.muted, 'center');
    const stars = starRating(run);
    text(won ? '★'.repeat(stars) + '☆'.repeat(3 - stars) : '☆☆☆', x + 310, y + 118, 36, PALETTE.gold, 'center');
    const rows = [
      ['Time', `${fmtTime(run.time)}  (par ${fmtTime(run.maze.parTime)})`],
      ['Steps', `${run.steps}  (par ${run.maze.parSteps})`],
      ['Gems', `${run.gemsGot}/${run.maze.gemsTotal}`],
      ['Star shards', `${run.starsGot}/3`],
      ['Relic', run.relicGot ? 'recovered' : '—'],
      ['Score', String(run.score)],
    ];
    rows.forEach(([k, v], i) => {
      text(k, x + 170, y + 162 + i * 30, 16, PALETTE.muted, 'right');
      text(v, x + 190, y + 162 + i * 30, 16, PALETTE.text, 'left', true);
    });
    const by = y + 360;
    if (won && state.mode === 'campaign' && run.maze.spec.index < CAMPAIGN_MAZES - 1) button(x + 60, by, 240, 48, 'Next Maze →', 'next', { size: 16 });
    else if (won && state.mode === 'endless') button(x + 60, by, 240, 48, 'Descend Deeper ↓', 'next', { size: 16 });
    button(x + 320, by, 240, 48, won ? 'Replay Maze' : 'Try Again', 'restart', { size: 16 });
    button(x + 190, by + 60, 240, 44, 'Level Select', 'levels', { size: 15 });
  }

  function drawPaused(state) {
    const { x, y } = overlay(440, 320);
    text('PAUSED', x + 220, y + 44, 26, PALETTE.gold, 'center', true);
    text(`${state.run.maze.spec.name} · ${fmtTime(state.run.time)} · ${state.run.steps} steps`, x + 220, y + 78, 14, PALETTE.muted, 'center');
    button(x + 90, y + 104, 260, 46, 'Resume (P)', 'resume', { size: 16 });
    button(x + 90, y + 162, 260, 46, 'Restart Maze (R)', 'restart', { size: 16 });
    button(x + 90, y + 220, 260, 46, 'Level Select (L)', 'levels', { size: 16 });
  }

  function drawComplete(state) {
    const { x, y } = overlay(640, 420);
    text('♛ THE OBSIDIAN CROWN IS YOURS ♛', x + 320, y + 52, 24, PALETTE.gold, 'center', true);
    const totalStars = state.progress.stars.reduce((a, b) => a + b, 0);
    const lines = [
      'All 48 mazes escaped. The lantern never went out.',
      `Total stars: ${totalStars}/144`,
      `Relics recovered: ${state.progress.relics}/6`,
      'Chase the remaining stars, or descend into Endless mode.',
    ];
    lines.forEach((l, i) => text(l, x + 320, y + 104 + i * 32, 16, PALETTE.text, 'center'));
    button(x + 90, y + 260, 220, 48, 'Endless Descent', 'endless', { size: 15 });
    button(x + 330, y + 260, 220, 48, 'Level Select', 'levels', { size: 15 });
  }

  function drawFrame(state) {
      pulse += 1 / 60;
      regions = [];
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = PALETTE.backdrop;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(view.scale, 0, 0, view.scale, view.x, view.y);
      drawHud(state);
      if (state.run) drawMaze(state);
      else { panel(VIEW.x - 4, VIEW.y - 4, VIEW.width + 8, VIEW.height + 8, '#0a0c10'); }
      drawSidePanel(state);
      if (state.screen === SCREEN.TITLE) drawTitle(state);
      else if (state.screen === SCREEN.LEVELS) drawLevels(state);
      else if (state.screen === SCREEN.HELP) drawHelp(state);
      else if (state.screen === SCREEN.PAUSED) drawPaused(state);
      else if (state.screen === SCREEN.WIN) drawEnd(state, true);
      else if (state.screen === SCREEN.LOSE) drawEnd(state, false);
      else if (state.screen === SCREEN.COMPLETE) drawComplete(state);
      if (state.muted) text('MUTED (M)', FIELD.width - 24, FIELD.height - 14, 12, PALETTE.muted, 'right');
  }

  return {
    draw(state) {
      lastState = state;
      drawFrame(state);
    },
    hit(x, y) {
      for (let i = regions.length - 1; i >= 0; i -= 1) {
        const r = regions[i];
        if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return r.id;
      }
      return null;
    },
    viewToCell(state, x, y) {
      if (!state.run) return null;
      const { cell, camX, camY, padX, padY } = cameraFor(state.run);
      if (x < VIEW.x || x > VIEW.x + VIEW.width || y < VIEW.y || y > VIEW.y + VIEW.height) return null;
      return { x: Math.floor((x - VIEW.x + camX - padX) / cell), y: Math.floor((y - VIEW.y + camY - padY) / cell) };
    },
  };
}
