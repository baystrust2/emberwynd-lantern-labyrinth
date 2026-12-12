// Maze generation and pathfinding. A maze is a grid of cells; each cell carries a wall
// bitmask (N=1, E=2, S=4, W=8). Five generators give the six worlds different textures:
// recursive backtracker (long winding corridors), Prim (many short branches), Kruskal
// (even weave), braid (loops — no dead ends, so wrong turns cost time, not a full backtrack),
// and rooms (carved halls joined by corridors). Everything here is pure: no drawing, no DOM.

import { randInt, shuffle } from './random.js';

export const N = 1, E = 2, S = 4, W = 8;
export const DIRS = [
  { bit: N, dx: 0, dy: -1, opp: S, name: 'north' },
  { bit: E, dx: 1, dy: 0, opp: W, name: 'east' },
  { bit: S, dx: 0, dy: 1, opp: N, name: 'south' },
  { bit: W, dx: -1, dy: 0, opp: E, name: 'west' },
];

export function createGrid(cols, rows) {
  return { cols, rows, walls: new Uint8Array(cols * rows).fill(15) };
}
export function idx(grid, x, y) { return y * grid.cols + x; }
export function inBounds(grid, x, y) { return x >= 0 && y >= 0 && x < grid.cols && y < grid.rows; }
export function canGo(grid, x, y, dir) {
  return inBounds(grid, x + dir.dx, y + dir.dy) && (grid.walls[idx(grid, x, y)] & dir.bit) === 0;
}
function carve(grid, x, y, dir) {
  grid.walls[idx(grid, x, y)] &= ~dir.bit;
  grid.walls[idx(grid, x + dir.dx, y + dir.dy)] &= ~dir.opp;
}

function genBacktracker(grid, random) {
  const seen = new Uint8Array(grid.cols * grid.rows);
  const stack = [{ x: 0, y: 0 }];
  seen[0] = 1;
  while (stack.length) {
    const cur = stack[stack.length - 1];
    const options = DIRS.filter((d) => inBounds(grid, cur.x + d.dx, cur.y + d.dy) && !seen[idx(grid, cur.x + d.dx, cur.y + d.dy)]);
    if (!options.length) { stack.pop(); continue; }
    const dir = options[randInt(random, options.length)];
    carve(grid, cur.x, cur.y, dir);
    seen[idx(grid, cur.x + dir.dx, cur.y + dir.dy)] = 1;
    stack.push({ x: cur.x + dir.dx, y: cur.y + dir.dy });
  }
}

function genPrim(grid, random) {
  const seen = new Uint8Array(grid.cols * grid.rows);
  const frontier = [];
  seen[0] = 1;
  const pushEdges = (x, y) => { for (const d of DIRS) if (inBounds(grid, x + d.dx, y + d.dy) && !seen[idx(grid, x + d.dx, y + d.dy)]) frontier.push({ x, y, d }); };
  pushEdges(0, 0);
  while (frontier.length) {
    const k = randInt(random, frontier.length);
    const edge = frontier.splice(k, 1)[0];
    const nx = edge.x + edge.d.dx, ny = edge.y + edge.d.dy;
    if (seen[idx(grid, nx, ny)]) continue;
    carve(grid, edge.x, edge.y, edge.d);
    seen[idx(grid, nx, ny)] = 1;
    pushEdges(nx, ny);
  }
}

function genKruskal(grid, random) {
  const parent = Array.from({ length: grid.cols * grid.rows }, (_, i) => i);
  const find = (a) => { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; };
  const edges = [];
  for (let y = 0; y < grid.rows; y += 1) for (let x = 0; x < grid.cols; x += 1) {
    if (x + 1 < grid.cols) edges.push({ x, y, d: DIRS[1] });
    if (y + 1 < grid.rows) edges.push({ x, y, d: DIRS[2] });
  }
  shuffle(random, edges);
  for (const e of edges) {
    const a = idx(grid, e.x, e.y), b = idx(grid, e.x + e.d.dx, e.y + e.d.dy);
    if (find(a) !== find(b)) { parent[find(a)] = find(b); carve(grid, e.x, e.y, e.d); }
  }
}

