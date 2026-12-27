(() => {
  "use strict";

  const WORLD_W = 3600;
  const WORLD_H = 2280;
  const CELL_SIZE = 180;
  const MIN_ZOOM = 0.14;
  const MAX_ZOOM = 2.2;
  const LOD_NEAR = 0.65;
  const LOD_MID = 0.32;

  const ZONES = [
    {
      id: "talking_island",
      name: "說話之島",
      lvRange: [1, 16],
      bg: "talking_island.jpg",
      color: "#3f6a48",
      x: 60, y: 60, w: 1100, h: 1020,
      mobs: ["妖魔", "妖魔弓箭手", "侏儒"],
    },
    {
      id: "silver_knight",
      name: "銀騎士村郊",
      lvRange: [14, 28],
      bg: "silver_knight.jpg",
      color: "#4a5c6e",
      x: 1250, y: 60, w: 1100, h: 1020,
      mobs: ["骷髏", "人形殭屍", "侏儒戰士"],
    },
    {
      id: "elf_forest",
      name: "妖精森林",
      lvRange: [22, 36],
      bg: "elf_forest.jpg",
      color: "#2d5a46",
      x: 2440, y: 60, w: 1100, h: 1020,
      mobs: ["夏洛伯", "妖魔弓箭手", "歐吉"],
    },
    {
      id: "giran",
      name: "奇岩荒原",
      lvRange: [30, 46],
      bg: "giran.jpg",
      color: "#6b5a42",
      x: 60, y: 1200, w: 1100, h: 1020,
      mobs: ["歐吉", "亞力安", "死亡騎士"],
    },
    {
      id: "desert",
      name: "沙漠地帶",
      lvRange: [36, 54],
      bg: "desert.jpg",
      color: "#7a613b",
      x: 1250, y: 1200, w: 1100, h: 1020,
      mobs: ["夏洛伯", "亞力安", "冰人"],
    },
    {
      id: "dragon_valley",
      name: "龍之谷",
      lvRange: [48, 70],
      bg: "dragon_valley.jpg",
      color: "#5b3238",
      x: 2440, y: 1200, w: 1100, h: 1020,
      mobs: ["死亡騎士", "巴風特", "亞力安"],
    },
  ];

  // Bridge links between adjacent zones (visual + pathing flavor)
  const LINKS = [
    [0, 1], [1, 2],
    [3, 4], [4, 5],
    [0, 3], [1, 4], [2, 5],
  ];

  const CLASS_META = {
    knight: { label: "騎士", color: "#f87171", range: 48, spriteKeys: ["knight_2hsword", "knight_f"] },
    elf:    { label: "妖精", color: "#4ade80", range: 155, spriteKeys: ["elf_f_ranged", "elf_m_melee"] },
    mage:   { label: "法師", color: "#60a5fa", range: 145, spriteKeys: ["mage_m", "mage_f"] },
    dark:   { label: "黑妖", color: "#c084fc", range: 52, spriteKeys: ["dark_m_dual", "dark_f_claw"] },
  };

  // Verified frame availability per sprite/mob folder so we never spam 404s
  const SPRITE_CFG = {
    knight_2hsword: { idle: 4, attack: 4, scaleH: 64 },
    knight_f:       { idle: 4, attack: 4, scaleH: 60 },
    elf_f_ranged:   { idle: 4, attack: 4, scaleH: 60 },
    elf_m_melee:    { idle: 4, attack: 4, scaleH: 60 },
    mage_m:         { idle: 4, attack: 4, scaleH: 62 },
    mage_f:         { idle: 4, attack: 4, scaleH: 60 },
    dark_m_dual:    { idle: 4, attack: 4, scaleH: 62 },
    dark_f_claw:    { idle: 4, attack: 4, scaleH: 60 },
    deathknight:    { idle: 4, attack: 4, run: 4, scaleH: 72 },
  };

  const MOB_CFG = {
    "妖魔":       { idle: 4, attack: 4, lv: 6,  hp: 140, atk: 12, scaleH: 54 },
    "妖魔弓箭手": { idle: 4, attack: 4, lv: 11, hp: 170, atk: 15, scaleH: 56 },
    "侏儒":       { idle: 3, attack: 4, lv: 14, hp: 200, atk: 18, scaleH: 50 },
    "骷髏":       { idle: 3, attack: 4, lv: 19, hp: 260, atk: 24, scaleH: 58 },
    "人形殭屍":   { idle: 4, attack: 0, lv: 23, hp: 310, atk: 26, scaleH: 60 },
    "侏儒戰士":   { idle: 4, attack: 4, lv: 27, hp: 360, atk: 30, scaleH: 56 },
    "夏洛伯":     { idle: 3, attack: 4, lv: 32, hp: 430, atk: 36, scaleH: 60 },
    "歐吉":       { idle: 4, attack: 4, lv: 38, hp: 560, atk: 44, scaleH: 72 },
    "亞力安":     { idle: 4, attack: 4, lv: 44, hp: 640, atk: 50, scaleH: 66 },
    "冰人":       { idle: 4, attack: 0, lv: 49, hp: 740, atk: 56, scaleH: 70 },
    "死亡騎士":   { idle: 4, attack: 4, lv: 56, hp: 920, atk: 68, scaleH: 74 },
    "巴風特":     { idle: 3, attack: 4, lv: 65, hp: 1150, atk: 82, scaleH: 82 },
  };

  const FALLBACK_NAMES = [
    "風雲再起", "不敗戰神", "蒼穹之刃", "血盟之星", "月夜妖精", "烈焰法師",
    "暗影刺客", "龍谷孤狼", "奇岩城主", "銀騎守護", "說話島主", "死騎傳說",
    "冰原獵人", "星辰大海", "無雙劍姬", "微光破曉", "亞丁旅人", "紫電青霜",
    "古魯丁浪子", "風木之影", "肯特騎士", "沙漠狂風", "傲慢攀登者", "聖光審判",
  ];

  const canvas = document.getElementById("world-canvas");
  const ctx = canvas.getContext("2d", { alpha: false });
  const elStatus = document.getElementById("asset-status");
  const elFps = document.getElementById("m-fps");
  const elMs = document.getElementById("m-ms");
  const elZoom = document.getElementById("m-zoom");
  const elLod = document.getElementById("m-lod");
  const elCounts = document.getElementById("m-counts");

  const elIns = document.getElementById("inspector");
  const elInsName = document.getElementById("ins-name");
  const elInsSub = document.getElementById("ins-sub");
  const elInsHpBar = document.getElementById("ins-hp-bar");
  const elInsHp = document.getElementById("ins-hp");
  const elInsKills = document.getElementById("ins-kills");
  const elInsZone = document.getElementById("ins-zone");
  const elInsAction = document.getElementById("ins-action");
  const btnInsFollow = document.getElementById("ins-follow");

  let viewW = 1, viewH = 1, dpr = 1;
  const cam = { x: WORLD_W / 2, y: WORLD_H / 2, zoom: 0.45 };

  const state = {
    assetBase: null,
    worldBase: null,
    paused: false,
    speed: 1,
    popCount: 104,
    dotScreenRadius: 4,
    simFrame: 0,
    players: [],
    mobs: [],
    projectiles: [],
    floats: [],
    sparks: [],
    selectedId: null,
    followSelected: false,
    simTime: 0,
    hidden: false,
    rosterPool: null,
  };

  // Asset caches
  const bgCache = new Map();     // zone.id -> { img, thumb }
  const spriteCache = new Map(); // key -> { idle: Image[], attack: Image[], run?: Image[] }
  const mobCache = new Map();    // mobName -> { idle: Image[], attack: Image[] }
  const fxCache = { arrow: [], bolt: [] };

  function rand(min, max) {
    return min + Math.random() * (max - min);
  }
  function randInt(min, max) {
    return Math.floor(rand(min, max + 1));
  }
  function pick(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
  }
  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  function probeImage(url) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(true);
      img.onerror = () => resolve(false);
      img.src = url;
    });
  }

  async function detectBases() {
    const paramBase = new URLSearchParams(location.search).get("assets");
    if (paramBase) {
      const clean = paramBase.replace(/\/+$/, "") + "/";
      state.assetBase = clean;
      state.worldBase = clean.replace(/assets\/$/, "world/");
      return true;
    }
    // GitHub root /worldsim/ -> ../assets/
    if (await probeImage("../assets/background/area/talking_island.jpg")) {
      state.assetBase = "../assets/";
      state.worldBase = "../world/";
      return true;
    }
    // Local Afei/worldsim/ -> ../QOO/assets/
    if (await probeImage("../QOO/assets/background/area/talking_island.jpg")) {
      state.assetBase = "../QOO/assets/";
      state.worldBase = "../QOO/world/";
      return true;
    }
    return false;
  }

  function loadImage(url) {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    return img;
  }

  function buildThumb(img) {
    const c = document.createElement("canvas");
    const w = 360;
    const h = Math.max(180, Math.round((img.naturalHeight / img.naturalWidth) * w));
    c.width = w;
    c.height = h;
    const tctx = c.getContext("2d");
    tctx.drawImage(img, 0, 0, w, h);
    return c;
  }

  function preloadAssets() {
    const base = state.assetBase;
    if (!base) {
      elStatus.textContent = "圖形離線模式";
      return;
    }

    let pending = 0;
    let loaded = 0;
    const track = (img, onLoad) => {
      pending++;
      const done = () => {
        loaded++;
        if (onLoad) onLoad();
        if (loaded >= pending) {
          elStatus.textContent = "素材就緒";
          elStatus.classList.add("ok");
        } else {
          elStatus.textContent = `載入素材 ${loaded}/${pending}`;
        }
      };
      if (img.complete && img.naturalWidth > 0) {
        done();
      } else {
        img.addEventListener("load", done, { once: true });
        img.addEventListener("error", done, { once: true });
      }
    };

    for (const z of ZONES) {
      const img = loadImage(`${base}background/area/${z.bg}`);
      const entry = { img, thumb: null };
      bgCache.set(z.id, entry);
      track(img, () => {
        if (img.naturalWidth > 0) entry.thumb = buildThumb(img);
      });
    }

    for (const [key, cfg] of Object.entries(SPRITE_CFG)) {
      const pack = { idle: [], attack: [], run: [] };
      for (let i = 0; i < cfg.idle; i++) {
        const im = loadImage(`${base}sprites/${key}/idle/${i}.png`);
        pack.idle.push(im);
        track(im);
      }
      for (let i = 0; i < cfg.attack; i++) {
        const im = loadImage(`${base}sprites/${key}/attack/${i}.png`);
        pack.attack.push(im);
        track(im);
      }
      if (cfg.run) {
        for (let i = 0; i < cfg.run; i++) {
          const im = loadImage(`${base}sprites/${key}/run/${i}.png`);
          pack.run.push(im);
          track(im);
        }
      }
      spriteCache.set(key, pack);
    }

    for (const [mobName, cfg] of Object.entries(MOB_CFG)) {
      const pack = { idle: [], attack: [] };
      const enc = encodeURIComponent(mobName);
      for (let i = 0; i < cfg.idle; i++) {
        const im = loadImage(`${base}anim/${enc}/idle_${i}.png`);
        pack.idle.push(im);
        track(im);
      }
      for (let i = 0; i < cfg.attack; i++) {
        const im = loadImage(`${base}anim/${enc}/attack_${i}.png`);
        pack.attack.push(im);
        track(im);
      }
      mobCache.set(mobName, pack);
    }

    for (let i = 0; i < 4; i++) {
      const imA = loadImage(`${base}fx/${encodeURIComponent("三重矢")}/fx-0_${i}.png`);
      fxCache.arrow.push(imA);
      track(imA);
      const imB = loadImage(`${base}fx/${encodeURIComponent("光箭")}/167-0_${i}.png`);
      fxCache.bolt.push(imB);
      track(imB);
    }
  }

  async function tryLoadWorldRoster() {
    if (!state.worldBase || location.protocol === "file:") return;
    try {
      const res = await fetch(`${state.worldBase}latest.json`, { cache: "no-cache" });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.bots) && data.bots.length) {
        state.rosterPool = data.bots.map((b) => ({
          name: b.char?.name || `冒險者${b.botId}`,
          cls: CLASS_META[b.char?.cls] ? b.char.cls : "knight",
          level: b.char?.level || 20,
          kills: b.char?.kills || 0,
        }));
        // Update existing player names/levels smoothly if same count
        state.players.forEach((p, idx) => {
          const r = state.rosterPool[idx % state.rosterPool.length];
          p.name = idx < state.rosterPool.length ? r.name : `${r.name}#${idx + 1}`;
          p.cls = r.cls;
          p.lv = r.level;
          p.spriteKey = pickSpriteForPlayer(p.cls, p.lv);
        });
      }
    } catch {
      // Optional enhancement; ignore offline/CORS failures silently
    }
  }

  function pickZoneForLevel(lv) {
    const matches = ZONES.filter((z) => lv >= z.lvRange[0] - 4 && lv <= z.lvRange[1] + 6);
    return matches.length ? pick(matches) : ZONES[clamp(Math.floor(lv / 12), 0, ZONES.length - 1)];
  }

  function pickSpriteForPlayer(cls, lv) {
    if (lv >= 52 && Math.random() < 0.55) return "deathknight";
    return pick(CLASS_META[cls].spriteKeys);
  }

  function createPlayer(idx) {
    const classes = Object.keys(CLASS_META);
    const poolItem = state.rosterPool ? state.rosterPool[idx % state.rosterPool.length] : null;
    const cls = poolItem ? poolItem.cls : classes[idx % classes.length];
    const lv = poolItem ? poolItem.level : randInt(6, 62);
    const baseName = poolItem
      ? (idx < state.rosterPool.length ? poolItem.name : `${poolItem.name}#${idx + 1}`)
      : (idx < FALLBACK_NAMES.length ? FALLBACK_NAMES[idx] : `${CLASS_META[cls].label}_${idx + 1}`);
    const zone = pickZoneForLevel(lv);
    const maxHp = 180 + lv * 18;

    return {
      id: `p_${idx}`,
      name: baseName,
      cls,
      lv,
      spriteKey: pickSpriteForPlayer(cls, lv),
      zoneId: zone.id,
      x: rand(zone.x + 70, zone.x + zone.w - 70),
      y: rand(zone.y + 90, zone.y + zone.h - 70),
      tx: 0,
      ty: 0,
      dir: Math.random() < 0.5 ? 1 : -1,
      hp: maxHp,
      maxHp,
      atk: 24 + lv * 2.1,
      spd: rand(75, 110),
      cd: rand(0, 0.7),
      atkAnimT: 0,
      hurtT: 0,
      state: "roam", // roam | chase | attack | rest
      actionText: "巡邏索敵中",
      targetMob: null,
      kills: poolItem ? poolItem.kills : randInt(0, 120),
      animSeed: Math.random() * 10,
      bobPhase: Math.random() * Math.PI * 2,
    };
  }

  function spawnMob(zone, id) {
    const mobName = pick(zone.mobs);
    const cfg = MOB_CFG[mobName];
    return {
      id,
      name: mobName,
      zoneId: zone.id,
      x: rand(zone.x + 70, zone.x + zone.w - 70),
      y: rand(zone.y + 90, zone.y + zone.h - 70),
      homeX: 0,
      homeY: 0,
      dir: Math.random() < 0.5 ? 1 : -1,
      lv: cfg.lv,
      hp: cfg.hp,
      maxHp: cfg.hp,
      atk: cfg.atk,
      cd: rand(0, 1.0),
      atkAnimT: 0,
      hurtT: 0,
      deadT: 0,
      respawnT: 0,
      animSeed: Math.random() * 10,
      aggroPlayer: null,
    };
  }

  function populateWorld(count) {
    state.popCount = count;
    state.players = [];
    state.mobs = [];
    state.projectiles = [];
    state.floats = [];
    state.sparks = [];

    for (let i = 0; i < count; i++) {
      const p = createPlayer(i);
      p.tx = p.x;
      p.ty = p.y;
      state.players.push(p);
    }

    const mobTargetCount = Math.max(48, Math.round(count * 1.45));
    const perZone = Math.ceil(mobTargetCount / ZONES.length);
    let mid = 0;
    for (const z of ZONES) {
      for (let i = 0; i < perZone; i++) {
        const m = spawnMob(z, `m_${mid++}`);
        m.homeX = m.x;
        m.homeY = m.y;
        state.mobs.push(m);
      }
    }

    if (state.selectedId && !state.players.some((p) => p.id === state.selectedId)) {
      selectPlayer(state.players[0] || null);
    }
    updateHudCounts();
  }

  // Spatial Hash Grid for O(1) neighbor search
  const grid = new Map();
  function rebuildMobGrid() {
    grid.clear();
    for (let i = 0; i < state.mobs.length; i++) {
      const m = state.mobs[i];
      if (m.hp <= 0) continue;
      const gx = Math.floor(m.x / CELL_SIZE);
      const gy = Math.floor(m.y / CELL_SIZE);
      const key = (gx << 16) ^ gy;
      let bucket = grid.get(key);
      if (!bucket) {
        bucket = [];
        grid.set(key, bucket);
      }
      bucket.push(m);
    }
  }

  function findNearestMob(p, maxDist) {
    const cx = Math.floor(p.x / CELL_SIZE);
    const cy = Math.floor(p.y / CELL_SIZE);
    const rCells = Math.ceil(maxDist / CELL_SIZE);
    let best = null;
    let bestD2 = maxDist * maxDist;

    for (let dx = -rCells; dx <= rCells; dx++) {
      for (let dy = -rCells; dy <= rCells; dy++) {
        const bucket = grid.get(((cx + dx) << 16) ^ (cy + dy));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const m = bucket[i];
          if (m.hp <= 0) continue;
          const d2 = (m.x - p.x) ** 2 + (m.y - p.y) ** 2;
          if (d2 < bestD2) {
            bestD2 = d2;
            best = m;
          }
        }
      }
    }
    return best;
  }

  function getZoneById(id) {
    return ZONES.find((z) => z.id === id) || ZONES[0];
  }

  function stepSimulation(dt) {
    const scaledDt = dt * state.speed;
    state.simTime += scaledDt;
    state.simFrame += 1;
    rebuildMobGrid();

    const lod = getLodTier();
    const searchStride = state.players.length > 900 ? 4 : state.players.length > 350 ? 2 : 1;

    // Update players
    for (let i = 0; i < state.players.length; i++) {
      const p = state.players[i];
      p.cd = Math.max(0, p.cd - scaledDt);
      p.atkAnimT = Math.max(0, p.atkAnimT - scaledDt);
      p.hurtT = Math.max(0, p.hurtT - scaledDt);

      // Sims-like recovery when low HP
      if (p.state === "rest") {
        p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.24 * scaledDt);
        p.actionText = "休息喝紅水中";
        if (p.hp >= p.maxHp * 0.92) {
          p.state = "roam";
        }
        continue;
      }

      if (p.hp < p.maxHp * 0.22) {
        p.state = "rest";
        p.targetMob = null;
        p.actionText = "血量見底，回氣補血";
        continue;
      }

      // Passive HP regen
      p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.015 * scaledDt);

      if ((!p.targetMob || p.targetMob.hp <= 0) && (searchStride === 1 || (i + state.simFrame) % searchStride === 0)) {
        p.targetMob = findNearestMob(p, 540);
      }

      const range = CLASS_META[p.cls].range;

      if (p.targetMob) {
        const m = p.targetMob;
        const dx = m.x - p.x;
        const dy = m.y - p.y;
        const dist = Math.hypot(dx, dy) || 1;
        p.dir = dx >= 0 ? 1 : -1;

        if (dist > range) {
          p.state = "chase";
          p.actionText = `追擊 ${m.name}`;
          const step = Math.min(dist - range * 0.85, p.spd * scaledDt);
          p.x += (dx / dist) * step;
          p.y += (dy / dist) * step;
          p.bobPhase += scaledDt * 12;
        } else {
          p.state = "attack";
          p.actionText = `正在攻擊 ${m.name}`;
          if (p.cd <= 0) {
            p.cd = p.cls === "dark" ? 0.58 : p.cls === "elf" ? 0.72 : 0.84;
            p.atkAnimT = 0.42;
            const crit = Math.random() < 0.16;
            const dmg = Math.round(p.atk * rand(0.85, 1.18) * (crit ? 1.65 : 1));
            m.hp = Math.max(0, m.hp - dmg);
            m.hurtT = 0.18;
            m.aggroPlayer = p;

            if (lod === "near") {
              if (p.cls === "elf" || p.cls === "mage") {
                state.projectiles.push({
                  x: p.x,
                  y: p.y - 26,
                  tx: m.x,
                  ty: m.y - 24,
                  t: 0,
                  dur: 0.18,
                  kind: p.cls === "elf" ? "arrow" : "bolt",
                });
              }
              if (state.floats.length < 90) {
                state.floats.push({
                  x: m.x + rand(-10, 10),
                  y: m.y - 46,
                  text: crit ? `${dmg}!` : `${dmg}`,
                  color: crit ? "#ffd447" : "#ffffff",
                  t: 0,
                  dur: 0.65,
                  big: crit,
                });
              }
            } else if (lod === "far" && state.sparks.length < 140) {
              state.sparks.push({ x: (p.x + m.x) * 0.5, y: (p.y + m.y) * 0.5, t: 0, dur: 0.25 });
            }

            if (m.hp <= 0) {
              m.deadT = 0.45;
              m.respawnT = rand(2.5, 5.5);
              p.kills += 1;
              p.targetMob = null;
              if (Math.random() < 0.08 && p.lv < 70) {
                p.lv += 1;
                p.maxHp += 18;
                p.hp = p.maxHp;
                p.atk += 2.2;
                p.spriteKey = pickSpriteForPlayer(p.cls, p.lv);
              }
            }
          }
        }
      } else {
        // Roam or occasionally migrate to a zone suited for current level
        p.state = "roam";
        const dtx = p.tx - p.x;
        const dty = p.ty - p.y;
        const dist = Math.hypot(dtx, dty);
        if (dist < 16) {
          const targetZone = Math.random() < 0.22 ? pickZoneForLevel(p.lv) : getZoneById(p.zoneId);
          p.zoneId = targetZone.id;
          p.tx = rand(targetZone.x + 80, targetZone.x + targetZone.w - 80);
          p.ty = rand(targetZone.y + 100, targetZone.y + targetZone.h - 80);
          p.actionText = `前往 ${targetZone.name}`;
        } else {
          p.dir = dtx >= 0 ? 1 : -1;
          const step = Math.min(dist, p.spd * scaledDt);
          p.x += (dtx / dist) * step;
          p.y += (dty / dist) * step;
          p.bobPhase += scaledDt * 11;
        }
      }
    }

    // Update mobs
    for (let i = 0; i < state.mobs.length; i++) {
      const m = state.mobs[i];
      m.hurtT = Math.max(0, m.hurtT - scaledDt);
      m.atkAnimT = Math.max(0, m.atkAnimT - scaledDt);

      if (m.hp <= 0) {
        if (m.deadT > 0) {
          m.deadT = Math.max(0, m.deadT - scaledDt);
        } else {
          m.respawnT -= scaledDt;
          if (m.respawnT <= 0) {
            const z = getZoneById(m.zoneId);
            const fresh = spawnMob(z, m.id);
            Object.assign(m, fresh, { homeX: fresh.x, homeY: fresh.y });
          }
        }
        continue;
      }

      m.cd = Math.max(0, m.cd - scaledDt);
      const tgt = m.aggroPlayer;
      if (tgt && tgt.hp > 0 && tgt.state !== "rest") {
        const dx = tgt.x - m.x;
        const dy = tgt.y - m.y;
        const dist = Math.hypot(dx, dy) || 1;
        m.dir = dx >= 0 ? 1 : -1;
        if (dist > 52 && dist < 420) {
          const step = Math.min(dist - 46, 52 * scaledDt);
          m.x += (dx / dist) * step;
          m.y += (dy / dist) * step;
        } else if (dist <= 56 && m.cd <= 0) {
          m.cd = 1.25;
          m.atkAnimT = 0.35;
          const dmg = Math.round(m.atk * rand(0.75, 1.1));
          tgt.hp = Math.max(1, tgt.hp - dmg);
          tgt.hurtT = 0.14;
        } else if (dist >= 420) {
          m.aggroPlayer = null;
        }
      } else {
        m.aggroPlayer = null;
        // Gentle idle drift near home
        const dx = m.homeX - m.x;
        const dy = m.homeY - m.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 140) {
          m.x += (dx / dist) * 30 * scaledDt;
          m.y += (dy / dist) * 30 * scaledDt;
        }
      }
    }

    // Update projectiles, floats, sparks
    for (let i = state.projectiles.length - 1; i >= 0; i--) {
      state.projectiles[i].t += scaledDt;
      if (state.projectiles[i].t >= state.projectiles[i].dur) state.projectiles.splice(i, 1);
    }
    for (let i = state.floats.length - 1; i >= 0; i--) {
      state.floats[i].t += scaledDt;
      if (state.floats[i].t >= state.floats[i].dur) state.floats.splice(i, 1);
    }
    for (let i = state.sparks.length - 1; i >= 0; i--) {
      state.sparks[i].t += scaledDt;
      if (state.sparks[i].t >= state.sparks[i].dur) state.sparks.splice(i, 1);
    }

    // Smooth camera follow
    if (state.followSelected && state.selectedId) {
      const sel = state.players.find((p) => p.id === state.selectedId);
      if (sel) {
        const lerp = 1 - Math.exp(-8 * dt);
        cam.x += (sel.x - cam.x) * lerp;
        cam.y += (sel.y - cam.y) * lerp;
      }
    }
  }

  function getLodTier() {
    if (cam.zoom >= LOD_NEAR) return "near";
    if (cam.zoom >= LOD_MID) return "mid";
    return "far";
  }

  function getViewBounds() {
    const halfW = viewW / (2 * cam.zoom);
    const halfH = viewH / (2 * cam.zoom);
    return {
      left: cam.x - halfW,
      right: cam.x + halfW,
      top: cam.y - halfH,
      bottom: cam.y + halfH,
    };
  }

  function drawSpriteFrame(img, x, y, targetH, flipX, alpha = 1) {
    if (!img || !img.complete || img.naturalWidth === 0) return false;
    const scale = targetH / img.naturalHeight;
    const w = img.naturalWidth * scale;
    const h = targetH;
    ctx.save();
    if (alpha < 1) ctx.globalAlpha = alpha;
    ctx.translate(x, y);
    if (flipX) ctx.scale(-1, 1);
    ctx.drawImage(img, -w * 0.5, -h, w, h);
    ctx.restore();
    return true;
  }

  function renderWorld() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#080b10";
    ctx.fillRect(0, 0, viewW, viewH);

    ctx.save();
    ctx.translate(viewW * 0.5, viewH * 0.5);
    ctx.scale(cam.zoom, cam.zoom);
    ctx.translate(-cam.x, -cam.y);

    const bounds = getViewBounds();
    const lod = getLodTier();

    // 1. Draw connecting bridges/roads between zones
    ctx.strokeStyle = "#2b251c";
    ctx.lineWidth = 44;
    ctx.lineCap = "round";
    for (const [aIdx, bIdx] of LINKS) {
      const a = ZONES[aIdx];
      const b = ZONES[bIdx];
      ctx.beginPath();
      ctx.moveTo(a.x + a.w * 0.5, a.y + a.h * 0.5);
      ctx.lineTo(b.x + b.w * 0.5, b.y + b.h * 0.5);
      ctx.stroke();
    }

    // 2. Draw visible zone grounds (Viewport Culled!)
    const zoneCounts = new Map();
    if (lod === "far") {
      for (const p of state.players) {
        zoneCounts.set(p.zoneId, (zoneCounts.get(p.zoneId) || 0) + 1);
      }
    }

    for (const z of ZONES) {
      if (z.x + z.w < bounds.left || z.x > bounds.right || z.y + z.h < bounds.top || z.y > bounds.bottom) {
        continue;
      }
      const bg = bgCache.get(z.id);
      const useThumb = cam.zoom < 0.45 && bg?.thumb;
      if (useThumb) {
        ctx.drawImage(bg.thumb, z.x, z.y, z.w, z.h);
      } else if (bg?.img?.complete && bg.img.naturalWidth > 0) {
        ctx.drawImage(bg.img, z.x, z.y, z.w, z.h);
      } else {
        ctx.fillStyle = z.color;
        ctx.fillRect(z.x, z.y, z.w, z.h);
      }

      // Subtle dark scrim so characters pop on top of area illustrations
      ctx.fillStyle = "rgba(8, 11, 16, 0.32)";
      ctx.fillRect(z.x, z.y, z.w, z.h);

      ctx.strokeStyle = "rgba(230, 184, 76, 0.35)";
      ctx.lineWidth = Math.max(2, 2.5 / cam.zoom);
      ctx.strokeRect(z.x, z.y, z.w, z.h);

      // Zone banner
      const labelScale = lod === "far" ? 3.2 : 1.15;
      ctx.save();
      ctx.font = `700 ${Math.round(22 * labelScale)}px system-ui, sans-serif`;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillStyle = "rgba(10, 14, 22, 0.72)";
      const title = lod === "far"
        ? `${z.name} (${zoneCounts.get(z.id) || 0}人)`
        : `${z.name} Lv.${z.lvRange[0]}~${z.lvRange[1]}`;
      const tw = ctx.measureText(title).width;
      ctx.fillRect(z.x + 16, z.y + 16, tw + 24, 34 * labelScale);
      ctx.fillStyle = "#f2cf72";
      ctx.fillText(title, z.x + 28, z.y + 22);
      ctx.restore();
    }

    // 3. Draw Mobs & Players with Viewport Culling + LOD
    const pad = 120;
    const cLeft = bounds.left - pad;
    const cRight = bounds.right + pad;
    const cTop = bounds.top - pad;
    const cBottom = bounds.bottom + pad;

    if (lod === "far") {
      // Batched Far LOD: 1 draw call for mobs + 4 calls for player classes + 1 for sparks
      const pRadius = clamp(state.dotScreenRadius / cam.zoom, 4, 34);
      const mRadius = Math.max(3.5, pRadius * 0.72);

      ctx.fillStyle = "rgba(248, 113, 113, 0.78)";
      ctx.beginPath();
      for (let i = 0; i < state.mobs.length; i++) {
        const m = state.mobs[i];
        if (m.hp <= 0 || m.x < cLeft || m.x > cRight || m.y < cTop || m.y > cBottom) continue;
        ctx.moveTo(m.x + mRadius, m.y);
        ctx.arc(m.x, m.y, mRadius, 0, Math.PI * 2);
      }
      ctx.fill();

      const buckets = { knight: [], elf: [], mage: [], dark: [] };
      let selPlayer = null;
      for (let i = 0; i < state.players.length; i++) {
        const p = state.players[i];
        if (p.x < cLeft || p.x > cRight || p.y < cTop || p.y > cBottom) continue;
        if (p.id === state.selectedId) selPlayer = p;
        buckets[p.cls].push(p);
      }

      for (const [cls, list] of Object.entries(buckets)) {
        if (!list.length) continue;
        ctx.fillStyle = CLASS_META[cls].color;
        ctx.beginPath();
        for (let i = 0; i < list.length; i++) {
          const p = list[i];
          ctx.moveTo(p.x + pRadius, p.y);
          ctx.arc(p.x, p.y, pRadius, 0, Math.PI * 2);
        }
        ctx.fill();
      }

      if (selPlayer) {
        const sr = pRadius * 1.65;
        ctx.fillStyle = CLASS_META[selPlayer.cls].color;
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = Math.max(2.5, 2.5 / cam.zoom);
        ctx.beginPath();
        ctx.arc(selPlayer.x, selPlayer.y, sr, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // Batched combat sparks
      if (state.sparks.length) {
        ctx.fillStyle = "#fde047";
        ctx.beginPath();
        for (let i = 0; i < state.sparks.length; i++) {
          const s = state.sparks[i];
          const r = pRadius * 1.45 * (1 - s.t / s.dur);
          ctx.moveTo(s.x + r, s.y);
          ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
        }
        ctx.fill();
      }
    } else {
      // Near & Mid LOD: collect visible entities, Y-sort for natural 2.5D depth
      const drawables = [];
      for (let i = 0; i < state.mobs.length; i++) {
        const m = state.mobs[i];
        if (m.hp <= 0 && m.deadT <= 0) continue;
        if (m.x < cLeft || m.x > cRight || m.y < cTop || m.y > cBottom) continue;
        drawables.push({ kind: "mob", y: m.y, ref: m });
      }
      for (let i = 0; i < state.players.length; i++) {
        const p = state.players[i];
        if (p.x < cLeft || p.x > cRight || p.y < cTop || p.y > cBottom) continue;
        drawables.push({ kind: "player", y: p.y, ref: p });
      }
      drawables.sort((a, b) => a.y - b.y);

      const fpsRate = lod === "near" ? 8 : 3;
      const MAX_SPRITES = 150;
      let spriteCount = 0;

      for (let i = 0; i < drawables.length; i++) {
        const item = drawables[i];
        const isSelectedItem = item.kind === "player" && item.ref.id === state.selectedId;
        if (spriteCount >= MAX_SPRITES && !isSelectedItem) {
          // Crowd fallback: draw lightweight dot when too many entities are in one zoomed-in frame
          const e = item.ref;
          ctx.fillStyle = item.kind === "mob" ? "rgba(248, 113, 113, 0.8)" : CLASS_META[e.cls].color;
          ctx.beginPath();
          ctx.arc(e.x, e.y - 12, item.kind === "mob" ? 7 : 9, 0, Math.PI * 2);
          ctx.fill();
          continue;
        }
        spriteCount++;
        if (item.kind === "mob") {
          const m = item.ref;
          const pack = mobCache.get(m.name);
          const cfg = MOB_CFG[m.name];
          const isAtk = m.atkAnimT > 0 && pack?.attack?.length;
          const frames = isAtk ? pack.attack : pack?.idle;
          const fIdx = frames && frames.length
            ? Math.floor((state.simTime + m.animSeed) * fpsRate) % frames.length
            : 0;
          const img = frames?.[fIdx];
          const alpha = m.hp <= 0 ? clamp(m.deadT / 0.45, 0, 1) : 1;

          // Ground shadow
          ctx.fillStyle = "rgba(0,0,0,0.4)";
          ctx.beginPath();
          ctx.ellipse(m.x, m.y, 18, 7, 0, 0, Math.PI * 2);
          ctx.fill();

          const lunge = m.atkAnimT > 0 && !isAtk ? m.dir * Math.sin(m.atkAnimT * 18) * 6 : 0;
          if (!drawSpriteFrame(img, m.x + lunge, m.y, cfg.scaleH, m.dir > 0, alpha)) {
            ctx.fillStyle = m.hurtT > 0 ? "#ffffff" : "#ef4444";
            ctx.beginPath();
            ctx.arc(m.x, m.y - 20, 14, 0, Math.PI * 2);
            ctx.fill();
          }

          if (m.hp > 0 && (m.hp < m.maxHp || lod === "near")) {
            const bw = 38;
            const ratio = m.hp / m.maxHp;
            ctx.fillStyle = "rgba(0,0,0,0.72)";
            ctx.fillRect(m.x - bw * 0.5, m.y - cfg.scaleH - 10, bw, 5);
            ctx.fillStyle = "#ef4444";
            ctx.fillRect(m.x - bw * 0.5, m.y - cfg.scaleH - 10, bw * ratio, 5);
          }
        } else {
          const p = item.ref;
          const isSel = p.id === state.selectedId;
          const cfg = SPRITE_CFG[p.spriteKey];
          const pack = spriteCache.get(p.spriteKey);
          const isAtk = p.atkAnimT > 0 && pack?.attack?.length;
          const isRun = (p.state === "roam" || p.state === "chase") && pack?.run?.length;
          const frames = isAtk ? pack.attack : isRun ? pack.run : pack?.idle;
          const fIdx = frames && frames.length
            ? Math.floor((state.simTime + p.animSeed) * (isAtk ? 10 : fpsRate)) % frames.length
            : 0;
          const img = frames?.[fIdx];
          const bobY = (p.state === "roam" || p.state === "chase") ? Math.abs(Math.sin(p.bobPhase)) * 4 : 0;

          if (isSel) {
            ctx.strokeStyle = "#fde047";
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.ellipse(p.x, p.y, 24, 10, 0, 0, Math.PI * 2);
            ctx.stroke();
          }

          ctx.fillStyle = "rgba(0,0,0,0.42)";
          ctx.beginPath();
          ctx.ellipse(p.x, p.y, 17, 6.5, 0, 0, Math.PI * 2);
          ctx.fill();

          if (!drawSpriteFrame(img, p.x, p.y - bobY, cfg.scaleH, p.dir < 0, p.state === "rest" ? 0.72 : 1)) {
            ctx.fillStyle = CLASS_META[p.cls].color;
            ctx.beginPath();
            ctx.arc(p.x, p.y - 22, 13, 0, Math.PI * 2);
            ctx.fill();
          }

          // HP bar
          if (lod === "near" || p.hp < p.maxHp || isSel) {
            const bw = 42;
            ctx.fillStyle = "rgba(0,0,0,0.72)";
            ctx.fillRect(p.x - bw * 0.5, p.y - cfg.scaleH - 12, bw, 5);
            ctx.fillStyle = p.state === "rest" ? "#facc15" : "#4ade80";
            ctx.fillRect(p.x - bw * 0.5, p.y - cfg.scaleH - 12, bw * (p.hp / p.maxHp), 5);
          }

          // Nameplate (only Near LOD or Selected player)
          if (lod === "near" || isSel) {
            ctx.font = "600 12px system-ui, sans-serif";
            ctx.textAlign = "center";
            ctx.textBaseline = "bottom";
            ctx.lineWidth = 3;
            ctx.strokeStyle = "rgba(0,0,0,0.85)";
            const tag = `${p.name} Lv.${p.lv}`;
            ctx.strokeText(tag, p.x, p.y - cfg.scaleH - 15);
            ctx.fillStyle = isSel ? "#fde047" : "#f1f5f9";
            ctx.fillText(tag, p.x, p.y - cfg.scaleH - 15);
          }
        }
      }

      // Projectiles & Floating Damage (Near LOD)
      if (lod === "near") {
        for (let i = 0; i < state.projectiles.length; i++) {
          const pr = state.projectiles[i];
          const u = pr.t / pr.dur;
          const px = pr.x + (pr.tx - pr.x) * u;
          const py = pr.y + (pr.ty - pr.y) * u;
          const arr = fxCache[pr.kind];
          const im = arr[Math.floor(u * arr.length) % arr.length];
          if (im && im.complete && im.naturalWidth > 0) {
            const angle = Math.atan2(pr.ty - pr.y, pr.tx - pr.x);
            ctx.save();
            ctx.translate(px, py);
            ctx.rotate(angle);
            ctx.drawImage(im, -20, -20, 40, 40);
            ctx.restore();
          } else {
            ctx.fillStyle = pr.kind === "bolt" ? "#60a5fa" : "#a3e635";
            ctx.beginPath();
            ctx.arc(px, py, 5, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        for (let i = 0; i < state.floats.length; i++) {
          const f = state.floats[i];
          const u = f.t / f.dur;
          ctx.save();
          ctx.globalAlpha = 1 - u * u;
          ctx.font = `800 ${f.big ? 17 : 13}px system-ui, sans-serif`;
          ctx.lineWidth = 3;
          ctx.strokeStyle = "rgba(0,0,0,0.88)";
          ctx.strokeText(f.text, f.x, f.y - u * 26);
          ctx.fillStyle = f.color;
          ctx.fillText(f.text, f.x, f.y - u * 26);
          ctx.restore();
        }
      }
    }

    ctx.restore();
  }

  function resizeCanvas() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    viewW = canvas.clientWidth || window.innerWidth;
    viewH = canvas.clientHeight || window.innerHeight;
    canvas.width = Math.round(viewW * dpr);
    canvas.height = Math.round(viewH * dpr);
  }

  function zoomAt(screenX, screenY, newZoom) {
    const z = clamp(newZoom, MIN_ZOOM, MAX_ZOOM);
    const wx = (screenX - viewW * 0.5) / cam.zoom + cam.x;
    const wy = (screenY - viewH * 0.5) / cam.zoom + cam.y;
    cam.zoom = z;
    cam.x = clamp(wx - (screenX - viewW * 0.5) / cam.zoom, 0, WORLD_W);
    cam.y = clamp(wy - (screenY - viewH * 0.5) / cam.zoom, 0, WORLD_H);
  }

  function fitOverview() {
    const pad = 0.92;
    cam.zoom = clamp(Math.min((viewW * pad) / WORLD_W, (viewH * pad) / WORLD_H), MIN_ZOOM, MAX_ZOOM);
    cam.x = WORLD_W * 0.5;
    cam.y = WORLD_H * 0.5;
    state.followSelected = false;
    btnInsFollow.classList.remove("active");
  }

  function screenToWorld(sx, sy) {
    return {
      x: (sx - viewW * 0.5) / cam.zoom + cam.x,
      y: (sy - viewH * 0.5) / cam.zoom + cam.y,
    };
  }

  function selectPlayer(p) {
    if (!p) {
      state.selectedId = null;
      state.followSelected = false;
      elIns.classList.add("hidden");
      return;
    }
    state.selectedId = p.id;
    elIns.classList.remove("hidden");
    updateInspector(p);
  }

  function updateInspector(p) {
    if (!p) return;
    const z = getZoneById(p.zoneId);
    elInsName.textContent = p.name;
    elInsSub.textContent = `${CLASS_META[p.cls].label} · Lv.${p.lv}`;
    elInsHpBar.style.width = `${Math.round((p.hp / p.maxHp) * 100)}%`;
    elInsHp.textContent = `HP ${Math.round(p.hp)}/${p.maxHp}`;
    elInsKills.textContent = `擊殺 ${p.kills}`;
    elInsZone.textContent = z.name;
    elInsAction.textContent = p.actionText;
    btnInsFollow.classList.toggle("active", state.followSelected);
  }

  function updateHudCounts() {
    const aliveMobs = state.mobs.reduce((acc, m) => acc + (m.hp > 0 ? 1 : 0), 0);
    elCounts.textContent = `${state.players.length} 玩家 / ${aliveMobs} 怪`;
  }

  // Pointer Events: Pan + Pinch-to-zoom + Tap to select
  const pointers = new Map();
  let dragMoved = false;
  let downPos = null;
  let lastPinchDist = 0;

  canvas.addEventListener("pointerdown", (e) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) {
      dragMoved = false;
      downPos = { x: e.clientX, y: e.clientY };
      canvas.classList.add("dragging");
    } else if (pointers.size === 2) {
      dragMoved = true;
      const pts = [...pointers.values()];
      lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
    }
  });

  canvas.addEventListener("pointermove", (e) => {
    const prev = pointers.get(e.pointerId);
    if (!prev) return;
    const curr = { x: e.clientX, y: e.clientY };
    pointers.set(e.pointerId, curr);

    if (pointers.size === 1) {
      const dx = curr.x - prev.x;
      const dy = curr.y - prev.y;
      if (downPos && Math.hypot(curr.x - downPos.x, curr.y - downPos.y) > 6) {
        dragMoved = true;
      }
      if (dragMoved) {
        state.followSelected = false;
        btnInsFollow.classList.remove("active");
        cam.x = clamp(cam.x - dx / cam.zoom, 0, WORLD_W);
        cam.y = clamp(cam.y - dy / cam.zoom, 0, WORLD_H);
      }
    } else if (pointers.size === 2) {
      const pts = [...pointers.values()];
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
      const midX = (pts[0].x + pts[1].x) * 0.5;
      const midY = (pts[0].y + pts[1].y) * 0.5;
      const ratio = dist / lastPinchDist;
      lastPinchDist = dist;
      state.followSelected = false;
      btnInsFollow.classList.remove("active");
      zoomAt(midX, midY, cam.zoom * ratio);
    }
  });

  function onPointerEnd(e) {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    if (pointers.size === 0) {
      canvas.classList.remove("dragging");
      if (!dragMoved && downPos) {
        const wpt = screenToWorld(e.clientX, e.clientY);
        const hitRadius = Math.max(36, 26 / cam.zoom);
        let best = null;
        let bestD2 = hitRadius * hitRadius;
        for (const p of state.players) {
          const d2 = (p.x - wpt.x) ** 2 + (p.y - 24 - wpt.y) ** 2;
          if (d2 < bestD2) {
            bestD2 = d2;
            best = p;
          }
        }
        if (best) selectPlayer(best);
      }
      downPos = null;
    } else if (pointers.size === 1) {
      const only = [...pointers.values()][0];
      downPos = { x: only.x, y: only.y };
    }
  }

  canvas.addEventListener("pointerup", onPointerEnd);
  canvas.addEventListener("pointercancel", onPointerEnd);

  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    const factor = Math.exp(-e.deltaY * 0.0012);
    zoomAt(e.clientX, e.clientY, cam.zoom * factor);
  }, { passive: false });

  // UI Buttons
  document.getElementById("btn-zoom-in").addEventListener("click", () => zoomAt(viewW * 0.5, viewH * 0.5, cam.zoom * 1.35));
  document.getElementById("btn-zoom-out").addEventListener("click", () => zoomAt(viewW * 0.5, viewH * 0.5, cam.zoom / 1.35));
  document.getElementById("btn-overview").addEventListener("click", fitOverview);

  document.getElementById("btn-follow-rand").addEventListener("click", () => {
    const p = pick(state.players);
    if (!p) return;
    state.followSelected = true;
    selectPlayer(p);
    cam.x = p.x;
    cam.y = p.y;
    if (cam.zoom < 0.85) cam.zoom = 1.0;
  });

  const SPEEDS = [1, 2, 4];
  const btnSpeed = document.getElementById("btn-speed");
  btnSpeed.addEventListener("click", () => {
    const idx = (SPEEDS.indexOf(state.speed) + 1) % SPEEDS.length;
    state.speed = SPEEDS[idx];
    btnSpeed.textContent = `${state.speed}x`;
  });

  const btnPause = document.getElementById("btn-pause");
  btnPause.addEventListener("click", () => {
    state.paused = !state.paused;
    btnPause.textContent = state.paused ? "繼續" : "暫停";
    btnPause.classList.toggle("active", state.paused);
  });

  const btnPop = document.getElementById("btn-pop");
  const popSheet = document.getElementById("pop-sheet");
  const inpPop = document.getElementById("inp-pop");
  const rngDot = document.getElementById("rng-dot");
  const lblDot = document.getElementById("lbl-dot");

  function applyPopCount(raw) {
    const n = clamp(Math.round(Number(raw) || 104), 1, 5000);
    inpPop.value = String(n);
    btnPop.textContent = `${n} 人 ▾`;
    populateWorld(n);
  }

  btnPop.addEventListener("click", () => {
    helpSheet.classList.add("hidden");
    popSheet.classList.toggle("hidden");
  });
  document.getElementById("pop-close").addEventListener("click", () => popSheet.classList.add("hidden"));
  document.querySelectorAll(".pop-preset").forEach((btn) => {
    btn.addEventListener("click", () => {
      applyPopCount(btn.dataset.pop);
      popSheet.classList.add("hidden");
    });
  });
  document.getElementById("pop-form").addEventListener("submit", (e) => {
    e.preventDefault();
    applyPopCount(inpPop.value);
    popSheet.classList.add("hidden");
  });
  rngDot.addEventListener("input", () => {
    state.dotScreenRadius = Number(rngDot.value) || 4;
    lblDot.textContent = String(state.dotScreenRadius);
  });

  document.getElementById("ins-close").addEventListener("click", () => selectPlayer(null));
  btnInsFollow.addEventListener("click", () => {
    state.followSelected = !state.followSelected;
    btnInsFollow.classList.toggle("active", state.followSelected);
    if (state.followSelected && cam.zoom < 0.75) {
      zoomAt(viewW * 0.5, viewH * 0.5, 0.95);
    }
  });
  document.getElementById("ins-next").addEventListener("click", () => {
    if (!state.players.length) return;
    const cur = state.players.findIndex((p) => p.id === state.selectedId);
    const next = state.players[(cur + 1) % state.players.length];
    selectPlayer(next);
    if (state.followSelected) {
      cam.x = next.x;
      cam.y = next.y;
    }
  });

  const helpSheet = document.getElementById("help-sheet");
  document.getElementById("btn-help").addEventListener("click", () => {
    popSheet.classList.add("hidden");
    helpSheet.classList.toggle("hidden");
  });
  document.getElementById("help-close").addEventListener("click", () => helpSheet.classList.add("hidden"));

  // Main Animation Loop + FPS Metrics
  let lastTs = performance.now();
  let fpsFrames = 0;
  let fpsTimer = 0;
  let smoothFrameMs = 16.6;
  let rafId = 0;

  function frame(now) {
    if (state.hidden) {
      rafId = 0;
      return;
    }
    const rawDt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
    lastTs = now;

    const workStart = performance.now();
    if (!state.paused) {
      stepSimulation(rawDt);
    }
    renderWorld();
    const workMs = performance.now() - workStart;
    smoothFrameMs = smoothFrameMs * 0.9 + workMs * 0.1;

    fpsFrames++;
    fpsTimer += rawDt;
    if (fpsTimer >= 0.4) {
      const fps = Math.round(fpsFrames / fpsTimer);
      elFps.textContent = String(fps);
      elMs.textContent = smoothFrameMs.toFixed(1);
      elZoom.textContent = `${Math.round(cam.zoom * 100)}%`;

      const lod = getLodTier();
      elLod.textContent = lod === "near" ? "近景" : lod === "mid" ? "中景" : "遠景圓點";
      elLod.className = `metric lod-pill ${lod === "near" ? "lod-near" : lod === "far" ? "lod-far" : ""}`;

      updateHudCounts();
      if (state.selectedId) {
        const sel = state.players.find((p) => p.id === state.selectedId);
        if (sel) updateInspector(sel);
      }
      fpsFrames = 0;
      fpsTimer = 0;
    }

    rafId = requestAnimationFrame(frame);
  }

  document.addEventListener("visibilitychange", () => {
    state.hidden = document.hidden;
    if (!state.hidden && !rafId) {
      lastTs = performance.now();
      rafId = requestAnimationFrame(frame);
    }
  });

  window.addEventListener("resize", resizeCanvas);

  async function init() {
    resizeCanvas();
    fitOverview();
    populateWorld(104);
    rafId = requestAnimationFrame(frame);

    await detectBases();
    preloadAssets();
    tryLoadWorldRoster();
  }

  init();
})();
