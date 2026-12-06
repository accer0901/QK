import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { WorldSimulator } from './engine.mjs';
import { syncBeforeSimStep, syncAfterSimStep } from './supabase-market.mjs';
import { fetchLiveWorldSignals, refreshDailyEventWithLiveSignals } from './daily-event.mjs';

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
    else if (a === '--step') {
      const n = Number(argv[++i]);
      if (Number.isFinite(n) && n >= 0) args.step = Math.floor(n);
    }
    else if (a === '--to-tick') args.toTick = +(argv[++i] || 0);
    else if (a === '--preview') args.preview = +(argv[++i] || 0);
    else if (a === '--set-tick-speed') args.setTickSpeed = argv[++i];
    else if (a === '--set-exp') args.setExp = argv[++i];
    else if (a === '--set-drop') args.setDrop = argv[++i];
    else if (a === '--set-gold') args.setGold = argv[++i];
    else if (a === '--set-wb-drop') args.setWbDrop = argv[++i];
    else if (a === '--set-equip-drop') args.setEquipDrop = argv[++i];
    else if (a === '--set-scroll-drop') args.setScrollDrop = argv[++i];
    else if (a === '--set-scroll-items') args.setScrollItems = argv[++i];
    else if (a === '--set-multipliers') args.setMultipliers = argv[++i];
  }
  return args;
}

const SCROLL_ALIAS_MAP = {
  '武卷': '對武器施法的卷軸',
  '防卷': '對盔甲施法的卷軸',
  '飾卷': '對飾品施法的卷軸',
  '飾品卷': '對飾品施法的卷軸',
  '祝武': '祝福的 對武器施法的卷軸',
  '祝武卷': '祝福的 對武器施法的卷軸',
  '祝防': '祝福的 對盔甲施法的卷軸',
  '祝防卷': '祝福的 對盔甲施法的卷軸',
  '祝飾': '祝福的 對飾品施法的卷軸',
  '賦武': '賦予武器祝福卷軸',
  '賦防': '賦予盔甲祝福卷軸',
  '賦飾': '賦予飾品祝福卷軸',
  '變卷': '變形卷軸',
  '復卷': '復活卷軸'
};

function buildItemNameResolver(gd) {
  const noSpaceToExact = new Map();
  for (const name of Object.keys(gd?.items || {})) {
    const clean = name.replace(/^★/, '');
    const compact = clean.replace(/\s+/g, '');
    if (!noSpaceToExact.has(compact)) noSpaceToExact.set(compact, clean);
  }
  return (rawName) => {
    const collapsed = String(rawName || '').trim().replace(/\s+/g, ' ');
    if (!collapsed) return '';
    const compact = collapsed.replace(/\s+/g, '');
    if (SCROLL_ALIAS_MAP[compact]) return SCROLL_ALIAS_MAP[compact];
    if (noSpaceToExact.has(compact)) return noSpaceToExact.get(compact);
    return collapsed;
  };
}

const MULTIPLIER_NUMERIC_KEYS = [
  'exp_mul', 'gold_mul', 'drop_mul', 'wb_drop_mul',
  'equip_drop_mul', 'scroll_drop_mul', 'enhance_mul',
  'catchup_exp_mul', 'pet_exp_mul', 'rare_rate_pct', 'market_tax'
];

