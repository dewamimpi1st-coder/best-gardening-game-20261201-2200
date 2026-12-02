// Sunny Patch Garden — a cozy gardening game for make.fun.
// Static, offline, no network: one canvas garden, DOM HUD / toolbar / sidebar.
// Play: pick a tool or a seed, click a plot. Water daily, harvest ripe crops,
// sell them at the market, buy more seeds. Four seasons, weather, weeds, quests.
//
// Written from scratch in this builder session for the
// best-gardening-game-20261201-2200 bounty.
'use strict';

const $ = (id) => document.getElementById(id);
const canvas = $('game');
const ctx = canvas.getContext('2d');

// --------------------------------------------------------------- data
const CROPS = {
  tomato:     { name: 'Tomato',     seed: 5, sell: 12, days: 3, color: '#e23b2e', leaf: '#2e7d32' },
  carrot:     { name: 'Carrot',     seed: 4, sell: 9,  days: 2, color: '#f07f13', leaf: '#3f9142' },
  pumpkin:    { name: 'Pumpkin',    seed: 6, sell: 20, days: 4, color: '#ef8f1a', leaf: '#2e7d32' },
  sunflower:  { name: 'Sunflower',  seed: 5, sell: 11, days: 2, color: '#f5c518', leaf: '#3d8b40' },
  strawberry: { name: 'Strawberry', seed: 7, sell: 16, days: 3, color: '#e8355f', leaf: '#2e7d32' },
};
const CROP_KEYS = Object.keys(CROPS);
const SEASONS = [
  { name: 'Spring', color: '#7fb069', note: 'Spring — everything grows at full speed.' },
  { name: 'Summer', color: '#f2a541', note: 'Summer — hot sun. Keep every plot watered!' },
  { name: 'Autumn', color: '#c96f2e', note: 'Autumn — crisp air. Harvest before the cold.' },
  { name: 'Winter', color: '#7fa8c9', note: 'Winter — cold soil. Plants grow half as fast.' },
];
const WEATHERS = {
  sunny:  { label: 'Sunny',  icon: '☀️' },
  cloudy: { label: 'Cloudy', icon: '☁️' },
  rainy:  { label: 'Rainy',  icon: '🌧️' },
};
const CAN_MAX = 10;
const DAYS_PER_SEASON = 10;
const QUESTS = [
  { id: 'plant', text: 'Plant your first seed', target: 1, reward: 10 },
  { id: 'harvest', text: 'Harvest 5 crops', target: 5, reward: 25 },
  { id: 'earn', text: 'Earn 150 coins in total', target: 150, reward: 50 },
];

// Garden geometry (canvas is 880 x 330).
const PLOT_W = 132, PLOT_H = 100, PLOT_GAP = 12;
const PLOT_X0 = 16, PLOT_Y0 = 56;
const COLS = 6, ROWS = 2;
const plotXY = (i) => ({
  x: PLOT_X0 + (i % COLS) * (PLOT_W + PLOT_GAP),
  y: PLOT_Y0 + Math.floor(i / COLS) * (PLOT_H + 12),
  w: PLOT_W, h: PLOT_H,
});
const POND = { x: 16, y: 288, w: 300, h: 34 };

// --------------------------------------------------------------- rng (seedable for screenshots)
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot') || '';
const TEST = params.get('test') === '1';
let rng = mulberry32(Number(params.get('seed') || (Date.now() % 2147483647)));

// --------------------------------------------------------------- state
function freshState() {
  return {
    coins: 40, earned: 0, harvested: 0, planted: 0,
    day: 1, weather: 'sunny', water: CAN_MAX,
    tool: 'water',
    seeds: { tomato: 3, carrot: 3, pumpkin: 1, sunflower: 2, strawberry: 2 },
    harvest: { tomato: 0, carrot: 0, pumpkin: 0, sunflower: 0, strawberry: 0 },
    plots: Array.from({ length: COLS * ROWS }, () => ({ crop: null, stage: 0, growth: 0, watered: false, weed: false })),
    questIdx: 0, questProg: 0,
    log: 'Welcome to Sunny Patch! Pick a seed, then click an empty plot to plant it.',
    won: false,
  };
}
let S = freshState();

function seasonIdx() { return Math.floor((S.day - 1) / DAYS_PER_SEASON) % 4; }
function dayInSeason() { return ((S.day - 1) % DAYS_PER_SEASON) + 1; }
function year() { return Math.floor((S.day - 1) / (DAYS_PER_SEASON * 4)) + 1; }

// --------------------------------------------------------------- persistence (best effort)
const SAVE_KEY = 'sunny-patch-garden-save-v1';
function save() {
  if (SHOT || TEST) return;
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(S)); } catch { /* private mode etc. */ }
}
function load() {
  if (SHOT || TEST) return;
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return;
    const d = JSON.parse(raw);
    if (d && Array.isArray(d.plots) && d.plots.length === COLS * ROWS) S = Object.assign(freshState(), d);
  } catch { /* corrupted save: start fresh */ }
}

// --------------------------------------------------------------- helpers
function log(msg) { S.log = msg; $('log').textContent = msg; }
function plotAt(px, py) {
  for (let i = 0; i < S.plots.length; i++) {
    const r = plotXY(i);
    if (px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h) return i;
  }
  return -1;
}
function inPond(px, py) { return px >= POND.x && px <= POND.x + POND.w && py >= POND.y && py <= POND.y + POND.h; }
function sellValue() {
  return CROP_KEYS.reduce((n, k) => n + S.harvest[k] * CROPS[k].sell, 0);
}
function addCoins(n) { S.coins += n; S.earned += n; if (S.coins >= 500 && !S.won) { S.won = true; showBanner(); } }
function checkQuest() {
  const q = QUESTS[S.questIdx];
  if (!q) return;
  const prog = q.id === 'plant' ? S.planted : q.id === 'harvest' ? S.harvested : S.earned;
  S.questProg = Math.min(prog, q.target);
  if (prog >= q.target) {
    S.coins += q.reward;
    log(`Quest complete: “${q.text}” — earned ${q.reward} bonus coins!`);
    S.questIdx++;
    S.questProg = 0;
  }
}
function showBanner() {
  const b = $('banner');
  b.innerHTML = '🌻 Master Gardener! 🌻<small>You reached 500 coins — your garden is legendary.</small>';
  b.hidden = false;
  confettiBurst();
  setTimeout(() => { b.hidden = true; }, 6000);
}

