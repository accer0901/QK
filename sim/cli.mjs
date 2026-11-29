import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { WorldSimulator } from './engine.mjs';
import { syncBeforeSimStep, syncAfterSimStep } from './supabase-market.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const GAMEDATA_PATH = path.join(__dirname, 'gamedata.json');
const CONFIG_PATH = path.join(__dirname, 'config.json');
const WORLD_DIR = path.join(ROOT, 'world');
const SNAP_DIR = path.join(WORLD_DIR, 'snapshots');
const LATEST_PATH = path.join(WORLD_DIR, 'latest.json');
const INDEX_PATH = path.join(WORLD_DIR, 'index.json');

export function loadGameAssets() {
  const gd = JSON.parse(fs.readFileSync(GAMEDATA_PATH, 'utf8'));
  const cfg = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
  return { gd, cfg };
}

export function listSnapshots() {
  if (!fs.existsSync(SNAP_DIR)) return [];
  const files = fs.readdirSync(SNAP_DIR).filter(f => /^tick_(\d+)\.json$/.test(f));
  const ticks = files.map(f => +(/^tick_(\d+)\.json$/.exec(f)[1])).sort((a, b) => a - b);
  return ticks;
}

export function saveSnapshot(snap, interval) {
  fs.mkdirSync(SNAP_DIR, { recursive: true });
  fs.writeFileSync(LATEST_PATH, JSON.stringify(snap), 'utf8');

  if (snap.tick === 1 || snap.tick % interval === 0) {
    const snapFile = path.join(SNAP_DIR, `tick_${snap.tick}.json`);
    fs.writeFileSync(snapFile, JSON.stringify(snap), 'utf8');
  }

  const snapshots = listSnapshots();
  const idx = {
    latestTick: snap.tick,
    inGameDays: snap.inGameDays,
    snapshotInterval: interval,
    ticksPerHour: snap.configSummary?.ticks_per_hour || 1,
    multipliers: snap.configSummary?.multipliers || {},
    snapshots,
    updatedAt: snap.updatedAt
  };
  fs.writeFileSync(INDEX_PATH, JSON.stringify(idx, null, 2), 'utf8');
}

export function loadLatestSimulator() {
  const { gd, cfg } = loadGameAssets();
  if (!fs.existsSync(LATEST_PATH)) {
    const sim = new WorldSimulator(gd, cfg);
    sim.stepOneTick();
    saveSnapshot(sim.toSnapshot(), cfg.snapshot_interval || 100);
    return sim;
  }
  const data = JSON.parse(fs.readFileSync(LATEST_PATH, 'utf8'));
  const sim = WorldSimulator.fromSnapshot(gd, cfg, data);
  if ((sim.tick || 0) < 1) {
    sim.stepOneTick();
    saveSnapshot(sim.toSnapshot(), cfg.snapshot_interval || 100);
  }
  return sim;
}

export function jumpToTick(targetTick, persistSnapshots = true) {
  targetTick = Math.max(1, Math.floor(Number(targetTick) || 1));
  const { gd, cfg } = loadGameAssets();
  const interval = cfg.snapshot_interval || 100;
  const ticks = listSnapshots();
  let baseSnap = null;
  let baseTick = 0;

  for (const t of ticks) {
    if (t <= targetTick && t >= baseTick) {
      baseTick = t;
    }
  }

  const snapPath = path.join(SNAP_DIR, `tick_${baseTick}.json`);
  if (fs.existsSync(snapPath)) {
    baseSnap = JSON.parse(fs.readFileSync(snapPath, 'utf8'));
  }

  const sim = baseSnap ? WorldSimulator.fromSnapshot(gd, cfg, baseSnap) : new WorldSimulator(gd, cfg);
  while (sim.tick < targetTick) {
    sim.stepOneTick();
    if (persistSnapshots && (sim.tick === 1 || sim.tick % interval === 0) && !fs.existsSync(path.join(SNAP_DIR, `tick_${sim.tick}.json`))) {
      saveSnapshot(sim.toSnapshot(), interval);
    }
  }
  return sim;
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--init') args.init = true;
    else if (a === '--step') args.step = +(argv[++i] || 6);
    else if (a === '--to-tick') args.toTick = +(argv[++i] || 0);
    else if (a === '--preview') args.preview = +(argv[++i] || 0);
  }
  return args;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = parseArgs(process.argv.slice(2));
  const { gd, cfg } = loadGameAssets();
  const interval = cfg.snapshot_interval || 100;

  let sim;
  if (args.init) {
    if (fs.existsSync(SNAP_DIR)) {
      fs.rmSync(SNAP_DIR, { recursive: true, force: true });
    }
    sim = new WorldSimulator(gd, cfg);
    sim.stepOneTick();
    saveSnapshot(sim.toSnapshot(), interval);
    console.log(`[sim] Initialized world at tick ${sim.tick} with ${sim.bots.length} bots (all multipliers 1x).`);
  } else if (args.toTick != null) {
    sim = jumpToTick(args.toTick);
    saveSnapshot(sim.toSnapshot(), interval);
    console.log(`[sim] Advanced & saved world at tick ${sim.tick} (${sim.tick / 24} days).`);
  } else if (args.preview != null) {
    sim = jumpToTick(args.preview);
    console.log(`[sim] Preview world at tick ${sim.tick} (read-only, latest.json unchanged).`);
  } else {
    const steps = args.step != null ? args.step : (cfg.ticks_per_hour || 1);
    sim = loadLatestSimulator();
    try {
      const pre = await syncBeforeSimStep(sim);
      if (pre.enabled) console.log(`[sim] Loaded ${pre.openCount} open human market orders from Supabase.`);
    } catch (e) {
      console.warn('[sim] Supabase pre-step sync failed:', e.message);
    }
    for (let i = 0; i < steps; i++) {
      sim.stepOneTick();
      if (sim.tick % interval === 0) {
        saveSnapshot(sim.toSnapshot(), interval);
      }
    }
    try {
      const post = await syncAfterSimStep(sim);
      if (post.resolved || post.bidUpdated) {
        console.log(`[sim] Synced human market results to Supabase (resolved=${post.resolved}, bids=${post.bidUpdated}).`);
      }
    } catch (e) {
      console.warn('[sim] Supabase post-step sync failed:', e.message);
    }
    saveSnapshot(sim.toSnapshot(), interval);
    console.log(`[sim] Stepped +${steps} ticks -> now tick ${sim.tick} (${(sim.tick / 24).toFixed(2)} days).`);
  }

  const summary = sim.getStatsSummary();
  console.log(`[sim] Summary: avgLv=${summary.avgLevel}, maxLv=${summary.maxLevel} (${summary.topPlayer} ${summary.topClass}), totalTrades=${summary.totalTrades}, openListings=${summary.openListings}, totalGold=${summary.totalGold.toLocaleString()}`);
}