const MULTIPLIER_KEY_ALIASES = {
  exp: 'exp_mul', exp_mul: 'exp_mul', '經驗': 'exp_mul', '經驗倍率': 'exp_mul',
  gold: 'gold_mul', gold_mul: 'gold_mul', '金幣': 'gold_mul', '金幣倍率': 'gold_mul',
  drop: 'drop_mul', drop_mul: 'drop_mul', '掉寶': 'drop_mul', '掉寶倍率': 'drop_mul',
  wb: 'wb_drop_mul', wb_drop: 'wb_drop_mul', wb_drop_mul: 'wb_drop_mul', '世界王': 'wb_drop_mul', '世界王倍率': 'wb_drop_mul',
  equip: 'equip_drop_mul', equip_drop: 'equip_drop_mul', equip_drop_mul: 'equip_drop_mul', '裝備': 'equip_drop_mul', '裝備倍率': 'equip_drop_mul',
  scroll: 'scroll_drop_mul', scroll_drop: 'scroll_drop_mul', scroll_drop_mul: 'scroll_drop_mul', '卷軸': 'scroll_drop_mul', '卷軸倍率': 'scroll_drop_mul',
  enhance: 'enhance_mul', enhance_mul: 'enhance_mul', '衝裝': 'enhance_mul', '強化': 'enhance_mul',
  catchup: 'catchup_exp_mul', catchup_exp_mul: 'catchup_exp_mul', '追趕': 'catchup_exp_mul',
  pet: 'pet_exp_mul', pet_exp_mul: 'pet_exp_mul', '寵物': 'pet_exp_mul',
  rare: 'rare_rate_pct', rare_rate_pct: 'rare_rate_pct', '稀有': 'rare_rate_pct',
  tax: 'market_tax', market_tax: 'market_tax', '稅率': 'market_tax', '手續費': 'market_tax'
};