// --------------------------------------------------------------- actions
function plantAt(i, crop) {
  const p = S.plots[i];
  if (p.crop || p.weed) return 'That plot is not empty.';
  if (S.seeds[crop] <= 0) return `No ${CROPS[crop].name.toLowerCase()} seeds left — buy more at the market.`;
  S.seeds[crop]--;
  p.crop = crop; p.stage = 0; p.growth = 0; p.watered = false;
  S.planted++;
  checkQuest();
  log(`Planted a ${CROPS[crop].name.toLowerCase()} seed in plot ${bedName(i)}. Water it so it can grow!`);
  save();
  return null;
}
function waterAt(i) {
  const p = S.plots[i];
  if (!p.crop) return 'Nothing planted here to water.';
  if (p.watered) return 'This plot is already watered today.';
  if (S.water <= 0) return 'The can is empty — click the pond (or Refill) to fill it.';
  S.water--;
  p.watered = true;
  spawnDroplets(plotXY(i));
  log(`Watered the ${CROPS[p.crop].name.toLowerCase()} in plot ${bedName(i)}.`);
  save();
  return null;
}
function hoeAt(i) {
  const p = S.plots[i];
  if (p.weed) { p.weed = false; log(`Cleared the weed from plot ${bedName(i)}.`); save(); return null; }
  if (p.crop) {
    const name = CROPS[p.crop].name.toLowerCase();
    p.crop = null; p.stage = 0; p.growth = 0; p.watered = false;
    log(`Pulled up the ${name} in plot ${bedName(i)}.`);
    save(); return null;
  }
  return 'Nothing to hoe here.';
}
function harvestAt(i) {
  const p = S.plots[i];
  if (!p.crop) return 'Nothing planted here.';
  if (p.stage < 4) return `The ${CROPS[p.crop].name.toLowerCase()} is not ripe yet — wait for it to grow.`;
  const crop = p.crop;
  S.harvest[crop]++;
  S.harvested++;
  p.crop = null; p.stage = 0; p.growth = 0; p.watered = false;
  spawnSparkles(plotXY(i));
  checkQuest();
  log(`Harvested a ${CROPS[crop].name.toLowerCase()}! It is in your harvest basket — sell it at the market.`);
  save();
  return null;
}
function bedName(i) {
  return (Math.floor(i / COLS) === 0 ? 'A' : 'B') + ((i % COLS) + 1);
}
function refillCan() {
  if (S.water >= CAN_MAX) { log('The can is already full.'); return; }
  S.water = CAN_MAX;
  log('Refilled the watering can at the pond.');
  save();
}
function buySeed(crop) {
  const c = CROPS[crop];
  if (S.coins < c.seed) { log(`Not enough coins for ${c.name.toLowerCase()} seeds (${c.seed} coins each).`); return; }
  S.coins -= c.seed;
  S.seeds[crop]++;
  log(`Bought a ${c.name.toLowerCase()} seed for ${c.seed} coins.`);
  save();
}
function sellAll() {
  const v = sellValue();
  if (v <= 0) { log('Nothing to sell yet — harvest a ripe crop first.'); return; }
  const count = CROP_KEYS.reduce((n, k) => n + S.harvest[k], 0);
  CROP_KEYS.forEach((k) => { S.harvest[k] = 0; });
  addCoins(v);
  log(`Sold ${count} crop${count === 1 ? '' : 's'} at the market for ${v} coins!`);
  save();
}
function rollWeather() {
  const r = rng();
  S.weather = r < 0.55 ? 'sunny' : r < 0.8 ? 'cloudy' : 'rainy';
  if (S.weather === 'rainy') S.plots.forEach((p) => { if (p.crop) p.watered = true; });
}
function nextDay() {
  // Growth: a watered plant advances toward ripe — 4 growth points, spread
  // over the crop's days to ripen (tomato 3 days, pumpkin 4, ...).
  // Winter: cold soil, only half the days count.
  const winter = seasonIdx() === 3;
  S.plots.forEach((p) => {
    if (!p.crop || p.stage >= 4) return;
    if (p.watered && (!winter || rng() < 0.5)) {
      p.growth = Math.min(4, p.growth + 4 / CROPS[p.crop].days);
      p.stage = Math.min(4, Math.floor(p.growth));
    }
    p.watered = false;
  });
  // Weeds sprout on empty plots.
  S.plots.forEach((p) => {
    if (!p.crop && !p.weed && rng() < 0.12) p.weed = true;
  });
  S.day++;
  rollWeather();
  const w = WEATHERS[S.weather];
  log(`Day ${S.day} — ${SEASONS[seasonIdx()].name}, ${w.label.toLowerCase()}${S.weather === 'rainy' ? ' (the rain watered every plot!)' : ''}.`);
  save();
}

// --------------------------------------------------------------- particles & ambient life
let droplets = [];   // {x,y,vy}
let sparkles = [];   // {x,y,life}
let confetti = [];   // {x,y,vx,vy,c,life}
let clouds = [ { x: 60, y: 22, s: 1 }, { x: 420, y: 14, s: 0.7 }, { x: 700, y: 30, s: 0.85 } ];
let butterflies = [ { x: 200, y: 90, ph: 0, c: '#f5a3c0' }, { x: 600, y: 70, ph: 2, c: '#a3c8f5' } ];
let mouse = { x: 440, y: 140, inside: false };
let demoCursor = false;

