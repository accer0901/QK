import http from 'http';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { WorldSimulator } from './engine.mjs';
import {
  loadGameAssets,
  loadLatestSimulator,
  saveSnapshot,
  jumpToTick,
  listSnapshots
} from './cli.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8'
};

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      try { resolve(raw ? JSON.parse(raw) : {}); }
      catch { resolve({}); }
    });
  });
}

const { gd, cfg } = loadGameAssets();
const INTERVAL = cfg.snapshot_interval || 100;
const LATEST_PATH = path.join(ROOT, 'world', 'latest.json');
let currentSim = loadLatestSimulator();
let autoTimer = null;
let autoEnabled = !!cfg.auto_tick_enabled;
let lastKnownMtimeMs = getLatestMtimeMs();

// Cache of jumped view states so repeated UI queries & +/- tick stepping stay instant
const previewCache = new Map();
function clearPreviewCache() { previewCache.clear(); }

function getLatestMtimeMs() {
  try {
    return fs.statSync(LATEST_PATH).mtimeMs || 0;
  } catch {
    return 0;
  }
}

function saveAndTrackSnapshot(snap, interval) {
  saveSnapshot(snap, interval);
  lastKnownMtimeMs = getLatestMtimeMs();
}

function syncExternalSnapshotIfNeeded() {
  const mtime = getLatestMtimeMs();
  if (mtime > lastKnownMtimeMs + 1) {
    try {
      currentSim = loadLatestSimulator();
      lastKnownMtimeMs = mtime;
      clearPreviewCache();
      console.log(`[sim-server] Reloaded external latest.json (tick ${currentSim.tick})`);
    } catch (err) {
      console.warn('[sim-server] Failed to reload external snapshot:', err.message);
    }
  }
}

function getSimAtTick(tickParam) {
  if (tickParam == null || Number.isNaN(Number(tickParam))) {
    return currentSim;
  }
  const t = Math.max(1, Math.floor(Number(tickParam)));
  if (t === currentSim.tick) return currentSim;
  if (previewCache.has(t)) return previewCache.get(t);
  const jumped = jumpToTick(t, false);
  if (previewCache.size >= 12) {
    const firstKey = previewCache.keys().next().value;
    previewCache.delete(firstKey);
  }
  previewCache.set(t, jumped);
  return jumped;
}

function buildApiPayload(sim, lbKind = 'power') {
  const lb = sim.getLeaderboard(lbKind);
  const botByName = new Map(sim.bots.map(b => [b.char.name, b.char]));
  const zoneMap = new Map((gd.zones || []).map(z => [z.id, z.name]));
  return {
    ok: true,
    summary: sim.getStatsSummary(),
    latestTick: currentSim.tick,
    viewingTick: sim.tick,
    snapshots: listSnapshots(),
    autoEnabled,
    ticksPerHour: cfg.ticks_per_hour || 1,
    snapshotInterval: INTERVAL,
    multipliers: cfg.multipliers,
    dailyEvent: sim.dailyEvent || null,
    pledges: sim.pledges || [],
    parties: sim.parties || [],
    leaderboard: {
      power: sim.getLeaderboard('power'),
      level: sim.getLeaderboard('level'),
      gold: sim.getLeaderboard('gold')
    },
    market: sim.market,
    levelLogs: sim._computeRecentLevelUps(1500),
    botsBrief: lb.map(x => {
      const ch = botByName.get(x.name);
      const home = ch?.home || 'town_talking';
      const huntZone = ch?.huntZone || (ch?.zone && !String(ch.zone).startsWith('town_') ? ch.zone : x.zone);
      return {
        account: x.account,
        name: x.name,
        cls: x.cls,
        clsName: x.clsName,
        level: x.level,
        power: x.power,
        gold: x.gold,
        zone: x.zone,
        zoneName: zoneMap.get(x.zone) || x.zone || '',
        home,
        homeName: zoneMap.get(home) || home,
        huntZone,
        huntZoneName: zoneMap.get(huntZone) || huntZone || '',
        huntMode: ch?.huntMode || 'level',
        personality: ch?.personality || 'balanced',
        inVillage: x.zone === home
      };
    })
  };
}

function startAutoTimer() {
  if (autoTimer) clearInterval(autoTimer);
  autoEnabled = true;
  // Advance 1 tick every (3600 / ticks_per_hour) seconds = every 60 real minutes (1h = 1h) when ticks_per_hour = 1
  const msPerTick = Math.round((3600 / (cfg.ticks_per_hour || 1)) * 1000);
  autoTimer = setInterval(() => {
    syncExternalSnapshotIfNeeded();
    currentSim.stepOneTick();
    saveAndTrackSnapshot(currentSim.toSnapshot(), INTERVAL);
    clearPreviewCache();
    console.log(`[auto-tick] Advanced to tick ${currentSim.tick} (${(currentSim.tick / 24).toFixed(2)} days)`);
  }, msPerTick);
  if (autoTimer.unref) autoTimer.unref();
}

function stopAutoTimer() {
  autoEnabled = false;
  if (autoTimer) {
    clearInterval(autoTimer);
    autoTimer = null;
  }
}