export function applyMultiplierOverrides(cfg, args, gd = null) {
  cfg.multipliers = cfg.multipliers || {};
  let changed = false;
  const resolveItemName = buildItemNameResolver(gd);

  const bulkRaw = args.setMultipliers ?? process.env.SIM_MULTIPLIERS;
  if (bulkRaw != null && String(bulkRaw).trim() !== '') {
    let raw = String(bulkRaw).trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
    if (raw.startsWith('{')) {
      try {
        const parsedRoot = JSON.parse(raw);
        const src = (parsedRoot && typeof parsedRoot === 'object' && parsedRoot.multipliers && typeof parsedRoot.multipliers === 'object')
          ? parsedRoot.multipliers
          : parsedRoot;
        if (src && typeof src === 'object' && !Array.isArray(src)) {
          for (const key of MULTIPLIER_NUMERIC_KEYS) {
            if (src[key] == null || src[key] === '') continue;
            const n = Number(src[key]);
            if (Number.isFinite(n) && n >= 0) {
              cfg.multipliers[key] = n;
              changed = true;
            }
          }
          if (src.scroll_item_muls && typeof src.scroll_item_muls === 'object' && !Array.isArray(src.scroll_item_muls)) {
            const nextItems = {};
            for (const [k, v] of Object.entries(src.scroll_item_muls)) {
              const name = resolveItemName(k);
              const n = Number(v);
              if (!name || !Number.isFinite(n) || n < 0 || n === 1) continue;
              nextItems[name] = n;
            }
            cfg.multipliers.scroll_item_muls = nextItems;
            changed = true;
          }
        }
      } catch (e) {
        console.warn('[sim] Invalid multipliers JSON:', e.message);
      }
    } else {
      const normalized = raw
        .replace(/[＝]/g, '=')
        .replace(/[：]/g, ':')
        .replace(/[，、；]/g, ',')
        .replace(/\s*([=:])\s*/g, '$1');
      const nextItems = Object.assign({}, cfg.multipliers.scroll_item_muls || {});
      let touchedItems = false;
      for (const part of normalized.split(/(?:[,;\n]+|(?<=\d)\s+)/)) {
        const trimmed = part.trim();
        if (!trimmed) continue;
        const eqIdx = trimmed.indexOf('=');
        const sepIdx = eqIdx >= 0 ? eqIdx : trimmed.indexOf(':');
        if (sepIdx <= 0) continue;
        const rawKey = trimmed.slice(0, sepIdx).trim();
        const rawVal = trimmed.slice(sepIdx + 1).trim();
        const numKey = MULTIPLIER_KEY_ALIASES[rawKey] || MULTIPLIER_KEY_ALIASES[rawKey.toLowerCase()];
        const n = Number(rawVal);
        if (numKey && Number.isFinite(n) && n >= 0) {
          cfg.multipliers[numKey] = n;
          changed = true;
          continue;
        }
        const itemName = resolveItemName(rawKey);
        if (itemName && Number.isFinite(n) && n >= 0) {
          if (n === 1) delete nextItems[itemName];
          else nextItems[itemName] = n;
          touchedItems = true;
          changed = true;
        }
      }
      if (touchedItems) cfg.multipliers.scroll_item_muls = nextItems;
    }
  }

  const tickSpeedRaw = args.setTickSpeed ?? process.env.SIM_TICK_SPEED;
  if (tickSpeedRaw != null && String(tickSpeedRaw).trim() !== '') {
    const tVal = Math.floor(Number(String(tickSpeedRaw).trim()));
    if (Number.isFinite(tVal) && tVal >= 1 && tVal <= 24) {
      cfg.ticks_per_hour = tVal;
      changed = true;
    }
  }

  const numOverrides = [
    ['exp_mul', args.setExp ?? process.env.SIM_EXP_MUL],
    ['drop_mul', args.setDrop ?? process.env.SIM_DROP_MUL],
    ['gold_mul', args.setGold ?? process.env.SIM_GOLD_MUL],
    ['wb_drop_mul', args.setWbDrop ?? process.env.SIM_WB_DROP_MUL],
    ['equip_drop_mul', args.setEquipDrop ?? process.env.SIM_EQUIP_DROP_MUL],
    ['scroll_drop_mul', args.setScrollDrop ?? process.env.SIM_SCROLL_DROP_MUL]
  ];
  for (const [key, raw] of numOverrides) {
    if (raw == null || String(raw).trim() === '') continue;
    const val = Number(String(raw).trim());
    if (Number.isFinite(val) && val >= 0) {
      cfg.multipliers[key] = val;
      changed = true;
    }
  }
  const itemSpecRaw = args.setScrollItems ?? process.env.SIM_SCROLL_ITEM_MULS;
  if (itemSpecRaw != null && String(itemSpecRaw).trim() !== '') {
    const s = String(itemSpecRaw).trim();
    if (s === 'clear' || s === 'reset' || s === '{}') {
      cfg.multipliers.scroll_item_muls = {};
      changed = true;
    } else if (s.startsWith('{')) {
      try {
        const parsed = JSON.parse(s);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const next = Object.assign({}, cfg.multipliers.scroll_item_muls || {});
          for (const [k, v] of Object.entries(parsed)) {
            const name = resolveItemName(k);
            const n = Number(v);
            if (!name || !Number.isFinite(n) || n < 0) continue;
            if (n === 1) delete next[name];
            else next[name] = n;
          }
          cfg.multipliers.scroll_item_muls = next;
          changed = true;
        }
      } catch (e) {
        console.warn('[sim] Invalid scroll_item_muls JSON:', e.message);
      }
    } else {
      const normalized = s
        .replace(/[＝]/g, '=')
        .replace(/[：]/g, ':')
        .replace(/[，、；]/g, ',')
        .replace(/\s*([=:])\s*/g, '$1');
      const next = Object.assign({}, cfg.multipliers.scroll_item_muls || {});
      for (const part of normalized.split(/(?:[,;\n]+|(?<=\d)\s+)/)) {
        const trimmed = part.trim();
        if (!trimmed) continue;
        const idx = trimmed.indexOf('=');
        const colonIdx = idx >= 0 ? idx : trimmed.indexOf(':');
        if (colonIdx <= 0) continue;
        const name = resolveItemName(trimmed.slice(0, colonIdx));
        const n = Number(trimmed.slice(colonIdx + 1).trim());
        if (!name || !Number.isFinite(n) || n < 0) continue;
        if (n === 1) delete next[name];
        else next[name] = n;
        changed = true;
      }
      cfg.multipliers.scroll_item_muls = next;
    }
  }
  if (changed) {
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2) + '\n', 'utf8');
    console.log('[sim] Updated persistent multipliers in sim/config.json:', JSON.stringify(cfg.multipliers));
  }
  return changed;
}