function spawnDroplets(r) {
  for (let i = 0; i < 14; i++) {
    droplets.push({ x: r.x + r.w / 2 + (rng() - 0.5) * 60, y: r.y + 6, vy: 1.6 + rng() * 1.6, life: 1 });
  }
}
function spawnSparkles(r) {
  for (let i = 0; i < 10; i++) {
    sparkles.push({ x: r.x + 14 + rng() * (r.w - 28), y: r.y + 10 + rng() * (r.h - 24), life: 1 });
  }
}
function confettiBurst() {
  for (let i = 0; i < 90; i++) {
    confetti.push({ x: 440 + (rng() - 0.5) * 300, y: 40 + rng() * 60, vx: (rng() - 0.5) * 2.4, vy: 1 + rng() * 2, c: ['#e23b2e', '#f5c518', '#2e7d32', '#4aa3df', '#e8355f'][i % 5], life: 1 });
  }
}

function skyGradient(t) {
  const si = seasonIdx();
  const top = ['#aee3f7', '#8fd4f5', '#f7cf9a', '#b9cfe0'][si];
  const bot = ['#eaf7e0', '#fdf3cf', '#f2e3c8', '#e8eef2'][si];
  const g = ctx.createLinearGradient(0, 0, 0, 330);
  g.addColorStop(0, top); g.addColorStop(1, bot);
  return g;
}
function drawCloud(x, y, s) {
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.beginPath();
  ctx.ellipse(x, y, 34 * s, 14 * s, 0, 0, Math.PI * 2);
  ctx.ellipse(x - 22 * s, y + 4 * s, 20 * s, 10 * s, 0, 0, Math.PI * 2);
  ctx.ellipse(x + 24 * s, y + 4 * s, 22 * s, 11 * s, 0, 0, Math.PI * 2);
  ctx.fill();
}
function drawSun(t) {
  const x = 800, y = 30;
  ctx.fillStyle = '#ffd94d';
  ctx.beginPath(); ctx.arc(x, y, 20, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(255,217,77,0.7)'; ctx.lineWidth = 3;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + t * 0.0002;
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(a) * 26, y + Math.sin(a) * 26);
    ctx.lineTo(x + Math.cos(a) * 34, y + Math.sin(a) * 34);
    ctx.stroke();
  }
}
function drawButterfly(b, t) {
  const x = b.x + Math.sin(t * 0.001 + b.ph) * 26;
  const y = b.y + Math.cos(t * 0.0016 + b.ph) * 10;
  const flap = Math.sin(t * 0.02 + b.ph) * 0.7;
  ctx.fillStyle = b.c;
  ctx.save(); ctx.translate(x, y); ctx.rotate(flap * 0.2);
  ctx.beginPath(); ctx.ellipse(-4, -3, 6, 4.5, -0.5 - flap * 0.4, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(4, -3, 6, 4.5, 0.5 + flap * 0.4, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(-3, 4, 5, 3.5, 0.4, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(3, 4, 5, 3.5, -0.4, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#3d2f1d'; ctx.fillRect(-1, -5, 2, 10);
  ctx.restore();
}

// --------------------------------------------------------------- plants
function drawPlant(r, p, t) {
  const cx = r.x + r.w / 2, base = r.y + r.h - 16;
  const c = CROPS[p.crop];
  const sway = Math.sin(t * 0.0012 + r.x) * 1.5;
  if (p.stage === 0) {
    // Seeds: a fresh mound with three seed dots.
    ctx.fillStyle = '#6b4a26';
    ctx.beginPath(); ctx.ellipse(cx, base - 2, 12, 5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#3d2f1d';
    [[-5, -4], [2, -6], [7, -3]].forEach(([dx, dy]) => { ctx.beginPath(); ctx.arc(cx + dx, base + dy, 1.8, 0, Math.PI * 2); ctx.fill(); });
    return;
  }
  const h = [0, 16, 30, 44, 48][p.stage];
  const top = base - h;
  // Stem.
  ctx.strokeStyle = c.leaf; ctx.lineWidth = 3; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(cx, base); ctx.quadraticCurveTo(cx + sway, base - h * 0.6, cx + sway, top); ctx.stroke();
  // Leaves.
  ctx.fillStyle = c.leaf;
  const leaf = (lx, ly, ang, s) => {
    ctx.save(); ctx.translate(lx, ly); ctx.rotate(ang); ctx.scale(s, s * 0.55);
    ctx.beginPath(); ctx.arc(0, 0, 9, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  };
  leaf(cx - 9, base - h * 0.45, -0.7, 1);
  leaf(cx + 9, base - h * 0.6, 0.7, 1);
  if (p.stage >= 2) leaf(cx - 7, base - h * 0.8, -0.5, 0.85);
  if (p.stage >= 3) leaf(cx + 7, base - h * 0.85, 0.5, 0.85);
  // Crop-specific fruit / flower.
  if (p.crop === 'tomato') {
    if (p.stage === 3) { ctx.fillStyle = '#7fae4d'; [[-6, -2], [5, -6]].forEach(([dx, dy]) => { ctx.beginPath(); ctx.arc(cx + sway + dx, top + 6 + dy, 3.4, 0, Math.PI * 2); ctx.fill(); }); }
    if (p.stage === 4) {
      ctx.fillStyle = '#e23b2e';
      [[-10, 4], [8, -2], [0, 8]].forEach(([dx, dy]) => { ctx.beginPath(); ctx.arc(cx + sway + dx, top + 10 + dy, 6.5, 0, Math.PI * 2); ctx.fill(); });
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.beginPath(); ctx.arc(cx + sway - 12, top + 11, 2, 0, Math.PI * 2); ctx.fill();
    }
  } else if (p.crop === 'carrot') {
    ctx.strokeStyle = c.leaf; ctx.lineWidth = 2;
    for (let i = -2; i <= 2; i++) {
      ctx.beginPath(); ctx.moveTo(cx, top + 4);
      ctx.quadraticCurveTo(cx + i * 5 + sway, top - 8, cx + i * 6 + sway, top - 12 - Math.abs(i)); ctx.stroke();
    }
    if (p.stage >= 3) {
      ctx.fillStyle = '#f07f13';
      ctx.beginPath(); ctx.ellipse(cx, base - 4, 7, 5, 0, 0, Math.PI * 2); ctx.fill();
    }
    if (p.stage === 4) { ctx.fillStyle = '#f07f13'; ctx.beginPath(); ctx.ellipse(cx, base - 5, 10, 7, 0, 0, Math.PI * 2); ctx.fill(); }
  } else if (p.crop === 'pumpkin') {
    if (p.stage === 3) { ctx.fillStyle = '#8fae4d'; ctx.beginPath(); ctx.arc(cx + sway, top + 12, 5, 0, Math.PI * 2); ctx.fill(); }
    if (p.stage === 4) {
      ctx.fillStyle = '#ef8f1a';
      ctx.beginPath(); ctx.ellipse(cx + sway, base - 8, 17, 12, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#d97a0d'; ctx.lineWidth = 1.5;
      [-8, 0, 8].forEach((dx) => { ctx.beginPath(); ctx.moveTo(cx + sway + dx, base - 19); ctx.quadraticCurveTo(cx + sway + dx, base - 8, cx + sway + dx, base + 3); ctx.stroke(); });
    }
  } else if (p.crop === 'sunflower') {
    const fx = cx + sway, fy = top + 2;
    ctx.fillStyle = '#f5c518';
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      ctx.save(); ctx.translate(fx, fy); ctx.rotate(a);
      ctx.beginPath(); ctx.ellipse(0, -11, 4, 8, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    }
    ctx.fillStyle = '#6b4a26'; ctx.beginPath(); ctx.arc(fx, fy, 8, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#3d2f1d';
    [[-3, -2], [2, 1], [-1, 3]].forEach(([dx, dy]) => { ctx.beginPath(); ctx.arc(fx + dx, fy + dy, 1.2, 0, Math.PI * 2); ctx.fill(); });
  } else if (p.crop === 'strawberry') {
    if (p.stage === 3) { ctx.fillStyle = '#fff'; [[-6, 2], [5, -3]].forEach(([dx, dy]) => { ctx.beginPath(); ctx.arc(cx + sway + dx, top + 8 + dy, 3, 0, Math.PI * 2); ctx.fill(); }); }
    if (p.stage === 4) {
      ctx.fillStyle = '#e8355f';
      [[-9, 6], [7, 2], [0, 10]].forEach(([dx, dy]) => {
        ctx.beginPath(); ctx.moveTo(cx + sway + dx, top + 8 + dy - 5);
        ctx.quadraticCurveTo(cx + sway + dx - 5, top + 8 + dy + 3, cx + sway + dx, top + 8 + dy + 6);
        ctx.quadraticCurveTo(cx + sway + dx + 5, top + 8 + dy + 3, cx + sway + dx, top + 8 + dy - 5);
        ctx.fill();
      });
    }
  }
  // Ripe glow + sparkle.
  if (p.stage === 4) {
    const tw = 0.5 + Math.sin(t * 0.006 + r.x) * 0.5;
    ctx.strokeStyle = `rgba(245,197,24,${0.35 + tw * 0.45})`; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.ellipse(cx, base - 22, 30, 26, 0, 0, Math.PI * 2); ctx.stroke();
  }
}
function drawWeed(r, t) {
  const cx = r.x + r.w / 2, base = r.y + r.h - 16;
  ctx.strokeStyle = '#4a7c2f'; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
  for (let i = -2; i <= 2; i++) {
    ctx.beginPath(); ctx.moveTo(cx, base);
    ctx.quadraticCurveTo(cx + i * 7, base - 18, cx + i * 9, base - 30 - Math.abs(i) * 2); ctx.stroke();
  }
  ctx.fillStyle = '#c0392b'; ctx.font = 'bold 15px sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('!', cx + 26, base - 26);
}
function drawPlot(i, t) {
  const r = plotXY(i);
  const p = S.plots[i];
  // Soil.
  ctx.fillStyle = p.watered ? '#5a3d24' : '#a9804f';
  ctx.beginPath(); ctx.roundRect(r.x, r.y, r.w, r.h, 12); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.18)'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.roundRect(r.x + 1, r.y + 1, r.w - 2, r.h - 2, 11); ctx.stroke();
  // Furrows.
  ctx.strokeStyle = p.watered ? 'rgba(0,0,0,0.25)' : 'rgba(0,0,0,0.12)';
  ctx.lineWidth = 2;
  [0.3, 0.55, 0.8].forEach((f) => {
    ctx.beginPath(); ctx.moveTo(r.x + 10, r.y + r.h * f); ctx.lineTo(r.x + r.w - 10, r.y + r.h * f); ctx.stroke();
  });
  // Hover highlight.
  if (mouse.inside && plotAt(mouse.x, mouse.y) === i) {
    ctx.strokeStyle = 'rgba(46,107,52,0.85)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.roundRect(r.x - 2, r.y - 2, r.w + 4, r.h + 4, 14); ctx.stroke();
  }
  if (p.weed) drawWeed(r, t);
  else if (p.crop) drawPlant(r, p, t);
  // Stage label + water drop when thirsty.
  ctx.fillStyle = 'rgba(61,47,29,0.85)'; ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'left';
  const label = p.crop
    ? `${CROPS[p.crop].name} · ${['seed', 'sprout', 'growing', 'mature', 'RIPE!'][p.stage]}`
    : p.weed ? 'Weed — hoe it!' : 'Empty plot';
  ctx.fillText(label, r.x + 8, r.y + 15);
  if (p.crop && !p.watered && p.stage < 4) {
    ctx.fillStyle = '#4aa3df'; ctx.font = '13px sans-serif'; ctx.textAlign = 'right';
    ctx.fillText('💧', r.x + r.w - 8, r.y + 16);
  }
}
function drawPond(t) {
  ctx.fillStyle = '#4aa3df';
  ctx.beginPath(); ctx.roundRect(POND.x, POND.y, POND.w, POND.h, 17); ctx.fill();
  ctx.fillStyle = '#7cc4ec';
  ctx.beginPath(); ctx.roundRect(POND.x + 4, POND.y + 3, POND.w - 8, 12, 8); ctx.fill();
  // Lily pads (low, so they never cover the pond's label).
  ctx.fillStyle = '#2e7d32';
  [[60, 26], [150, 24], [230, 26]].forEach(([dx, dy]) => {
    ctx.beginPath(); ctx.ellipse(POND.x + dx, POND.y + dy, 11, 4.5, 0, 0, Math.PI * 2); ctx.fill();
  });
  ctx.fillStyle = '#fff'; ctx.font = 'bold 12px sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('🌊 Pond — click to refill the can', POND.x + POND.w / 2, POND.y + 13);
  // Ripple.
  const rx = POND.x + 40 + ((t * 0.02) % 220);
  ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.ellipse(rx, POND.y + 24, 12, 3, 0, 0, Math.PI * 2); ctx.stroke();
}
function drawScarecrow(t) {
  const x = 760, y = 284;
  ctx.strokeStyle = '#6b4a26'; ctx.lineWidth = 4; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + 30); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x - 22, y + 10); ctx.lineTo(x + 22, y + 10); ctx.stroke();
  // Shirt + head.
  ctx.fillStyle = '#c96f2e'; ctx.beginPath(); ctx.roundRect(x - 18, y + 2, 36, 18, 5); ctx.fill();
  ctx.fillStyle = '#f2d8a7'; ctx.beginPath(); ctx.arc(x, y - 6, 10, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#f5c518'; ctx.beginPath(); ctx.ellipse(x, y - 13, 16, 5, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#3d2f1d';
  ctx.beginPath(); ctx.arc(x - 4, y - 7, 1.4, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(x + 4, y - 7, 1.4, 0, Math.PI * 2); ctx.fill();
  // Hat brim wave.
  ctx.fillStyle = 'rgba(61,47,29,0.8)'; ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('Scarecrow Sam', x, y + 38);
}
function drawToolCursor(t) {
  if (!mouse.inside && !demoCursor) return;
  const { x, y } = mouse;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.25)'; ctx.shadowBlur = 4; ctx.shadowOffsetY = 2;
  if (S.tool === 'water') {
    // Watering can in hand.
    ctx.fillStyle = '#3f8fd2';
    ctx.beginPath(); ctx.roundRect(x - 16, y - 10, 30, 20, 6); ctx.fill();
    ctx.fillStyle = '#2b7fc4';
    ctx.beginPath(); ctx.moveTo(x + 12, y - 4); ctx.lineTo(x + 30, y + 6); ctx.lineTo(x + 26, y + 10); ctx.lineTo(x + 10, y + 4); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#2b6ea8'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(x - 16, y - 2, 9, Math.PI * 0.5, Math.PI * 1.5); ctx.stroke();
    ctx.fillStyle = '#ffd94d'; ctx.beginPath(); ctx.arc(x - 2, y, 3, 0, Math.PI * 2); ctx.fill();
  } else if (S.tool === 'hoe') {
    ctx.strokeStyle = '#6b4a26'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x - 12, y + 12); ctx.lineTo(x + 10, y - 10); ctx.stroke();
    ctx.fillStyle = '#9aa0a6';
    ctx.beginPath(); ctx.moveTo(x + 8, y - 14); ctx.lineTo(x + 20, y - 6); ctx.lineTo(x + 12, y - 2); ctx.lineTo(x + 4, y - 8); ctx.closePath(); ctx.fill();
  } else if (S.tool === 'basket') {
    ctx.fillStyle = '#b98a4e';
    ctx.beginPath(); ctx.moveTo(x - 16, y - 2); ctx.lineTo(x + 16, y - 2); ctx.lineTo(x + 12, y + 12); ctx.lineTo(x - 12, y + 12); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#8a6a3a'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(x, y - 2, 12, Math.PI, 0); ctx.stroke();
    ctx.fillStyle = '#e23b2e'; ctx.beginPath(); ctx.arc(x - 6, y - 4, 4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#f07f13'; ctx.beginPath(); ctx.arc(x + 5, y - 4, 4, 0, Math.PI * 2); ctx.fill();
  } else if (S.tool.startsWith('seed-')) {
    const c = CROPS[S.tool.slice(5)];
    ctx.fillStyle = '#fff8e6'; ctx.strokeStyle = '#d9b96a'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(x - 12, y - 14, 24, 28, 4); ctx.fill(); ctx.stroke();
    ctx.fillStyle = c.color; ctx.beginPath(); ctx.arc(x, y - 2, 7, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#3d2f1d'; ctx.font = 'bold 8px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('SEED', x, y + 10);
  }
  ctx.restore();
}
function drawParticles(dt) {
  // Droplets fall from the can while watering (shot mode keeps them coming).
  if (SHOT === 'watering' && S.tool === 'water') {
    if (rng() < 0.9) droplets.push({ x: mouse.x + 28 + (rng() - 0.5) * 8, y: mouse.y + 10, vy: 1.2 + rng() * 0.9, life: 1 });
  }
  droplets = droplets.filter((d) => d.life > 0);
  ctx.fillStyle = '#2b7fc4';
  droplets.forEach((d) => {
    d.y += d.vy * dt; d.life -= 0.012 * dt;
    ctx.globalAlpha = Math.max(0, d.life);
    ctx.beginPath(); ctx.arc(d.x, d.y, 3, 0, Math.PI * 2); ctx.fill();
  });
  ctx.globalAlpha = 1;
  sparkles = sparkles.filter((s) => s.life > 0);
  sparkles.forEach((s) => {
    s.life -= 0.015 * dt;
    ctx.globalAlpha = Math.max(0, s.life);
    ctx.fillStyle = '#ffd94d';
    ctx.beginPath(); ctx.arc(s.x, s.y, 2.5, 0, Math.PI * 2); ctx.fill();
  });
  ctx.globalAlpha = 1;
  confetti = confetti.filter((c) => c.life > 0 && c.y < 330);
  confetti.forEach((c) => {
    c.x += c.vx; c.y += c.vy; c.life -= 0.004 * dt;
    ctx.globalAlpha = Math.max(0, c.life);
    ctx.fillStyle = c.c; ctx.fillRect(c.x, c.y, 5, 3);
  });
  ctx.globalAlpha = 1;
}
function drawRain(t) {
  if (S.weather !== 'rainy') return;
  ctx.strokeStyle = 'rgba(74,163,223,0.55)'; ctx.lineWidth = 1.5;
  for (let i = 0; i < 40; i++) {
    const x = ((i * 67 + t * 0.35) % 900) - 10;
    const y = ((i * 53 + t * 0.9) % 340) - 10;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 4, y + 14); ctx.stroke();
  }
}
function drawSnow(t) {
  if (seasonIdx() !== 3) return;
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  for (let i = 0; i < 36; i++) {
    const x = (i * 97 + t * 0.03) % 880;
    const y = (i * 61 + t * 0.12) % 330;
    ctx.beginPath(); ctx.arc(x, y, 2, 0, Math.PI * 2); ctx.fill();
  }
}
function draw(t) {
  ctx.clearRect(0, 0, 880, 330);
  ctx.fillStyle = skyGradient(t); ctx.fillRect(0, 0, 880, 330);
  drawSun(t);
  clouds.forEach((c) => {
    const x = ((c.x + t * 0.008) % 980) - 50;
    drawCloud(x, c.y, c.s);
  });
  butterflies.forEach((b) => drawButterfly(b, t));
  // Ground.
  ctx.fillStyle = seasonIdx() === 3 ? '#e8eef2' : '#8fce6e';
  ctx.fillRect(0, 44, 880, 286);
  ctx.fillStyle = seasonIdx() === 3 ? '#dfe9ef' : '#7cc25e';
  ctx.fillRect(0, 44, 880, 10);
  // Bed labels (drawn after the plots, on a light tag, so they stay readable).
  const bedTag = (text, y) => {
    ctx.font = 'bold 12px sans-serif'; ctx.textAlign = 'left';
    const w = ctx.measureText(text).width + 12;
    ctx.fillStyle = 'rgba(255,248,230,0.92)';
    ctx.beginPath(); ctx.roundRect(PLOT_X0 - 2, y - 13, w, 16, 8); ctx.fill();
    ctx.fillStyle = '#3d5a1e';
    ctx.fillText(text, PLOT_X0 + 4, y);
  };
  for (let i = 0; i < S.plots.length; i++) drawPlot(i, t);
  bedTag('Bed A', PLOT_Y0 - 8);
  bedTag('Bed B', PLOT_Y0 + PLOT_H + 12 - 6);
  drawPond(t);
  drawScarecrow(t);
  drawRain(t);
  drawSnow(t);
  drawParticles(1);
  drawToolCursor(t);
}

// --------------------------------------------------------------- DOM panels
function renderHUD() {
  $('coins').textContent = S.coins;
  $('dayNum').textContent = S.day;
  $('seasonName').textContent = SEASONS[seasonIdx()].name;
  const w = WEATHERS[S.weather];
  $('weatherName').textContent = w.label;
  $('hud-weather').firstChild.textContent = w.icon + ' ';
  $('waterFill').style.width = `${(S.water / CAN_MAX) * 100}%`;
  $('waterNum').textContent = `${S.water}/${CAN_MAX}`;
  const q = QUESTS[S.questIdx];
  if (q) {
    $('questText').textContent = q.text;
    $('questProg').textContent = `${S.questProg}/${q.target}`;
  } else {
    $('questText').textContent = 'All quests done — Master Gardener!';
    $('questProg').textContent = '✓';
  }
  document.querySelectorAll('#toolbar .tool[data-tool]').forEach((b) => {
    b.classList.toggle('active', b.dataset.tool === S.tool);
  });
  document.querySelectorAll('#toolbar .tool.seed').forEach((b) => {
    const crop = b.dataset.tool.slice(5);
    b.disabled = S.seeds[crop] <= 0;
  });
  $('btn-sell').disabled = sellValue() <= 0;
  $('sellValue').textContent = sellValue();
}
function renderCalendar() {
  const cal = $('calendar');
  cal.innerHTML = '';
  SEASONS.forEach((s, si) => {
    const cell = document.createElement('div');
    cell.className = 'season-cell' + (si === seasonIdx() ? ' current' : '');
    const name = document.createElement('div');
    name.className = 's-name';
    name.textContent = `${['🌸', '☀️', '🍂', '❄️'][si]} ${s.name}`;
    cell.appendChild(name);
    const dots = document.createElement('div');
    dots.className = 's-dots';
    for (let d = 1; d <= DAYS_PER_SEASON; d++) {
      const dot = document.createElement('span');
      dot.className = 'dot' + (si === seasonIdx() && d === dayInSeason() ? ' today' : si === seasonIdx() && d < dayInSeason() ? ' done' : '');
      dots.appendChild(dot);
    }
    cell.appendChild(dots);
    cal.appendChild(cell);
  });
  $('season-note').textContent = `${SEASONS[seasonIdx()].note} Year ${year()}, day ${dayInSeason()} of ${DAYS_PER_SEASON}.`;
}
const SHORT = { tomato: 'Tom', carrot: 'Car', pumpkin: 'Pum', sunflower: 'Sun', strawberry: 'Str' };
function renderInventory() {
  const build = (el, label, src) => {
    const row = $(el);
    row.innerHTML = '';
    const lab = document.createElement('span');
    lab.className = 'inv-row-label';
    lab.textContent = label;
    row.appendChild(lab);
    CROP_KEYS.forEach((k) => {
      const d = document.createElement('div');
      d.className = 'inv-cell' + (src[k] === 0 ? ' zero' : '');
      d.title = `${CROPS[k].name}: ${src[k]}`;
      d.innerHTML = `<span class="dot ${k}-dot"></span>${SHORT[k]} <span class="n">×${src[k]}</span>`;
      row.appendChild(d);
    });
  };
  build('inv-seeds', 'Seeds', S.seeds);
  build('inv-harvest', 'Harvest', S.harvest);
}
function renderShop() {
  const shop = $('shop-seeds');
  shop.innerHTML = '';
  CROP_KEYS.forEach((k) => {
    const c = CROPS[k];
    const b = document.createElement('button');
    b.className = 'shop-btn';
    b.innerHTML = `<span class="dot ${k}-dot"></span> ${SHORT[k]} <span class="price">${c.seed}🪙</span>→${c.sell}🪙 · ${c.days}d`;
    b.disabled = S.coins < c.seed;
    b.title = `Buy one ${c.name.toLowerCase()} seed for ${c.seed} coins`;
    b.addEventListener('click', () => { buySeed(k); renderAll(); });
    shop.appendChild(b);
  });
}
function renderAll() { renderHUD(); renderCalendar(); renderInventory(); renderShop(); }

// --------------------------------------------------------------- events
function setTool(tool) {
  if (tool.startsWith('seed-') && S.seeds[tool.slice(5)] <= 0) {
    log(`No ${CROPS[tool.slice(5)].name.toLowerCase()} seeds left — buy more at the market.`);
    return;
  }
  S.tool = tool;
  renderHUD();
}
document.querySelectorAll('#toolbar .tool[data-tool]').forEach((b) => {
  b.addEventListener('click', () => setTool(b.dataset.tool));
});
$('btn-refill').addEventListener('click', () => { refillCan(); renderAll(); });
$('btn-nextday').addEventListener('click', () => { nextDay(); renderAll(); });
$('btn-newgame').addEventListener('click', () => {
  if (S.day > 1 || S.planted > 0) {
    S = freshState();
    try { localStorage.removeItem(SAVE_KEY); } catch { /* ignore */ }
    log('Fresh garden! Pick a seed, then click an empty plot to plant it.');
    renderAll();
  }
});
$('btn-sell').addEventListener('click', () => { sellAll(); renderAll(); });

function canvasPos(e) {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) * (canvas.width / r.width), y: (e.clientY - r.top) * (canvas.height / r.height) };
}
canvas.addEventListener('mousemove', (e) => { const p = canvasPos(e); mouse.x = p.x; mouse.y = p.y; mouse.inside = true; });
canvas.addEventListener('mouseleave', () => { mouse.inside = false; });
canvas.addEventListener('click', (e) => {
  const p = canvasPos(e);
  mouse.x = p.x; mouse.y = p.y; mouse.inside = true;
  if (inPond(p.x, p.y)) { refillCan(); renderAll(); return; }
  const i = plotAt(p.x, p.y);
  if (i < 0) return;
  let err = null;
  if (S.tool === 'water') err = waterAt(i);
  else if (S.tool === 'hoe') err = hoeAt(i);
  else if (S.tool === 'basket') err = harvestAt(i);
  else if (S.tool.startsWith('seed-')) err = plantAt(i, S.tool.slice(5));
  if (err) log(err);
  renderAll();
});
document.addEventListener('keydown', (e) => {
  const map = { 1: 'water', 2: 'hoe', 3: 'basket', 4: 'seed-tomato', 5: 'seed-carrot', 6: 'seed-pumpkin', 7: 'seed-sunflower', 8: 'seed-strawberry' };
  if (map[e.key]) { setTool(map[e.key]); return; }
  if (e.key === 'n' || e.key === 'N') { nextDay(); renderAll(); }
  if (e.key === 'r' || e.key === 'R') { refillCan(); renderAll(); }
});

// --------------------------------------------------------------- screenshot presets (real renders of this game)
function applyShot(name) {
  demoCursor = true;
  rng = mulberry32(20261202);
  const setPlot = (i, crop, stage, watered) => {
    S.plots[i] = { crop, stage, growth: stage, watered, weed: false };
  };
  if (name === 'overview') {
    S.day = 3; S.weather = 'sunny'; S.coins = 148; S.earned = 108; S.water = 8;
    S.seeds = { tomato: 4, carrot: 5, pumpkin: 2, sunflower: 3, strawberry: 3 };
    S.harvest = { tomato: 2, carrot: 1, pumpkin: 0, sunflower: 0, strawberry: 0 };
    S.questIdx = 1; S.questProg = 3; S.planted = 8; S.harvested = 3;
    setPlot(0, 'tomato', 0, true); setPlot(1, 'carrot', 1, true); setPlot(2, 'pumpkin', 2, false);
    setPlot(3, 'sunflower', 3, true); setPlot(4, 'strawberry', 4, true); setPlot(5, 'tomato', 2, true);
    setPlot(6, 'carrot', 4, true); setPlot(7, 'pumpkin', 1, false); setPlot(8, 'sunflower', 0, true);
    setPlot(9, 'strawberry', 2, true); setPlot(10, 'tomato', 3, false); setPlot(11, null, 0, false);
    S.plots[11] = { crop: null, stage: 0, growth: 0, watered: false, weed: true };
    S.tool = 'water';
    const r = plotXY(2); mouse = { x: r.x + r.w / 2, y: r.y + r.h / 2, inside: true };
    log('Spring, day 3 — the garden is coming alive. Water the dry plots!');
  } else if (name === 'watering') {
    S.day = 14; S.weather = 'sunny'; S.coins = 96; S.earned = 56; S.water = 6;
    S.seeds = { tomato: 2, carrot: 4, pumpkin: 1, sunflower: 2, strawberry: 1 };
    S.harvest = { tomato: 1, carrot: 2, pumpkin: 0, sunflower: 1, strawberry: 0 };
    S.questIdx = 1; S.questProg = 2; S.planted = 9; S.harvested = 2;
    setPlot(0, 'tomato', 2, true); setPlot(1, 'carrot', 3, true); setPlot(2, 'pumpkin', 1, false);
    setPlot(3, 'sunflower', 2, true); setPlot(4, 'strawberry', 3, false); setPlot(5, 'tomato', 1, true);
    setPlot(6, 'carrot', 2, false); setPlot(7, 'pumpkin', 0, true); setPlot(8, 'sunflower', 1, false);
    setPlot(9, 'strawberry', 1, true); setPlot(10, 'tomato', 0, false); setPlot(11, 'carrot', 1, true);
    S.tool = 'water';
    const r = plotXY(2); mouse = { x: r.x + r.w / 2, y: r.y + r.h / 2, inside: true };
    spawnDroplets(r);
    log('Summer, day 14 — the sun is strong. Water the thirsty plots before they stall!');
  } else if (name === 'harvest') {
    S.day = 28; S.weather = 'cloudy'; S.coins = 235; S.earned = 195; S.water = 9;
    S.seeds = { tomato: 2, carrot: 3, pumpkin: 1, sunflower: 2, strawberry: 2 };
    S.harvest = { tomato: 6, carrot: 4, pumpkin: 1, sunflower: 3, strawberry: 2 };
    S.questIdx = 2; S.questProg = 120; S.planted = 18; S.harvested = 16;
    setPlot(0, 'tomato', 4, true); setPlot(1, 'carrot', 4, true); setPlot(2, 'pumpkin', 4, true);
    setPlot(3, 'sunflower', 4, true); setPlot(4, 'strawberry', 4, true); setPlot(5, 'tomato', 3, true);
    setPlot(6, 'carrot', 2, true); setPlot(7, 'pumpkin', 3, false); setPlot(8, 'sunflower', 2, true);
    setPlot(9, 'strawberry', 3, true); setPlot(10, 'tomato', 1, false); setPlot(11, 'carrot', 0, true);
    S.tool = 'basket';
    const r = plotXY(0); mouse = { x: r.x + r.w / 2, y: r.y + r.h / 2, inside: true };
    spawnSparkles(plotXY(0)); spawnSparkles(plotXY(2)); spawnSparkles(plotXY(4));
    log('Autumn, day 28 — five crops are ripe! Harvest them with the basket, then sell.');
  } else if (name === 'shop') {
    S.day = 32; S.weather = 'cloudy'; S.coins = 312; S.earned = 272; S.water = 10;
    S.seeds = { tomato: 1, carrot: 0, pumpkin: 1, sunflower: 0, strawberry: 1 };
    S.harvest = { tomato: 0, carrot: 0, pumpkin: 0, sunflower: 0, strawberry: 0 };
    S.questIdx = 2; S.questProg = 140; S.planted = 22; S.harvested = 20;
    setPlot(0, 'tomato', 2, true); setPlot(1, 'carrot', 1, true); setPlot(2, 'pumpkin', 3, false);
    setPlot(3, 'sunflower', 0, true); setPlot(4, 'strawberry', 2, true); setPlot(5, 'tomato', 0, false);
    setPlot(6, 'carrot', 3, true); setPlot(7, 'pumpkin', 2, true); setPlot(8, 'sunflower', 1, false);
    setPlot(9, 'strawberry', 0, true); setPlot(10, 'tomato', 2, true); setPlot(11, 'carrot', 2, false);
    S.tool = 'seed-pumpkin';
    const r = plotXY(5); mouse = { x: r.x + r.w / 2, y: r.y + r.h / 2, inside: true };
    log('Winter, day 32 — sold 8 crops for 96 coins! Seeds are running low: buy more at the market.');
  }
  renderAll();
}

// --------------------------------------------------------------- self-test (?test=1)
function selfTest() {
  const lines = [];
  const ok = (name, cond) => lines.push(`${cond ? 'PASS' : 'FAIL'} ${name}`);
  try {
    ok('fresh garden has 12 empty plots', S.plots.every((p) => !p.crop && !p.weed));
    ok('plant tomato in plot 0', plantAt(0, 'tomato') === null && S.plots[0].crop === 'tomato' && S.plots[0].stage === 0);
    ok('planting without seeds is refused', (() => { S.seeds.pumpkin = 0; return plantAt(1, 'pumpkin') !== null; })());
    ok('water plot 0', waterAt(0) === null && S.plots[0].watered && S.water === CAN_MAX - 1);
    ok('watering twice is refused', waterAt(0) !== null);
    nextDay();
    ok('watered plant grows overnight', S.plots[0].stage === 1);
    ok('quest 1 completes on first plant', S.questIdx >= 1);
    waterAt(0); nextDay(); waterAt(0); nextDay();
    ok('tomato ripe after 3 watered days', S.plots[0].stage === 4);
    ok('harvest ripe tomato', harvestAt(0) === null && S.harvest.tomato === 1 && !S.plots[0].crop);
    const before = S.coins;
    sellAll();
    ok('sell adds coins', S.coins === before + CROPS.tomato.sell);
    ok('buy seed spends coins', (() => { const c0 = S.coins; buySeed('carrot'); return S.coins === c0 - CROPS.carrot.seed && S.seeds.carrot > 0; })());
    ok('weed can be hoed', (() => { S.plots[3].weed = true; return hoeAt(3) === null && !S.plots[3].weed; })());
    ok('season calendar renders 4 seasons', document.querySelectorAll('.season-cell').length === 4);
    ok('inventory renders 5 seeds + 5 harvest', document.querySelectorAll('#inv-seeds .inv-cell').length === 5 && document.querySelectorAll('#inv-harvest .inv-cell').length === 5);
    ok('shop renders 5 buy buttons', document.querySelectorAll('.shop-btn').length === 5);
  } catch (e) {
    lines.push(`FAIL exception: ${e && e.message}`);
  }
  const pass = lines.every((l) => l.startsWith('PASS'));
  lines.unshift(pass ? 'SELF-TEST PASS' : 'SELF-TEST FAIL');
  const pre = $('testlog');
  pre.hidden = false;
  pre.textContent = lines.join('\n');
  document.title = pass ? 'TEST PASS' : 'TEST FAIL';
}

// --------------------------------------------------------------- main loop & init
load();
if (SHOT) applyShot(SHOT);
renderAll();
if (TEST) selfTest();
function frame(now) {
  const t = SHOT ? 2500 : now; // frozen ambient time for deterministic screenshots
  draw(t);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