function genBraid(grid, random) {
  genBacktracker(grid, random);
  // Braid: open most dead ends into loops so the maze punishes hesitation, not curiosity.
  for (let y = 0; y < grid.rows; y += 1) for (let x = 0; x < grid.cols; x += 1) {
    const open = DIRS.filter((d) => canGo(grid, x, y, d)).length;
    if (open === 1 && random() < 0.85) {
      const closed = DIRS.filter((d) => inBounds(grid, x + d.dx, y + d.dy) && !canGo(grid, x, y, d));
      if (closed.length) carve(grid, x, y, closed[randInt(random, closed.length)]);
    }
  }
}

function genRooms(grid, random) {
  genPrim(grid, random);
  const halls = 4 + randInt(random, 4);
  for (let i = 0; i < halls; i += 1) {
    const w = 2 + randInt(random, 3), h = 2 + randInt(random, 3);
    const ox = randInt(random, Math.max(1, grid.cols - w)), oy = randInt(random, Math.max(1, grid.rows - h));
    for (let y = oy; y < oy + h; y += 1) for (let x = ox; x < ox + w; x += 1) {
      if (x + 1 < ox + w) carve(grid, x, y, DIRS[1]);
      if (y + 1 < oy + h) carve(grid, x, y, DIRS[2]);
    }
  }
}

const GENERATORS = { backtracker: genBacktracker, prim: genPrim, kruskal: genKruskal, braid: genBraid, rooms: genRooms };
export function generateMaze(cols, rows, genName, random) {
  const grid = createGrid(cols, rows);
  (GENERATORS[genName] || genBacktracker)(grid, random);
  return grid;
}

/** Breadth-first distances from a cell, honouring an optional blocked-cell predicate (doors). */
export function bfsDistances(grid, sx, sy, blocked = null) {
  const dist = new Int32Array(grid.cols * grid.rows).fill(-1);
  const queue = [idx(grid, sx, sy)];
  dist[queue[0]] = 0;
  for (let head = 0; head < queue.length; head += 1) {
    const cur = queue[head];
    const x = cur % grid.cols, y = Math.floor(cur / grid.cols);
    for (const d of DIRS) {
      if (!canGo(grid, x, y, d)) continue;
      const ni = idx(grid, x + d.dx, y + d.dy);
      if (dist[ni] !== -1) continue;
      if (blocked && blocked(ni)) continue;
      dist[ni] = dist[cur] + 1;
      queue.push(ni);
    }
  }
  return dist;
}

/** Shortest path (list of cell indices, start..goal) or null. Blocked cells are impassable. */
export function bfsPath(grid, sx, sy, gx, gy, blocked = null) {
  const prev = new Int32Array(grid.cols * grid.rows).fill(-2);
  const start = idx(grid, sx, sy), goal = idx(grid, gx, gy);
  prev[start] = -1;
  const queue = [start];
  for (let head = 0; head < queue.length; head += 1) {
    const cur = queue[head];
    if (cur === goal) break;
    const x = cur % grid.cols, y = Math.floor(cur / grid.cols);
    for (const d of DIRS) {
      if (!canGo(grid, x, y, d)) continue;
      const ni = idx(grid, x + d.dx, y + d.dy);
      if (prev[ni] !== -2) continue;
      if (blocked && ni !== goal && blocked(ni)) continue;
      prev[ni] = cur;
      queue.push(ni);
    }
  }
  if (prev[goal] === -2) return null;
  const path = [];
  for (let c = goal; c !== -1; c = prev[c]) path.push(c);
  return path.reverse();
}

export function deadEnds(grid) {
  const out = [];
  for (let y = 0; y < grid.rows; y += 1) for (let x = 0; x < grid.cols; x += 1) {
    if (DIRS.filter((d) => canGo(grid, x, y, d)).length === 1) out.push(idx(grid, x, y));
  }
  return out;
}
export function cellXY(grid, i) { return { x: i % grid.cols, y: Math.floor(i / grid.cols) }; }