function reportActiveMultipliers(sim, cfg, summary) {
  const m = cfg?.multipliers || {};
  const expMul = Number(m.exp_mul ?? 1);
  const dropMul = Number(m.drop_mul ?? 1);
  const goldMul = Number(m.gold_mul ?? 1);
  const wbDropMul = Number(m.wb_drop_mul ?? 1);
  const equipMul = Number(m.equip_drop_mul ?? 1);
  const scrollMul = Number(m.scroll_drop_mul ?? 1);
  const enhanceMul = Number(m.enhance_mul ?? 1);
  const catchupMul = Number(m.catchup_exp_mul ?? 1);
  const petMul = Number(m.pet_exp_mul ?? 1);
  const rarePct = Number(m.rare_rate_pct ?? 0.01);
  const marketTax = Number(m.market_tax ?? 0.1);
  const itemMuls = (m.scroll_item_muls && typeof m.scroll_item_muls === 'object') ? m.scroll_item_muls : {};
  const itemEntries = Object.entries(itemMuls).filter(([, v]) => Number(v) !== 1);
  const equipEff = Number((dropMul * equipMul).toFixed(4));
  const scrollEff = Number((dropMul * scrollMul).toFixed(4));
  const copyPreset = JSON.stringify({
    exp_mul: expMul,
    gold_mul: goldMul,
    drop_mul: dropMul,
    wb_drop_mul: wbDropMul,
    equip_drop_mul: equipMul,
    scroll_drop_mul: scrollMul,
    enhance_mul: enhanceMul,
    catchup_exp_mul: catchupMul,
    pet_exp_mul: petMul,
    rare_rate_pct: rarePct,
    market_tax: marketTax,
    scroll_item_muls: Object.fromEntries(itemEntries)
  });

  console.log(`[sim] Active Multipliers @ Tick ${sim.tick}:`);
  console.log(`  - exp_mul=${expMul}x, drop_mul=${dropMul}x, gold_mul=${goldMul}x, wb_drop_mul=${wbDropMul}x`);
  console.log(`  - equip_drop_mul=${equipMul}x (總=${equipEff}x), scroll_drop_mul=${scrollMul}x (總=${scrollEff}x)`);
  console.log(`  - enhance_mul=${enhanceMul}x, catchup_exp_mul=${catchupMul}x, pet_exp_mul=${petMul}x, rare_rate_pct=${rarePct}%, market_tax=${marketTax}`);
  if (itemEntries.length) {
    const desc = itemEntries.map(([k, v]) => `${k}=${v}x(總${Number((scrollEff * Number(v)).toFixed(4))}x)`).join(', ');
    console.log(`  - scroll_item_muls: ${desc}`);
  } else {
    console.log('  - scroll_item_muls: (無)');
  }
  if (sim.dailyEvent?.title) {
    console.log(`  - dailyEvent: ${sim.dailyEvent.title} (T${sim.dailyEvent.startTick}~T${sim.dailyEvent.untilTick}) | ${sim.dailyEvent.source || ''}`);
  }

  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (summaryPath) {
    const lines = [
      `## 🎮 世界模擬目前狀態（Tick ${sim.tick} / 第 ${(sim.tick / 24).toFixed(2)} 天）`,
      '',
      `- **平均等級**：Lv.${summary.avgLevel}｜**最高**：Lv.${summary.maxLevel}（${summary.topPlayer} ${summary.topClass}）`,
      `- **目前進度**：Tick ${sim.tick}（約 ${(sim.tick / 24).toFixed(2)} 天）｜Tick 速度：**${cfg.ticks_per_hour || 1} T/小時**`,
      `- **拍賣場**：在架 ${summary.openListings} 筆｜累計成交 ${summary.totalTrades} 筆｜總金幣 ${summary.totalGold.toLocaleString()}`,
      '',
      '### 📊 目前生效倍率細況（已寫入 `sim/config.json`）',
      '',
      '| 項目 | 設定倍率 | 實際總倍率（含整體掉寶） |',
      '| --- | --- | --- |',
      `| 整體經驗（\`exp_mul\`） | **${expMul}x** | ${expMul}x |`,
      `| 整體金幣（\`gold_mul\`） | **${goldMul}x** | ${goldMul}x |`,
      `| 整體掉寶（\`drop_mul\`） | **${dropMul}x** | ${dropMul}x |`,
      `| 世界王掉寶（\`wb_drop_mul\`） | **${wbDropMul}x** | ${wbDropMul}x |`,
      `| 裝備額外加成（\`equip_drop_mul\`） | **${equipMul}x** | **${equipEff}x** |`,
      `| 卷軸額外加成（\`scroll_drop_mul\`） | **${scrollMul}x** | **${scrollEff}x** |`,
      `| 衝裝成功率（\`enhance_mul\`） | **${enhanceMul}x** | ${enhanceMul}x |`,
      `| 追趕經驗（\`catchup_exp_mul\`） | **${catchupMul}x** | ${catchupMul}x |`,
      `| 寵物經驗（\`pet_exp_mul\`） | **${petMul}x** | ${petMul}x |`,
      `| 稀有道具率（\`rare_rate_pct\`） | **${rarePct}%** | ${rarePct}% |`,
      `| 交易所稅率（\`market_tax\`） | **${Number((marketTax * 100).toFixed(2))}%** (${marketTax}) | ${Number((marketTax * 100).toFixed(2))}% |`
    ];
    if (itemEntries.length) {
      lines.push('', '### 📜 個別卷軸指定倍率', '', '| 道具名稱 | 指定倍率 | 實際總倍率（含整體 × 卷軸） |', '| --- | --- | --- |');
      for (const [k, v] of itemEntries) {
        const eff = Number((scrollEff * Number(v)).toFixed(4));
        lines.push(`| ${k} | **${v}x** | **${eff}x** |`);
      }
    } else {
      lines.push('', '> 目前無個別卷軸指定倍率（`scroll_item_muls` 為空）。');
    }
    lines.push('', '### 📋 一鍵複製格式', '', '```json', copyPreset, '```', '');
    fs.appendFileSync(summaryPath, lines.join('\n'), 'utf8');
  }
}

