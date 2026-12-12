// Emberwynd — Lantern Labyrinth. Every tuning number, world, and colour lives here so the
// other modules stay about one job each. The playfield is a fixed 1280x720 logical canvas:
// a wide maze viewport on the left, a living side panel (minimap, campaign map, par times)
// on the right, and a HUD strip on top. Nothing in the rules depends on the window size.

export const FIELD = { width: 1280, height: 720 };
export const VIEW = { x: 24, y: 92, width: 856, height: 600, cell: 30 };
export const PANEL = { x: 896, y: 92, width: 360, height: 600 };
export const HUD = { x: 24, y: 16, width: 1232, height: 64 };
export const STEP = 1 / 60;
export const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/** The six worlds of the campaign: 8 mazes each, 48 in all. Each world has its own palette,
 *  its own maze generator flavour, and its own signature hazard. */
export const WORLDS = [
  { id: 'ember', name: 'Ember Hollow', gen: 'backtracker', hazard: 'spikes',
    wall: '#8a4b2a', wallTop: '#c47a3d', floor: '#2b1a12', floorAlt: '#33200f', accent: '#ffb347', glow: '#ff8c42' },
  { id: 'frost', name: 'Frostvault', gen: 'prim', hazard: 'ice',
    wall: '#3d6e8f', wallTop: '#7fb8d8', floor: '#12222e', floorAlt: '#16293a', accent: '#aee6ff', glow: '#7fd4ff' },
  { id: 'verdant', name: 'Verdant Deep', gen: 'kruskal', hazard: 'portals',
    wall: '#2f6b3a', wallTop: '#57a05a', floor: '#12240f', floorAlt: '#172e12', accent: '#b8ff9e', glow: '#7ee787' },
  { id: 'clock', name: 'Sunken Clockworks', gen: 'braid', hazard: 'gates',
    wall: '#6b5a2e', wallTop: '#a68c46', floor: '#241c0c', floorAlt: '#2c2210', accent: '#ffd76e', glow: '#ffcf5c' },
  { id: 'star', name: 'Starfall Observatory', gen: 'rooms', hazard: 'spikes',
    wall: '#4b3d7a', wallTop: '#7a68b8', floor: '#171233', floorAlt: '#1d1740', accent: '#d8c8ff', glow: '#b49aff' },
  { id: 'obsidian', name: 'Obsidian Crown', gen: 'braid', hazard: 'all',
    wall: '#3a3f4a', wallTop: '#6e7686', floor: '#101216', floorAlt: '#15181e', accent: '#ff5c7a', glow: '#ff7a93' },
];
export const MAZES_PER_WORLD = 8;
export const CAMPAIGN_MAZES = WORLDS.length * MAZES_PER_WORLD; // 48

/** Four key colours, four matching doors. A maze uses 1 key early, up to 4 in the Crown. */
export const KEY_COLORS = [
  { id: 'bronze', name: 'Bronze', color: '#d9903f' },
  { id: 'silver', name: 'Silver', color: '#cfd8e3' },
  { id: 'gold', name: 'Gold', color: '#ffd23f' },
  { id: 'crystal', name: 'Crystal', color: '#7ef0e0' },
];

/** The four ways to play. Campaign is the 48-maze journey; the others reuse the same rules. */
export const MODES = [
  { id: 'campaign', name: 'Campaign', blurb: '48 mazes · 6 worlds · stars & relics' },
  { id: 'endless', name: 'Endless Descent', blurb: 'mazes grow forever · how deep can you go?' },
  { id: 'trial', name: 'Time Trial', blurb: 'beat the par clock · ghost of your best run' },
  { id: 'daily', name: 'Daily Seed', blurb: 'one shared maze a day · same for everyone' },
];

/** Three difficulty tiers. They change fog, sentry speed, and hearts — never the maze itself. */
export const DIFFICULTIES = [
  { id: 'story', name: 'Story', hearts: 5, lantern: 4, sentrySpeed: 0.7, label: 'wide lantern, gentle sentries' },
  { id: 'standard', name: 'Standard', hearts: 3, lantern: 3, sentrySpeed: 1.0, label: 'the intended run' },
  { id: 'master', name: 'Master', hearts: 2, lantern: 2, sentrySpeed: 1.35, label: 'thin light, fast sentries' },
];

/** Power-ups the lantern keeper can carry. Each changes the route, which is the point. */
export const POWERUPS = {
  oil: { name: 'Lantern Oil', color: '#ffb347', blurb: '+2 lantern radius for 30s' },
  boots: { name: 'Swift Boots', color: '#7ee787', blurb: 'move 40% faster for 20s' },
  shield: { name: 'Ember Shield', color: '#ff7a93', blurb: 'survive one hit unharmed' },
  compass: { name: 'Star Compass', color: '#d8c8ff', blurb: 'marks the exit & next key for 25s' },
  bomb: { name: 'Cinder Bomb', color: '#ffd23f', blurb: 'press B: blast cracked walls & spikes nearby' },
};

export const SCORE = { gem: 50, star: 250, relic: 500, key: 100, door: 150, finish: 300, timeBonusPerSec: 10, stepPenalty: 1 };
export const PLAYER = { moveTime: 0.16, flashCooldown: 4, flashRadius: 3, hurtInvuln: 1.2 };
export const BEST_KEY = 'emberwynd.best.v1';
export const PROGRESS_KEY = 'emberwynd.progress.v1';

export const PALETTE = {
  backdrop: '#0d0f14', panel: '#171b24', panelEdge: '#2a3040', text: '#f2f4f8', muted: '#9aa4b5',
  good: '#7ee787', bad: '#ff7a93', gold: '#ffd23f', exit: '#5cff9d', player: '#ffe9b0',
};

/** Campaign maze spec for index 0..47: size, generator, hazards, par targets grow with depth. */
export function campaignSpec(index) {
  const world = Math.floor(index / MAZES_PER_WORLD);
  const slot = index % MAZES_PER_WORLD;
  const cols = 15 + world * 3 + slot;          // 15 .. 41 wide
  const rows = 11 + world * 2 + Math.floor(slot * 0.8); // 11 .. 29 tall
  return {
    index, world, slot, cols, rows,
    gen: WORLDS[world].gen,
    keys: Math.min(4, 1 + Math.floor(index / 12)),
    sentries: Math.min(6, Math.floor(index / 8)),
    chasers: index >= 32 ? Math.min(2, Math.floor((index - 28) / 10)) : 0,
    traps: 4 + index,
    gems: 10 + index,
    seed: 1000 + index * 7919,
    name: `${WORLDS[world].name} ${slot + 1}`,
  };
}
