(function () {
  'use strict';

  const PANEL_ID = 'mr-trainer-root';
  if (document.getElementById(PANEL_ID)) {
    const old = document.getElementById(PANEL_ID);
    const body = old.querySelector('#mrt-panel');
    if (body) body.style.display = body.style.display === 'none' ? 'flex' : 'none';
    return;
  }

  const META_KEY = 'mr-meta-v1';
  const SAVE_KEY = 'gls-v1';
  const CLOUD_KEY = 'mr-cloud-v1';
  const BACKUP_KEY = 'mr-trainer-backup-v1';
  const UNLOCK_KEY = 'mr-trainer-unlock-closed';
  const COMBAT_KEY = 'mr-trainer-combat-v1';

  const defaultCombat = () => ({
    active: false,
    invincible: false,
    dmgMul: 1,
    cdMul: 1,
    speedMul: 1,
    xpMul: 1,
    gaugeMul: 1,
    enemyMul: 1,
  });

  function loadCombat() {
    try {
      const raw = JSON.parse(localStorage.getItem(COMBAT_KEY) || 'null');
      if (raw && typeof raw === 'object') return { ...defaultCombat(), ...raw };
    } catch (_) {}
    return defaultCombat();
  }

  function saveCombat(c) {
    try {
      localStorage.setItem(COMBAT_KEY, JSON.stringify(c));
    } catch (_) {}
  }

  const state = {
    metaMod: null,
    dataMod: null,
    gearMod: null,
    stagesMod: null,
    loaded: false,
    msg: '',
  };

  function findModuleHref(suffix, fallback) {
    const links = document.querySelectorAll('link[rel="modulepreload"][href]');
    for (const ln of links) {
      const href = ln.getAttribute('href') || '';
      if (href.split('?')[0].endsWith(suffix)) {
        return new URL(href, location.href).href;
      }
    }
    return new URL(fallback, location.href).href;
  }

  async function loadGameModules() {
    if (state.loaded) return;
    state.loaded = true;
    const jobs = [
      ['metaMod', 'js/meta.js'],
      ['dataMod', 'js/data.js'],
      ['gearMod', 'js/gear.js'],
      ['stagesMod', 'js/stages.js'],
    ];
    await Promise.all(
      jobs.map(async ([key, path]) => {
        try {
          state[key] = await import(findModuleHref(path, path));
        } catch (_) {
          state[key] = null;
        }
      })
    );
  }

  function blankMeta() {
    return {
      ver: 1,
      pl: { lv: 1, xp: 0 },
      coin: 0,
      ticket: 0,
      shard: 0,
      heroes: {},
      items: {},
      cos: {},
      pity: 0,
      quests: {},
      ach: {},
      dex: {},
      diffMax: 1,
      stats: { runs: 0, stages: {} },
      savedAt: 0,
    };
  }

  function readMeta() {
    if (state.metaMod?.META) return state.metaMod.META;
    try {
      const raw = JSON.parse(localStorage.getItem(META_KEY) || 'null');
      if (raw && typeof raw === 'object') {
        const b = blankMeta();
        return {
          ...b,
          ...raw,
          pl: { ...b.pl, ...(raw.pl || {}) },
          stats: { ...b.stats, ...(raw.stats || {}) },
          heroes: raw.heroes || {},
          items: raw.items || {},
          cos: raw.cos || {},
        };
      }
    } catch (_) {}
    return blankMeta();
  }

  function readRunSave() {
    try {
      const raw = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
      if (raw && typeof raw === 'object') return raw;
    } catch (_) {}
    return { bestTime: 0, bestBounty: 0, wins: 0, sound: true, stages: {} };
  }

  function backupOnce() {
    if (localStorage.getItem(BACKUP_KEY)) return;
    try {
      localStorage.setItem(
        BACKUP_KEY,
        JSON.stringify({
          at: Date.now(),
          meta: localStorage.getItem(META_KEY),
          save: localStorage.getItem(SAVE_KEY),
        })
      );
    } catch (_) {}
  }

  function saveAll(meta, runSave) {
    backupOnce();
    meta.savedAt = Date.now();
    try {
      localStorage.setItem(META_KEY, JSON.stringify(meta));
    } catch (_) {}
    if (runSave) {
      try {
        localStorage.setItem(SAVE_KEY, JSON.stringify(runSave));
      } catch (_) {}
    }
    if (state.metaMod?.metaSave) {
      try {
        state.metaMod.metaSave();
      } catch (_) {}
    }
  }

  function getHeroIds(meta) {
    const ids = new Set();
    if (Array.isArray(state.dataMod?.HERO_IDS)) {
      state.dataMod.HERO_IDS.forEach((id) => ids.add(id));
    } else if (state.dataMod?.HEROES) {
      Object.keys(state.dataMod.HEROES).forEach((id) => ids.add(id));
    }
    Object.keys(meta.heroes || {}).forEach((id) => ids.add(id));
    return Array.from(ids);
  }

  function getHeroLabel(id) {
    return state.dataMod?.HEROES?.[id]?.name || id;
  }

  function getStarterSkillsFor(id) {
    const skills = state.dataMod?.SKILLS;
    const ready = state.dataMod?.STARTER_READY;
    if (!skills) return [];
    return Object.keys(skills).filter((k) => {
      if (skills[k]?.owner !== id) return false;
      if (Array.isArray(ready)) return ready.includes(k);
      return true;
    });
  }

  function maxHero(meta, id, lv, bondLv, mastTier) {
    const h = (meta.heroes[id] ||= { lv: 1, bond: 0, mastery: {}, gear: {} });
    h.lv = lv;
    h.bond = bondLv * (state.metaMod?.BOND_PER_LV || 5);
    h.mastery ||= {};
    h.gear ||= {};
    const skills = new Set([
      ...getStarterSkillsFor(id),
      ...Object.keys(h.mastery),
    ]);
    for (const sk of skills) {
      h.mastery[sk] = { tier: mastTier, xp: mastTier >= 5 ? 9999 : 0 };
    }
  }

  function unlockAllStages(meta, runSave) {
    meta.stats ||= {};
    meta.stats.stages ||= {};
    runSave.stages ||= {};

    const heroes = getHeroIds(meta);
    let count = 0;

    if (typeof state.stagesMod?.stagesOf === 'function') {
      for (const hid of heroes) {
        let list = [];
        try {
          list = state.stagesMod.stagesOf(hid) || [];
        } catch (_) {}
        if (!list.length) continue;
        meta.stats.stages[hid] ||= {};
        runSave.stages[hid] ||= {};
        for (const st of list) {
          if (st?.id) {
            meta.stats.stages[hid][st.id] = 3;
            runSave.stages[hid][st.id] = 3;
            count++;
          }
        }
      }
    } else if (state.stagesMod) {
      // Fallback: collect stage IDs from OP_MAIN / NR_MAIN / STAGES
      const buckets = [
        ['luffy', state.stagesMod.OP_MAIN || []],
        ['naruto', state.stagesMod.NR_MAIN || []],
      ];
      if (state.stagesMod.STAGES) {
        for (const [hid, arr] of Object.entries(state.stagesMod.STAGES)) {
          buckets.push([hid, arr || []]);
        }
      }
      for (const [hid, arr] of buckets) {
        meta.stats.stages[hid] ||= {};
        runSave.stages[hid] ||= {};
        for (const st of arr) {
          if (st?.id) {
            meta.stats.stages[hid][st.id] = 3;
            runSave.stages[hid][st.id] = 3;
            count++;
          }
        }
      }
    } else {
      // Pure localStorage fallback without module import
      const fallbackStages = [
        'op1', 'op2', 'op3', 'op4', 'op5', 'op6', 'op7', 'op8', 'op9', 'op10',
        'os1', 'os2', 'os3', 'os4', 'os5', 'os6', 'os7', 'os8',
        'nr1', 'nr2', 'nr3', 'nr4', 'nr5', 'nr6', 'nr7', 'nr8', 'nr9', 'nr10',
        'ns1', 'i1', 'i2', 'i3', 'i4', 'i5', 'rush',
      ];
      for (const hid of heroes.length ? heroes : ['luffy', 'zoro', 'nami', 'naruto', 'itachi']) {
        meta.stats.stages[hid] ||= {};
        runSave.stages[hid] ||= {};
        for (const sid of fallbackStages) {
          meta.stats.stages[hid][sid] = 3;
          runSave.stages[hid][sid] = 3;
          count++;
        }
      }
    }
    return count;
  }

  function unlockAllItems(meta) {
    const items = state.gearMod?.ITEMS;
    const plusMax = state.gearMod?.PLUS_MAX || 5;
    if (!items) return 0;
    meta.items ||= {};
    let n = 0;
    for (const id of Object.keys(items)) {
      meta.items[id] = { plus: plusMax };
      n++;
    }
    return n;
  }

  function unlockClosedHeroes() {
    const dm = state.dataMod;
    if (!dm) return 0;
    let added = 0;
    if (dm.CLOSED_HEROES && typeof dm.CLOSED_HEROES.clear === 'function') {
      added += dm.CLOSED_HEROES.size;
      dm.CLOSED_HEROES.clear();
    }
    if (Array.isArray(dm.SOLO_HEROES) && Array.isArray(dm.ALL_SOLO)) {
      const before = dm.SOLO_HEROES.length;
      const merged = Array.from(new Set([...dm.SOLO_HEROES, ...dm.ALL_SOLO]));
      dm.SOLO_HEROES.splice(0, dm.SOLO_HEROES.length, ...merged);
      if (merged.length - before > added) added = merged.length - before;
    }
    return added;
  }

  function unlockAllTitles(meta) {
    const titles = state.gearMod?.TITLES;
    if (!titles) return 0;
    meta.cos ||= {};
    let n = 0;
    for (const id of Object.keys(titles)) {
      meta.cos[id] = 1;
      n++;
    }
    return n;
  }

  // ---- UI ----
  const root = document.createElement('div');
  root.id = PANEL_ID;
  root.innerHTML = `
    <style>
      #${PANEL_ID} { position: fixed; left: 12px; bottom: 12px; z-index: 2147483640; font-family: "Noto Sans TC", "Microsoft JhengHei", sans-serif; color: #f8fafc; font-size: 13px; }
      #${PANEL_ID} * { box-sizing: border-box; }
      #mrt-toggle { background: #111827; color: #fde047; border: 2px solid #facc15; border-radius: 999px; padding: 7px 14px; font-weight: 800; cursor: pointer; box-shadow: 0 4px 16px rgba(0,0,0,.55); letter-spacing: .5px; }
      #mrt-toggle:hover { background: #1f2937; transform: translateY(-1px); }
      #mrt-panel { display: none; flex-direction: column; gap: 10px; position: fixed; left: 12px; bottom: 54px; width: 320px; max-height: 80vh; overflow-y: auto; background: rgba(15, 23, 42, 0.96); border: 2px solid #facc15; border-radius: 14px; padding: 14px; box-shadow: 0 12px 36px rgba(0,0,0,.75); backdrop-filter: blur(8px); }
      #mrt-panel h3 { margin: 0; font-size: 15px; color: #fde047; display: flex; justify-content: space-between; align-items: center; }
      #mrt-close { background: transparent; border: none; color: #cbd5e1; font-size: 16px; cursor: pointer; padding: 0 4px; }
      .mrt-sec { background: rgba(30, 41, 59, 0.78); border: 1px solid #334155; border-radius: 10px; padding: 10px; display: flex; flex-direction: column; gap: 7px; }
      .mrt-sec-title { font-size: 12px; font-weight: 800; color: #38bdf8; letter-spacing: .5px; }
      .mrt-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
      .mrt-row label { color: #e2e8f0; white-space: nowrap; }
      .mrt-row input, .mrt-row select { width: 132px; background: #0f172a; border: 1px solid #475569; border-radius: 6px; color: #f8fafc; padding: 4px 7px; font-size: 13px; }
      .mrt-btns { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
      .mrt-btn { background: #1e3a8a; border: 1px solid #3b82f6; color: #eff6ff; border-radius: 7px; padding: 6px 8px; font-size: 12px; font-weight: 700; cursor: pointer; }
      .mrt-btn:hover { filter: brightness(1.15); }
      .mrt-btn.gold { background: #854d0e; border-color: #facc15; color: #fef08a; }
      .mrt-btn.green { background: #14532d; border-color: #22c55e; color: #bbf7d0; }
      .mrt-btn.red { background: #7f1d1d; border-color: #ef4444; color: #fecaca; }
      .mrt-btn.full { grid-column: 1 / -1; }
      #mrt-status { font-size: 12px; color: #86efac; min-height: 16px; line-height: 1.4; }
      .mrt-note { font-size: 11px; color: #94a3b8; line-height: 1.4; }
      #mrt-cloud-warn { display: none; flex-direction: column; gap: 6px; background: rgba(127, 29, 29, 0.9); border: 1px solid #ef4444; border-radius: 10px; padding: 9px 10px; font-size: 12px; color: #fecaca; line-height: 1.4; }
    </style>
    <button id="mrt-toggle" type="button">🛠 修改器 (Alt+M)</button>
    <div id="mrt-panel" role="dialog" aria-label="單機存檔修改器">
      <h3>
        <span>🛠 單機存檔修改器</span>
        <button id="mrt-close" type="button" title="關閉">✕</button>
      </h3>

      <div id="mrt-cloud-warn">
        <div>⚠️ 偵測到已綁定引繼碼（<code>mr-cloud-v1</code>），修改存檔後原站會背景自動上傳到 <code>/api/save</code>。</div>
        <button id="mrt-cloud-unlink" class="mrt-btn red" type="button">一鍵斷開雲端同步（不刪雲端檔）</button>
      </div>

      <div class="mrt-sec">
        <div class="mrt-sec-title">⚔ 戰鬥修改（即時生效）</div>
        <div class="mrt-row">
          <label><input id="mrt-c-active" type="checkbox" style="width:auto;vertical-align:middle;margin-right:4px">啟用戰鬥覆寫</label>
          <label><input id="mrt-c-god" type="checkbox" style="width:auto;vertical-align:middle;margin-right:4px">🛡 鎖血無敵</label>
        </div>
        <div class="mrt-row"><label>攻擊倍率 (dmgMul)</label><input id="mrt-c-dmg" type="number" min="0.1" max="1000" step="1" value="1"></div>
        <div class="mrt-row"><label>冷卻倍率 (cdMul)</label><input id="mrt-c-cd" type="number" min="0.05" max="2" step="0.05" value="1"></div>
        <div class="mrt-row"><label>跑速倍率 (speedMul)</label><input id="mrt-c-spd" type="number" min="0.5" max="5" step="0.1" value="1"></div>
        <div class="mrt-row"><label>經驗倍率 (xpMul)</label><input id="mrt-c-xp" type="number" min="0.5" max="100" step="1" value="1"></div>
        <div class="mrt-row"><label>奧義倍率 (gaugeMul)</label><input id="mrt-c-gauge" type="number" min="0.5" max="50" step="1" value="1"></div>
        <div class="mrt-row"><label>敵人強度 (enemyMul)</label><input id="mrt-c-enemy" type="number" min="0.1" max="20" step="0.1" value="1"></div>
        <div class="mrt-btns">
          <button id="mrt-c-apply" class="mrt-btn green" type="button">套用戰鬥設定</button>
          <button id="mrt-c-reset" class="mrt-btn red" type="button">還原預設倍率</button>
          <button id="mrt-c-ult" class="mrt-btn gold" type="button">🔥 奧義條拉滿</button>
          <button id="mrt-c-heal" class="mrt-btn" type="button">❤ 全隊滿血復活</button>
        </div>
      </div>

      <div class="mrt-sec">
        <div class="mrt-sec-title">貨幣與帳號</div>
        <div class="mrt-row"><label>金幣 (coin)</label><input id="mrt-coin" type="number" min="0" step="1000"></div>
        <div class="mrt-row"><label>抽卡券 (ticket)</label><input id="mrt-ticket" type="number" min="0" step="10"></div>
        <div class="mrt-row"><label>碎片 (shard)</label><input id="mrt-shard" type="number" min="0" step="100"></div>
        <div class="mrt-row"><label>帳號等級 (1~60)</label><input id="mrt-plv" type="number" min="1" max="60"></div>
        <div class="mrt-row"><label>最高難度 (1~10)</label><input id="mrt-diff" type="number" min="1" max="10"></div>
        <div class="mrt-btns">
          <button id="mrt-apply-res" class="mrt-btn green" type="button">套用數值</button>
          <button id="mrt-max-res" class="mrt-btn gold" type="button">資源全滿</button>
        </div>
      </div>

      <div class="mrt-sec">
        <div class="mrt-sec-title">角色能力（等級 / 羈絆 / 專精）</div>
        <div class="mrt-row"><label>選擇角色</label><select id="mrt-hero"></select></div>
        <div class="mrt-row"><label>角色等級 (1~50)</label><input id="mrt-hlv" type="number" min="1" max="50" value="50"></div>
        <div class="mrt-row"><label>羈絆等級 (1~10)</label><input id="mrt-bond" type="number" min="1" max="10" value="10"></div>
        <div class="mrt-row"><label>技能專精 (0~5)</label><input id="mrt-mast" type="number" min="0" max="5" value="5"></div>
        <div class="mrt-btns">
          <button id="mrt-apply-one" class="mrt-btn" type="button">套用此角色</button>
          <button id="mrt-apply-all" class="mrt-btn gold" type="button">全角色滿級</button>
        </div>
      </div>

      <div class="mrt-sec">
        <div class="mrt-sec-title">解鎖與一鍵全滿</div>
        <div class="mrt-btns">
          <button id="mrt-ul-closed" class="mrt-btn full" type="button">🔓 解鎖隱藏漫畫/角色（一拳/七龍珠/44+）</button>
          <button id="mrt-ul-stages" class="mrt-btn" type="button">全關卡 3 星</button>
          <button id="mrt-ul-items" class="mrt-btn" type="button">全裝備 +5</button>
          <button id="mrt-ul-titles" class="mrt-btn" type="button">全稱號解鎖</button>
          <button id="mrt-reload" class="mrt-btn green" type="button">套用並重整</button>
          <button id="mrt-god" class="mrt-btn gold full" type="button">⚡ 一鍵超級全滿（全能力+全解鎖）</button>
        </div>
        <div class="mrt-note">※《死神 Bleach》原版尚無角色程式；一拳/七龍珠與隱藏角色皆可解鎖。修改前會自動備份原始存檔。</div>
      </div>

      <div class="mrt-sec">
        <div class="mrt-sec-title">存檔備份</div>
        <div class="mrt-btns">
          <button id="mrt-export" class="mrt-btn" type="button">匯出備份</button>
          <button id="mrt-import" class="mrt-btn" type="button">匯入備份</button>
          <button id="mrt-restore" class="mrt-btn red full" type="button">恢復第一次修改前備份</button>
        </div>
      </div>

      <div id="mrt-status"></div>
    </div>
  `;

  const stop = (e) => e.stopPropagation();
  for (const ev of ['keydown', 'keyup', 'keypress', 'pointerdown', 'mousedown', 'click', 'wheel']) {
    root.addEventListener(ev, stop);
  }

  document.body.appendChild(root);

  const $ = (sel) => root.querySelector(sel);
  const panel = $('#mrt-panel');
  const statusEl = $('#mrt-status');

  function setStatus(txt, ok = true) {
    statusEl.style.color = ok ? '#86efac' : '#fca5a5';
    statusEl.textContent = txt;
  }

  const combat = loadCombat();
  let combatTimer = 0;

  function applyCombatTick() {
    if (!combat.active) return;
    const rules = state.dataMod?.RULES;
    if (rules) {
      rules.invincible = !!combat.invincible;
      rules.xpMul = Math.max(0.1, Number(combat.xpMul) || 1);
      rules.gaugeMul = Math.max(0.1, Number(combat.gaugeMul) || 1);
      rules.enemyMul = Math.max(0.1, Number(combat.enemyMul) || 1);
      if (combat.invincible) rules.revives = 99;
    }
    const S = window.__S;
    if (S && typeof S === 'object') {
      const dmg = Number(combat.dmgMul) || 1;
      const cd = Number(combat.cdMul) || 1;
      const spd = Number(combat.speedMul) || 1;
      if (dmg !== 1) S.dmgMul = dmg;
      if (cd !== 1) S.cdMul = cd;
      if (spd !== 1) S.speedMul = spd;
      if (combat.invincible) {
        S.invuln = Math.max(S.invuln || 0, 1);
        const team = typeof window.__team === 'function' ? window.__team() : [];
        if (Array.isArray(team)) {
          for (const h of team) {
            if (h && typeof h.max === 'number') {
              h.hp = h.max;
              h.alive = true;
            }
          }
        }
      }
    }
  }

  function syncCombatLoop() {
    if (combat.active && !combatTimer) {
      applyCombatTick();
      combatTimer = setInterval(applyCombatTick, 250);
    } else if (!combat.active && combatTimer) {
      clearInterval(combatTimer);
      combatTimer = 0;
    }
  }

  function refreshCombatInputs() {
    $('#mrt-c-active').checked = !!combat.active;
    $('#mrt-c-god').checked = !!combat.invincible;
    $('#mrt-c-dmg').value = combat.dmgMul;
    $('#mrt-c-cd').value = combat.cdMul;
    $('#mrt-c-spd').value = combat.speedMul;
    $('#mrt-c-xp').value = combat.xpMul;
    $('#mrt-c-gauge').value = combat.gaugeMul;
    $('#mrt-c-enemy').value = combat.enemyMul;
  }

  function readCombatInputs(forceActive) {
    combat.active = forceActive !== undefined ? forceActive : $('#mrt-c-active').checked;
    combat.invincible = $('#mrt-c-god').checked;
    combat.dmgMul = Math.max(0.1, Number($('#mrt-c-dmg').value) || 1);
    combat.cdMul = Math.max(0.05, Number($('#mrt-c-cd').value) || 1);
    combat.speedMul = Math.max(0.5, Number($('#mrt-c-spd').value) || 1);
    combat.xpMul = Math.max(0.5, Number($('#mrt-c-xp').value) || 1);
    combat.gaugeMul = Math.max(0.5, Number($('#mrt-c-gauge').value) || 1);
    combat.enemyMul = Math.max(0.1, Number($('#mrt-c-enemy').value) || 1);
    saveCombat(combat);
    syncCombatLoop();
    if (combat.active) applyCombatTick();
  }

  function refreshCloudWarn() {
    let linked = false;
    try {
      const v = JSON.parse(localStorage.getItem(CLOUD_KEY) || 'null');
      linked = !!(v && v.code);
    } catch (_) {
      linked = !!localStorage.getItem(CLOUD_KEY);
    }
    const warn = $('#mrt-cloud-warn');
    if (warn) warn.style.display = linked ? 'flex' : 'none';
  }

  function refreshInputs() {
    refreshCloudWarn();
    refreshCombatInputs();
    const meta = readMeta();
    $('#mrt-coin').value = Math.floor(meta.coin || 0);
    $('#mrt-ticket').value = Math.floor(meta.ticket || 0);
    $('#mrt-shard').value = Math.floor(meta.shard || 0);
    $('#mrt-plv').value = Math.min(60, Math.max(1, Math.floor(meta.pl?.lv || 1)));
    $('#mrt-diff').value = Math.min(10, Math.max(1, Math.floor(meta.diffMax || 1)));

    const sel = $('#mrt-hero');
    const prev = sel.value;
    const ids = getHeroIds(meta);
    sel.innerHTML = ids
      .map((id) => `<option value="${id}">${getHeroLabel(id)} (${id})</option>`)
      .join('');
    if (prev && ids.includes(prev)) sel.value = prev;
    syncHeroInputs();
  }

  function syncHeroInputs() {
    const meta = readMeta();
    const id = $('#mrt-hero').value;
    if (!id) return;
    const h = meta.heroes?.[id];
    const bondPer = state.metaMod?.BOND_PER_LV || 5;
    $('#mrt-hlv').value = h?.lv || 1;
    $('#mrt-bond').value = Math.min(10, 1 + Math.floor((h?.bond || 0) / bondPer));
    const tiers = Object.values(h?.mastery || {}).map((m) => m?.tier || 0);
    $('#mrt-mast').value = tiers.length ? Math.max(...tiers) : 0;
  }

  async function openPanel() {
    const show = panel.style.display !== 'flex';
    panel.style.display = show ? 'flex' : 'none';
    if (show) {
      await loadGameModules();
      refreshInputs();
      const loadedCnt = ['metaMod', 'dataMod', 'gearMod', 'stagesMod'].filter((k) => state[k]).length;
      setStatus(loadedCnt >= 3 ? `已連接遊戲模組 (${loadedCnt}/4)` : '純 localStorage 模式');
    }
  }

  $('#mrt-toggle').addEventListener('click', openPanel);
  $('#mrt-close').addEventListener('click', () => (panel.style.display = 'none'));
  $('#mrt-hero').addEventListener('change', syncHeroInputs);

  $('#mrt-cloud-unlink').addEventListener('click', () => {
    try {
      localStorage.removeItem(CLOUD_KEY);
    } catch (_) {}
    refreshCloudWarn();
    setStatus('已移除本機引繼碼綁定（雲端原本的存檔不受影響），不會再自動上傳。');
  });

  $('#mrt-c-apply').addEventListener('click', () => {
    readCombatInputs(true);
    refreshCombatInputs();
    setStatus(`已套用：鎖血=${combat.invincible ? '開' : '關'} / 攻擊 ${combat.dmgMul}x / CD ${combat.cdMul}x / 跑速 ${combat.speedMul}x`);
  });

  $('#mrt-c-god').addEventListener('change', () => {
    readCombatInputs($('#mrt-c-god').checked ? true : $('#mrt-c-active').checked);
    refreshCombatInputs();
    setStatus(combat.invincible ? '🛡 鎖血無敵已開啟！' : '鎖血無敵已關閉。');
  });

  $('#mrt-c-active').addEventListener('change', () => {
    readCombatInputs();
    if (!combat.active && state.dataMod?.RULES) {
      state.dataMod.RULES.invincible = false;
      state.dataMod.RULES.xpMul = 1;
      state.dataMod.RULES.gaugeMul = 1;
      state.dataMod.RULES.enemyMul = 1;
    }
    setStatus(combat.active ? '已啟用戰鬥覆寫。' : '已關閉戰鬥覆寫（局內數值於下局/重整完全恢復）。');
  });

  $('#mrt-c-reset').addEventListener('click', () => {
    Object.assign(combat, defaultCombat());
    saveCombat(combat);
    syncCombatLoop();
    if (state.dataMod?.RULES) {
      state.dataMod.RULES.invincible = false;
      state.dataMod.RULES.xpMul = 1;
      state.dataMod.RULES.gaugeMul = 1;
      state.dataMod.RULES.enemyMul = 1;
    }
    if (window.__S) {
      window.__S.dmgMul = 1;
      window.__S.cdMul = 1;
      window.__S.speedMul = 1;
    }
    refreshCombatInputs();
    setStatus('已還原全部戰鬥倍率與鎖血設定。');
  });

  $('#mrt-c-ult').addEventListener('click', () => {
    const S = window.__S;
    if (!S) return setStatus('請先進入戰鬥關卡再按！', false);
    S.gauge = 100;
    setStatus('🔥 奧義條已拉滿！');
  });

  $('#mrt-c-heal').addEventListener('click', () => {
    const team = typeof window.__team === 'function' ? window.__team() : [];
    if (!Array.isArray(team) || !team.length) return setStatus('請先進入戰鬥關卡再按！', false);
    for (const h of team) {
      if (h && typeof h.max === 'number') {
        h.hp = h.max;
        h.alive = true;
        if ('reviveT' in h) h.reviveT = 0;
      }
    }
    setStatus('❤ 全隊已滿血復活！');
  });

  addEventListener('keydown', (e) => {
    if (e.altKey && e.key.toLowerCase() === 'm') {
      e.preventDefault();
      openPanel();
    }
  });

  $('#mrt-apply-res').addEventListener('click', () => {
    const meta = readMeta();
    meta.coin = Math.max(0, Number($('#mrt-coin').value) || 0);
    meta.ticket = Math.max(0, Number($('#mrt-ticket').value) || 0);
    meta.shard = Math.max(0, Number($('#mrt-shard').value) || 0);
    meta.pl ||= { lv: 1, xp: 0 };
    meta.pl.lv = Math.min(60, Math.max(1, Number($('#mrt-plv').value) || 1));
    meta.diffMax = Math.min(10, Math.max(1, Number($('#mrt-diff').value) || 1));
    saveAll(meta);
    setStatus('已套用貨幣與帳號數值！點「套用並重整」立即反映在介面。');
  });

  $('#mrt-max-res').addEventListener('click', () => {
    const meta = readMeta();
    meta.coin = 9999999;
    meta.ticket = 9999;
    meta.shard = 999999;
    meta.pl = { lv: 60, xp: 0 };
    meta.diffMax = 10;
    saveAll(meta);
    refreshInputs();
    setStatus('貨幣 / 帳號 Lv60 / 難度 10 已全滿！');
  });

  $('#mrt-apply-one').addEventListener('click', () => {
    const id = $('#mrt-hero').value;
    if (!id) return;
    const meta = readMeta();
    const lv = Math.min(50, Math.max(1, Number($('#mrt-hlv').value) || 1));
    const bond = Math.min(10, Math.max(1, Number($('#mrt-bond').value) || 1));
    const mast = Math.min(5, Math.max(0, Number($('#mrt-mast').value) || 0));
    maxHero(meta, id, lv, bond, mast);
    saveAll(meta);
    setStatus(`已修改 ${getHeroLabel(id)}：Lv${lv} / 羈絆Lv${bond} / 專精${mast}`);
  });

  $('#mrt-apply-all').addEventListener('click', () => {
    const meta = readMeta();
    const ids = getHeroIds(meta);
    for (const id of ids) maxHero(meta, id, 50, 10, 5);
    saveAll(meta);
    syncHeroInputs();
    setStatus(`已將 ${ids.length} 位角色設為 Lv50 / 羈絆Lv10 / 全專精Lv5！`);
  });

  $('#mrt-ul-closed').addEventListener('click', () => {
    const added = unlockClosedHeroes();
    try { localStorage.setItem(UNLOCK_KEY, '1'); } catch (_) {}
    refreshInputs();
    if (added > 0) {
      setStatus(`已即時解鎖 ${added} 位隱藏角色（含一拳/七龍珠）！若畫面未更新請重新開啟書架或點重整。`);
    } else {
      const n = state.dataMod?.SOLO_HEROES?.length || 0;
      setStatus(`目前隱藏角色已全部開放（共 ${n} 位可玩；死神尚無程式）。`);
    }
  });

  $('#mrt-ul-stages').addEventListener('click', () => {
    const meta = readMeta();
    const runSave = readRunSave();
    const n = unlockAllStages(meta, runSave);
    saveAll(meta, runSave);
    setStatus(`已解鎖並三星通關 ${n} 筆關卡紀錄！`);
  });

  $('#mrt-ul-items').addEventListener('click', () => {
    const meta = readMeta();
    const n = unlockAllItems(meta);
    saveAll(meta);
    setStatus(n ? `已解鎖 ${n} 件裝備並強化至 +5！` : '未載入裝備模組，請重整後再試。', n > 0);
  });

  $('#mrt-ul-titles').addEventListener('click', () => {
    const meta = readMeta();
    const n = unlockAllTitles(meta);
    saveAll(meta);
    setStatus(n ? `已解鎖 ${n} 個稱號！` : '未載入稱號模組，請重整後再試。', n > 0);
  });

  $('#mrt-god').addEventListener('click', () => {
    unlockClosedHeroes();
    try { localStorage.setItem(UNLOCK_KEY, '1'); } catch (_) {}
    const meta = readMeta();
    const runSave = readRunSave();
    meta.coin = 9999999;
    meta.ticket = 9999;
    meta.shard = 999999;
    meta.pl = { lv: 60, xp: 0 };
    meta.diffMax = 10;
    const ids = getHeroIds(meta);
    for (const id of ids) maxHero(meta, id, 50, 10, 5);
    const stN = unlockAllStages(meta, runSave);
    const itN = unlockAllItems(meta);
    const ttN = unlockAllTitles(meta);
    saveAll(meta, runSave);
    refreshInputs();
    setStatus(`全滿完成！角色 ${ids.length} / 關卡 ${stN} / 裝備 ${itN} / 稱號 ${ttN}。即將刷新...`);
    setTimeout(() => location.reload(), 900);
  });

  $('#mrt-reload').addEventListener('click', () => location.reload());

  $('#mrt-export').addEventListener('click', () => {
    const blob = new Blob(
      [JSON.stringify({ meta: localStorage.getItem(META_KEY), save: localStorage.getItem(SAVE_KEY) }, null, 2)],
      { type: 'application/json' }
    );
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `manga-rumble-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    setStatus('已匯出 JSON 存檔備份。');
  });

  $('#mrt-import').addEventListener('click', () => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.json,application/json';
    inp.onchange = () => {
      const f = inp.files?.[0];
      if (!f) return;
      const rd = new FileReader();
      rd.onload = () => {
        try {
          const obj = JSON.parse(String(rd.result || '{}'));
          if (obj.meta) localStorage.setItem(META_KEY, obj.meta);
          if (obj.save) localStorage.setItem(SAVE_KEY, obj.save);
          setStatus('已匯入備份，即將重整...');
          setTimeout(() => location.reload(), 600);
        } catch (_) {
          setStatus('備份檔格式錯誤。', false);
        }
      };
      rd.readAsText(f);
    };
    inp.click();
  });

  $('#mrt-restore').addEventListener('click', () => {
    const bk = localStorage.getItem(BACKUP_KEY);
    if (!bk) {
      setStatus('尚無原始備份紀錄。', false);
      return;
    }
    try {
      const obj = JSON.parse(bk);
      if (obj.meta === null) localStorage.removeItem(META_KEY);
      else localStorage.setItem(META_KEY, obj.meta);
      if (obj.save === null) localStorage.removeItem(SAVE_KEY);
      else localStorage.setItem(SAVE_KEY, obj.save);
      setStatus('已恢復原始存檔，即將重整...');
      setTimeout(() => location.reload(), 600);
    } catch (_) {
      setStatus('恢復備份失敗。', false);
    }
  });

  // Auto-apply live CLOSED_HEROES unlock & combat overrides on page load if enabled
  if (localStorage.getItem(UNLOCK_KEY) === '1' || combat.active) {
    loadGameModules()
      .then(() => {
        if (localStorage.getItem(UNLOCK_KEY) === '1') unlockClosedHeroes();
        if (combat.active) syncCombatLoop();
      })
      .catch(() => {});
  }

  // If injected via bookmarklet with data-auto-open="1", open panel immediately
  if (document.currentScript?.dataset?.autoOpen === '1') {
    openPanel();
  }
})();