async function applyLiveSignalsToSim(sim) {
  try {
    const liveSignals = await fetchLiveWorldSignals(4500);
    if (liveSignals) {
      sim.setLiveSignals(liveSignals);
      if (sim.dailyEvent) refreshDailyEventWithLiveSignals(sim.dailyEvent, liveSignals);
    }
  } catch (e) {
    console.warn('[sim] Live market signal fetch skipped:', e.message);
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = parseArgs(process.argv.slice(2));
  const { gd, cfg } = loadGameAssets();
  const cfgChanged = applyMultiplierOverrides(cfg, args, gd);
  const interval = cfg.snapshot_interval || 100;

  let sim;
  if (args.init) {
    if (fs.existsSync(SNAP_DIR)) {
      fs.rmSync(SNAP_DIR, { recursive: true, force: true });
    }
    sim = new WorldSimulator(gd, cfg);
    sim.stepOneTick();
    await applyLiveSignalsToSim(sim);
    saveSnapshot(sim.toSnapshot(), interval);
    console.log(`[sim] Initialized world at tick ${sim.tick} with ${sim.bots.length} bots.`);
  } else if (args.toTick != null) {
    sim = jumpToTick(args.toTick);
    await applyLiveSignalsToSim(sim);
    saveSnapshot(sim.toSnapshot(), interval);
    console.log(`[sim] Advanced & saved world at tick ${sim.tick} (${sim.tick / 24} days).`);
  } else if (args.preview != null) {
    sim = jumpToTick(args.preview);
    console.log(`[sim] Preview world at tick ${sim.tick} (read-only, latest.json unchanged).`);
  } else {
    const steps = args.step != null ? args.step : (cfg.ticks_per_hour || 1);
    sim = loadLatestSimulator();
    sim.cfg = cfg;
    if (steps > 0) {
      await applyLiveSignalsToSim(sim);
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
    }
    if (steps > 0 || cfgChanged) {
      saveSnapshot(sim.toSnapshot(), interval);
    }
    console.log(`[sim] Stepped +${steps} ticks -> now tick ${sim.tick} (${(sim.tick / 24).toFixed(2)} days).`);
  }

  const summary = sim.getStatsSummary();
  console.log(`[sim] Summary: avgLv=${summary.avgLevel}, maxLv=${summary.maxLevel} (${summary.topPlayer} ${summary.topClass}), totalTrades=${summary.totalTrades}, openListings=${summary.openListings}, totalGold=${summary.totalGold.toLocaleString()}`);
  reportActiveMultipliers(sim, cfg, summary);
}