if (autoEnabled) {
  startAutoTimer();
}

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = decodeURIComponent(urlObj.pathname);

  // Simulation REST API (/sim-api/* and /api/sim/*)
  if (pathname.startsWith('/sim-api/') || pathname.startsWith('/api/sim/')) {
    const ep = pathname.replace(/^\/(?:sim-api|api\/sim)\//, '');
    try {
      syncExternalSnapshotIfNeeded();
      if (ep === 'tick') {
        return sendJson(res, 200, {
          ok: true,
          latestTick: currentSim.tick,
          autoEnabled
        });
      }
      if (ep === 'status') {
        const tickParam = urlObj.searchParams.get('tick');
        const sim = getSimAtTick(tickParam);
        return sendJson(res, 200, buildApiPayload(sim));
      }
      if (ep === 'jump') {
        const tick = Math.max(1, Math.floor(Number(urlObj.searchParams.get('tick') || 1)));
        const persist = urlObj.searchParams.get('save') === '1';
        const sim = getSimAtTick(tick);
        if (persist) {
          currentSim = sim;
          saveAndTrackSnapshot(currentSim.toSnapshot(), INTERVAL);
        }
        return sendJson(res, 200, buildApiPayload(sim));
      }
      if (ep === 'step' && req.method === 'POST') {
        const body = await readBody(req);
        const n = Math.max(1, Math.min(2400, Math.floor(Number(urlObj.searchParams.get('ticks') || body.ticks || cfg.ticks_per_hour || 1))));
        for (let i = 0; i < n; i++) {
          currentSim.stepOneTick();
          if (currentSim.tick % INTERVAL === 0) {
            saveAndTrackSnapshot(currentSim.toSnapshot(), INTERVAL);
          }
        }
        saveAndTrackSnapshot(currentSim.toSnapshot(), INTERVAL);
        clearPreviewCache();
        return sendJson(res, 200, buildApiPayload(currentSim));
      }
      if (ep === 'bot') {
        const id = urlObj.searchParams.get('id') || 'bot001';
        const tickParam = urlObj.searchParams.get('tick');
        const sim = getSimAtTick(tickParam);
        const bot = sim.bots.find(b => b.account === id || b.char.name === id);
        if (!bot) return sendJson(res, 404, { ok: false, error: 'Bot not found' });
        return sendJson(res, 200, { ok: true, tick: sim.tick, bot });
      }
      if (ep === 'bots') {
        const tickParam = urlObj.searchParams.get('tick');
        const sim = getSimAtTick(tickParam);
        return sendJson(res, 200, { ok: true, tick: sim.tick, bots: sim.bots });
      }
      if (ep === 'auto' && req.method === 'POST') {
        const body = await readBody(req);
        if (body.enabled) startAutoTimer();
        else stopAutoTimer();
        return sendJson(res, 200, { ok: true, autoEnabled });
      }
      if (ep === 'reset' && req.method === 'POST') {
        currentSim = new WorldSimulator(gd, cfg);
        currentSim.stepOneTick();
        saveAndTrackSnapshot(currentSim.toSnapshot(), INTERVAL);
        clearPreviewCache();
        return sendJson(res, 200, buildApiPayload(currentSim));
      }
      return sendJson(res, 404, { ok: false, error: 'Unknown endpoint' });
    } catch (err) {
      return sendJson(res, 500, { ok: false, error: String(err.message || err) });
    }
  }

  // Static file serving from QOO workspace
  let relPath = pathname === '/' ? '/index.html' : pathname;
  // Prevent directory traversal
  const safePath = path.normalize(relPath).replace(/^(\.\.[/\\])+/, '');
  const fullPath = path.join(ROOT, safePath);

  if (!fullPath.startsWith(ROOT)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }

  // Don't expose tools/ over web server
  if (safePath.startsWith(path.sep + 'tools') || safePath.startsWith('tools')) {
    res.writeHead(404);
    return res.end('Not found');
  }

  fs.stat(fullPath, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404);
      return res.end('Not found');
    }
    const ext = path.extname(fullPath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.json' && safePath.includes('world') ? 'no-store' : 'public, max-age=60'
    });
    fs.createReadStream(fullPath).pipe(res);
  });
});

const PORT = Number(process.env.PORT || cfg.server_port || 3000);
const HOST = process.env.HOST || cfg.server_host || '0.0.0.0';
server.listen(PORT, HOST, () => {
  console.log(`[sim-server] Running at http://127.0.0.1:${PORT}/`);
  try {
    const nets = os.networkInterfaces();
    for (const [ifName, addrs] of Object.entries(nets)) {
      for (const a of (addrs || [])) {
        if (a.family === 'IPv4' && !a.internal) {
          console.log(`[sim-server] LAN (${ifName}): http://${a.address}:${PORT}/`);
        }
      }
    }
  } catch {}
  console.log(`[sim-server] World at tick ${currentSim.tick} (${(currentSim.tick / 24).toFixed(2)} in-game days), ${currentSim.bots.length} bots, autoTick=${autoEnabled}`);
});
