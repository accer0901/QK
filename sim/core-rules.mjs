// Pure DOM-free simulation formulas extracted from deobfuscated game-debug2.readable.js
// All multipliers default to 1x vanilla baseline. Works identically in Node.js and Browser ES modules.

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashSeed(...parts) {
  let h = 2166136261 >>> 0;
  for (const p of parts) {
    const s = String(p);
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
  }
  return h >>> 0;
}

export function cleanItemName(name) {
  return String(name || '').replace(/^★/, '');
}

export function getItemDef(gd, name) {
  if (!name) return null;
  const s = String(name);
  return gd.items[s] || gd.items['★' + s] || gd.items[s.replace(/^★/, '')] || null;
}

export function normalizeItemName(gd, name) {
  const s = String(name || '');
  if (gd.items[s]) return s;
  const clean = s.replace(/^★/, '');
  return clean !== s && gd.items[clean] ? clean : s;
}

export function getEquipSlot(gd, itemName) {
  const clean = cleanItemName(itemName);
  const def = getItemDef(gd, itemName);
  if (!def || def.noEquip) return null;
  if (/^(箭|銀箭|米索莉箭)$/.test(clean) || def.part === '箭') return null;
  if (def.type === '武器') return 'wpn';
  if (def.type === '防具' || def.type === '飾品') {
    return gd.slotMap[def.part] || null;
  }
  return null;
}

export function calcExpToNext(lv) {
  if (lv === 68) return 1200000000;
  if (lv === 69) return 1600000000;
  if (lv >= 55) return (lv - 53) * 60000000;
  if (lv >= 48) {
    return [40000, 142000, 504000, 1790000, 6350000, 22500000, 80000000][lv - 48];
  }
  return Math.floor(Math.pow(lv, 2.2) * 8);
}

export function levelDiffPenalty(diff) {
  if (diff <= 5) return 1;
  return ({ 6: 0.5, 7: 0.25, 8: 0.16, 9: 0.08, 10: 0.04 })[diff] || 0.02;
}

export function calcStatTuple(gd, key, val) {
  const arr = gd.stats[key];
  const idx = Math.max(8, Math.floor(Number(val) || 8)) - 8;
  if (idx < arr.length) return arr[idx];
  const last = arr.length - 1;
  const base = Math.max(0, arr.length - 21);
  const span = Math.max(1, last - base);
  const lastRow = arr[last];
  const baseRow = arr[base];
  const extra = idx - last;
  return lastRow.map((v, i) => Math.round(v + ((v - baseRow[i]) / span) * extra));
}

const HP_MP_GROWTH = {
  knight: { hp: 16, mp: 1, hpG: c => c * 1.5 - 3.5, mpG: w => Math.floor(w / 6) },
  mage: { hp: 12, mp: 6, hpG: c => c * 0.75 - 1.5, mpG: w => w / 2 },
  elf: { hp: 15, mp: 5, hpG: c => c * 0.75 + 1.5, mpG: w => w / 2 - 5 / 3 },
  dark: { hp: 13, mp: 3, hpG: c => c / 2 + 5, mpG: w => Math.floor(w * 0.4) }
};

export function calcWeaponDice(gd, itemName) {
  const def = getItemDef(gd, itemName);
  const m = /^(\d+)\/(\d+)$/.exec(String((def && def.dmg) || ''));
  return m ? [+m[1], +m[2]] : [2, 2];
}

export function calcEnhanceProb(gd, itemName, curEn, isBlessed = false, enhanceMul = 1) {
  const def = getItemDef(gd, itemName);
  if (!def || def.noEnh) return null;
  const en = Math.max(0, Math.floor(Number(curEn) || 0));
  const clean = cleanItemName(itemName);
  if (/^古代.+臂甲$/.test(clean)) {
    if (isBlessed || en >= 9) return null;
    const base = [0.5, 0.45, 0.4, 0.35, 0.3, 0.25, 0.2, 0.15, 0.1][en];
    if (typeof base !== 'number') return null;
    const p = Math.min(1, Math.max(0, base * enhanceMul));
    return [p, 1 - p];
  }
  if (/臂甲/.test(clean)) {
    if (en >= 4) return null;
    const base = [0.5, 0.4, 0.3, 0.2][en];
    const p = Math.min(1, Math.max(0, base * enhanceMul));
    return [p, 1 - p];
  }
  if (en >= 100) return null;
  const safe = def.type === '飾品' ? 0 : (+def.safe || 0);
  if (en < safe) return [1, 0];
  if (en >= 12) {
    const p = Math.max(0.0001, Math.pow(0.9, en - 11));
    return [p, 1 - p];
  }
  let base;
  if (def.type === '飾品') {
    base = [0.5, 0.4, 0.3][en] || 0.2;
  } else {
    const cat = def.type === '武器' ? 'wpn' : def.type === '防具' ? 'arm' : null;
    if (!cat) return null;
    const table = gd.enhanceTable[cat][isBlessed ? 'b' : 'n'];
    const row = table[en - safe];
    if (!Array.isArray(row) || typeof row[0] !== 'number') return null;
    base = row[0];
  }
  const p = Math.min(1, Math.max(0, base * enhanceMul));
  return [p, 1 - p];
}

export function getItemDropMul(gd, cfg, itemName, isWorldBoss = false) {
  const m = cfg?.multipliers || {};
  const baseMul = isWorldBoss ? (Number(m.wb_drop_mul ?? 1) || 0) : (Number(m.drop_mul ?? 1) || 0);
  const clean = cleanItemName(itemName);
  const def = getItemDef(gd, clean);
  let catMul = 1;
  if (def && (def.type === '武器' || def.type === '防具' || def.type === '飾品')) {
    catMul *= Number(m.equip_drop_mul ?? 1) || 0;
  }
  if ((def && def.type === '卷軸') || /卷軸/.test(clean)) {
    catMul *= Number(m.scroll_drop_mul ?? 1) || 0;
  }
  const itemMap = m.scroll_item_muls && typeof m.scroll_item_muls === 'object' ? m.scroll_item_muls : null;
  let itemMul = 1;
  if (itemMap) {
    const raw = itemMap[itemName] ?? itemMap[clean];
    if (raw != null && Number.isFinite(Number(raw))) {
      itemMul = Math.max(0, Number(raw));
    }
  }
  return Math.max(0, baseMul * catMul * itemMul);
}

function getItemModStats(gd, itemObj) {
  const def = getItemDef(gd, itemObj.n);
  if (!def) return {};
  const kind = def.type === '武器' ? 'wpn' : def.type === '防具' ? 'arm' : def.type === '飾品' ? 'acc' : null;
  if (!kind) return {};
  const out = {};
  const addObj = (o) => {
    if (!o) return;
    for (const [k, v] of Object.entries(o)) {
      if (typeof v === 'number' && k !== 'eleBonus') out[k] = (out[k] || 0) + v;
      else out[k] = v;
    }
  };
  if (itemObj.bl && gd.equipMods.bl[itemObj.bl]) {
    addObj(gd.equipMods.bl[itemObj.bl][kind]);
  }
  if (itemObj.an && gd.equipMods.an[itemObj.an]) {
    addObj(gd.equipMods.an[itemObj.an][kind]);
  }
  if (itemObj.at && gd.equipMods.at[itemObj.at]) {
    const [el, lv] = gd.equipMods.at[itemObj.at];
    if (kind === 'wpn') {
      addObj({
        eleDmg: [1, 3, 5][lv - 1],
        eleVs: gd.equipMods.atCounter[el],
        eleBonus: [6, 9, 12][lv - 1]
      });
    } else {
      addObj({ [gd.equipMods.atRes[el]]: lv, mr: lv });
    }
  }
  if (Array.isArray(itemObj.dia)) {
    for (const d of itemObj.dia) addObj({ [d.k]: d.v });
  }
  return out;
}

const WEAPON_ASPD = {
  '匕首': 0.8,
  '鋼爪': 0.85,
  '雙刀': 0.9,
  '單手劍': 0.9,
  '單手矛': 1.2,
  '雙手矛': 1.2
};

const SUMMON_TIERS = [
  [72, '黑豹', [5, 17], 6],
  [64, '地獄束縛犬', [4, 16], 5],
  [60, '地獄奴隸', [3, 15], 4],
  [52, '魔狼', [2, 14], 3],
  [40, '食人妖精', [2, 11], 2],
  [32, '甘地妖魔', [2, 8], 1],
  [0, '哈柏哥布林', [1, 15], 0]
];

export function getSummonSpec(ch) {
  const skills = new Set(ch.skills || []);
  if (!skills.has('sk_召喚術') || (ch.level || 1) < 28) return null;
  const lv = ch.level || 1;
  const row = SUMMON_TIERS.find(([minLv]) => lv >= minLv) || SUMMON_TIERS[SUMMON_TIERS.length - 1];
  const cha = (ch.eff && ch.eff.cha) || (ch.attr && ch.attr.cha) || 8;
  const cnt = Math.max(1, Math.floor(cha / (lv >= 60 ? 10 : lv >= 52 ? 8 : 6)));
  return { n: row[1], dice: row[2], mod: row[3], cnt };
}

const MASTERY_BK_DEFAULT = [500000, 1000000, 2000000, 4000000, 8000000];
export const MASTERY_CHOICE_SCALE = {
  hit: [5, 9, 14, 19, 25],
  dmg: [5, 9, 14, 19, 25],
  bal: [2, 4, 6, 10, 15]
};

export const MASTERY_DEFS = [
  { key: 'm_str', cls: 'knight', n: '力量精通', cap: 3, eff: { dmg: [3, 6, 10] }, acc: [[['力量魔法頭盔', 5]], [['力量魔法頭盔', 15]], [['力量魔法頭盔', 30]]], bk: MASTERY_BK_DEFAULT },
  { key: 'm_dex', cls: 'knight', n: '敏捷精通', cap: 3, eff: { hit: [2, 5, 10] }, acc: [[['敏捷魔法頭盔', 5]], [['敏捷魔法頭盔', 15]], [['敏捷魔法頭盔', 30]]], bk: MASTERY_BK_DEFAULT },
  { key: 'm_mine', cls: 'knight', n: '礦道不滅曙光(黑奴的救贖)', cap: 5, eff: { pot: [5, 10, 15, 20, 40] }, acc: [10, 50, 100, 200, 500].map(c => [['對武器施法的卷軸', c], ['對盔甲施法的卷軸', c]]), bk: MASTERY_BK_DEFAULT },
  { key: 'm_wm1', cls: 'knight', n: '武器大師(第一精通)', cap: 5, range: 'near', choice: 1, kill: [[666, '沙漠地監1樓'], [6666, '沙漠地監2樓'], [16888, '沙漠地監4樓'], [33333, '艾爾摩激戰地'], [44444, '艾爾摩激戰地']], bk: MASTERY_BK_DEFAULT },
  { key: 'm_wm2', cls: 'knight', n: '武器大師(第二精通)', cap: 5, range: 'near', choice: 1, share: 3, need: 'm_wm1', kill: [[6666, '新兵修練場'], [16888, '古魯丁地監3樓'], [66666, '龍之谷'], [26888, '象牙塔8樓'], [26888, '夢幻之島']], bk: MASTERY_BK_DEFAULT },
  { key: 'm_sweep', cls: 'knight', n: '橫掃千軍', cap: 5, eff: { sweep: [5, 10, 15, 20, 30] }, bk: [3000000, 6000000, 12000000, 20000000, 40000000] },
  { key: 'm_counter', cls: 'knight', n: '反擊精通', cap: 3, eff: { dmg: [0, 0, 0] }, kill: [[18888, '傲慢之塔'], [25555, '傲慢之塔'], [36668, '傲慢之塔']], tm: ['奇美拉', '魔狼', '小惡魔'], bk: [30000000, 60000000, 90000000], bkItems: [null, null, [['BOSS結晶', 15]]] },
  { key: 'm_darkpot', cls: 'dark', n: '暗夜秘藥(毒師的餽贈)', cap: 5, eff: { pot: [5, 10, 15, 20, 40] }, acc: [10, 50, 100, 200, 500].map(c => [['對武器施法的卷軸', c], ['對盔甲施法的卷軸', c]]), bk: MASTERY_BK_DEFAULT },
  { key: 'm_assassin', cls: 'dark', n: '暗殺之術', cap: 5, range: 'near', choice: 1, acc: [[['粗糙的米索莉塊', 5000]], [['金屬塊', 5000]], [['粗糙的米索莉塊', 10000]], [['金屬塊', 10000]], [['粗糙的米索莉塊', 15000]]], bk: MASTERY_BK_DEFAULT },
  { key: 'm_shadowfang', cls: 'dark', n: '影牙精準', cap: 3, needSkill: 'sk_暗影之牙', eff: { mh: [2, 5, 10], mc: [0, 0, 2] }, kill: [[8000, null], [15000, null], [25000, null]], tmAny: ['梅杜莎', '魔狼', '小惡魔'], bk: [20000000, 50000000, 80000000], bkItems: [[['黑暗精靈水晶(暗影之牙)', 5]], [['黑暗精靈水晶(暗影之牙)', 10]], [['惡魔之氣息', 10]]] },
  { key: 'm_drain', cls: 'mage', n: '魔力奪取', cap: 5, eff: { drain: [2, 4, 10, 14, 20] }, kill: [[666, null], [2500, null], [12345, null], [30000, null], [77777, null]], bk: MASTERY_BK_DEFAULT },
  { key: 'm_summon', cls: 'mage', n: '召喚精通', cap: 5, eff: { sumHit: [4, 8, 12, 16, 25], sumDmg: [4, 8, 12, 16, 25] }, bk: MASTERY_BK_DEFAULT },
  { key: 'm_mhit', cls: 'mage', n: '精準打擊', cap: 3, eff: { hit: [2, 5, 10] }, bk: MASTERY_BK_DEFAULT },
  { key: 'm_wind', cls: 'elf', n: '願風神護佑你', cap: 5, range: 'ranged', choice: 1, acc: [[['粗糙的米索莉塊', 2000]], [['金屬塊', 2000]], [['粗糙的米索莉塊', 5000]], [['金屬塊', 5000]], [['粗糙的米索莉塊', 10000]]], bk: MASTERY_BK_DEFAULT },
  { key: 'm_fire', cls: 'elf', n: '火之意志', cap: 5, range: 'near', choice: 1, acc: [[['粗糙的米索莉塊', 2000]], [['金屬塊', 2000]], [['粗糙的米索莉塊', 5000]], [['金屬塊', 5000]], [['粗糙的米索莉塊', 10000]]], bk: MASTERY_BK_DEFAULT },
  { key: 'm_soul', cls: 'elf', n: '魂體共鳴', cap: 5, eff: { soul: [1, 2, 3, 4, 5] }, bk: MASTERY_BK_DEFAULT },
  { key: 'm_panacea', cls: 'all', n: '萬能藥精通', minLv: 45, cap: 5, eff: { capBonus: [1, 2, 3, 4, 5] }, bk: [1000000, 1000000, 1000000, 1000000, 1000000], bkItems: [[['純白的萬能藥', 1]], [['純白的萬能藥', 1]], [['純白的萬能藥', 1]], [['純白的萬能藥', 1]], [['純白的萬能藥', 1]]] }
];

export function getPanaceaCap(ch) {
  return 20 + ((ch?.mastery?.m_panacea?.lv) || 0);
}

function getActiveMasteryBonuses(ch) {
  const bon = { hit: 0, dmg: 0, mh: 0, md: 0, rh: 0, rd: 0, mc: 0, sumHit: 0, sumDmg: 0, pot: 0, sweep: 0 };
  const skills = new Set(ch.skills || []);
  const mstMap = ch.mastery || {};
  for (const m of MASTERY_DEFS) {
    if (m.cls !== ch.cls) continue;
    const st = mstMap[m.key];
    if (!st || !st.on || !st.lv) continue;
    if (m.needSkill && !skills.has(m.needSkill)) continue;
    if (m.choice) {
      const ab = st.ab || 'bal';
      const val = Math.floor(((MASTERY_CHOICE_SCALE[ab] || MASTERY_CHOICE_SCALE.bal)[st.lv - 1] || 0) / (m.share || 1));
      if (m.key === 'm_wind') {
        if (ab === 'hit') bon.rh += val;
        else if (ab === 'dmg') bon.rd += val;
        else { bon.rh += val; bon.rd += val; }
      } else if (m.key === 'm_fire') {
        if (ab === 'hit') bon.mh += val;
        else if (ab === 'dmg') bon.md += val;
        else { bon.mh += val; bon.md += val; }
      } else {
        if (ab === 'hit') bon.hit += val;
        else if (ab === 'dmg') bon.dmg += val;
        else { bon.hit += val; bon.dmg += val; }
      }
    } else if (m.eff) {
      for (const [k, arr] of Object.entries(m.eff)) {
        if (bon[k] != null) bon[k] += arr[st.lv - 1] || 0;
      }
    }
  }
  return bon;
}

export function recalcCharStats(gd, ch) {
  const clsDef = gd.classes[ch.cls] || gd.classes.knight;
  const lv = ch.level || 1;
  const bon = {};
  let acSum = 0;
  const cleanNames = new Set();

  for (const eq of Object.values(ch.eq || {})) {
    if (!eq) continue;
    const def = getItemDef(gd, eq.n) || {};
    const clean = cleanItemName(eq.n);
    cleanNames.add(clean);
    const en = eq.en || 0;
    if (def.type === '武器') {
      bon['傷害'] = (bon['傷害'] || 0) + en;
      bon['命中'] = (bon['命中'] || 0) + en;
    } else if (/^古代.+臂甲$/.test(clean)) {
      const tier = en >= 9 ? 3 : en >= 7 ? 2 : en >= 5 ? 1 : 0;
      acSum += (+def.df || 0) + tier * 2;
      bon['最大HP'] = (bon['最大HP'] || 0) + 10 * en;
      if (tier > 0) {
        if (clean === '古代守護臂甲') bon['傷害減免'] = (bon['傷害減免'] || 0) + tier;
        else if (clean === '古代法師臂甲') { bon['魔法傷害'] = (bon['魔法傷害'] || 0) + tier; bon['魔法命中'] = (bon['魔法命中'] || 0) + tier; }
        else if (clean === '古代神射臂甲') { bon['遠距離傷害'] = (bon['遠距離傷害'] || 0) + tier; bon['遠距離命中'] = (bon['遠距離命中'] || 0) + tier; }
        else if (clean === '古代鬥士臂甲') { bon['近距離傷害'] = (bon['近距離傷害'] || 0) + tier; bon['近距離命中'] = (bon['近距離命中'] || 0) + tier; }
      }
    } else if (+def.df > 0 || en > 0) {
      const canEnhDf = (def.type === '防具' || def.type === '飾品') && !def.noEnh;
      acSum += (+def.df || 0) + (canEnhDf ? en : 0);
    }
    for (const [k, v] of Object.entries(def.bon || {})) {
      bon[k] = (bon[k] || 0) + v;
    }
    for (const [k, v] of Object.entries(def.perEn || {})) {
      bon[k] = (bon[k] || 0) + v * en;
    }
  }
  if (['藍海賊頭巾', '藍海賊皮盔甲', '藍海賊手套', '藍海賊長靴', '藍海賊斗篷'].every(n => cleanNames.has(n))) {
    acSum += 3;
    bon['最大HP'] = (bon['最大HP'] || 0) + 30;
  }

  const dollFx = (ch.doll && gd.dolls.find(d => d.id === ch.doll.id)?.fx) || {};
  const polyFx = (ch.poly && gd.polys[ch.poly.n]?.eff) || {};
  const pana = ch.pana || {};
  const skills = new Set(ch.skills || []);
  const wpn = (ch.eq || {}).wpn;
  const wpnDef = wpn ? getItemDef(gd, wpn.n) : null;
  const isRanged = !!(wpn && /弓/.test(wpnDef?.part || ''));
  const is2H = !!(wpn && /雙手/.test(wpnDef?.part || ''));

  // Active Buff skills sustained during combat
  let bStr = 0, bDex = 0, bAc = 0, bMr = 0, bEr = 0, bDr = 0, bMpr = 0;
  let bMd = 0, bMh = 0, bRd = 0, bRh = 0, bHpPct = 1, bMpPct = 1;
  if (skills.has('sk_力量提升')) bStr += 3;
  if (skills.has('sk_體魄強健術')) bStr += 5;
  if (skills.has('sk_通暢氣脈術')) bDex += 5;
  if (skills.has('sk_保護罩')) bAc -= 2;
  if (skills.has('sk_鎧甲護持')) bAc -= 3;
  if (skills.has('sk_大地的祝福')) bAc -= 5;
  if (skills.has('sk_鋼鐵防護')) bAc -= 7;
  if (skills.has('sk_狂暴術') && !isRanged) { bAc += 10; bMd += 5; }
  if (skills.has('sk_魔法防禦')) bMr += 10;
  if (skills.has('sk_影之防護')) bMr += 5;
  if (skills.has('sk_迴避提升')) bEr += 12;
  if (skills.has('sk_暗影閃避')) bEr += 8;
  if (skills.has('sk_風之疾走')) bEr += 10;
  if (skills.has('sk_增幅防禦')) bDr += 3;
  if (skills.has('sk_冥想術')) bMpr += 5;
  if (skills.has('sk_尖刺盔甲')) bMh += 5;
  if (skills.has('sk_神聖武器')) { bMd += 1; bMh += 1; bRd += 1; bRh += 1; }
  if (skills.has('sk_祝福魔法武器')) { bMd += 2; bMh += 2; bRd += 2; bRh += 2; }
  if (skills.has('sk_暗影之牙') && !isRanged) bMd += 5;
  if (skills.has('sk_舞躍之火') && !isRanged) bMd += 5;
  if (skills.has('sk_烈炎武器') && !isRanged) { bMd += 5; bMh += 5; }
  if (skills.has('sk_暴風之眼') && isRanged) { bRd += 2; bRh += 2; }
  if (skills.has('sk_暴風神射') && isRanged) { bRd += 4; bRh += 2; }
  if (skills.has('sk_風之神射') && isRanged) bRh += 5;
  if (skills.has('sk_靈魂昇華')) { bHpPct = 1.2; bMpPct = 1.2; }

  const eff = {
    str: (ch.attr.str || 8) + (pana.str || 0) + (bon['力量'] || 0) + (dollFx.str || 0) + bStr,
    dex: (ch.attr.dex || 8) + (pana.dex || 0) + (bon['敏捷'] || 0) + (dollFx.dex || 0) + bDex,
    con: (ch.attr.con || 8) + (pana.con || 0) + (bon['體質'] || 0),
    int: (ch.attr.int || 8) + (pana.int || 0) + (bon['智力'] || 0) + (dollFx.int || 0),
    wis: (ch.attr.wis || 8) + (pana.wis || 0) + (bon['精神'] || 0),
    cha: (ch.attr.cha || 8) + (pana.cha || 0) + (bon['魅力'] || 0) + (dollFx.cha || 0)
  };
  ch.eff = eff;

  const strT = calcStatTuple(gd, 'STR', eff.str);
  const dexT = calcStatTuple(gd, 'DEX', eff.dex);
  const intT = calcStatTuple(gd, 'INT', eff.int);
  const conT = calcStatTuple(gd, 'CON', eff.con);
  const wisT = calcStatTuple(gd, 'WIS', eff.wis);

  const gSpec = HP_MP_GROWTH[ch.cls] || HP_MP_GROWTH.knight;
  const lvlMinus1 = Math.max(0, lv - 1);
  ch.bHp = gSpec.hp + Math.floor(lvlMinus1 * Math.max(1, gSpec.hpG(ch.attr.con || 8)) + 1e-9);
  ch.bMp = gSpec.mp + Math.floor(lvlMinus1 * Math.max(0, gSpec.mpG(ch.attr.wis || 8)) + 1e-9);

  ch.maxHp = Math.round((ch.bHp + (bon['最大HP'] || 0) + (dollFx.hp || 0)) * bHpPct);
  ch.maxMp = Math.round((ch.bMp + (bon['最大MP'] || 0) + (dollFx.mp || 0)) * bMpPct);

  // Buffed baseline haste/brave + active speed spells
  const hasHasteSpell = skills.has('sk_加速術') || skills.has('sk_強力加速術');
  const buffAspd = ((ch.auto?.potType || 'haste') || hasHasteSpell) ? 0.67 : 1;
  const extraBraveAspd = ch.cls === 'knight' ? 0.67
    : (ch.cls === 'elf' || skills.has('sk_行走加速')) ? 0.85 : 1;
  ch.ranged = isRanged;
  ch.dice = wpn ? calcWeaponDice(gd, wpn.n) : [2, 2];

  const baseDmgBon = (bon['傷害'] || 0) + (bon['額外傷害'] || 0);
  const baseHitBon = (bon['命中'] || 0) + (bon['額外命中'] || 0);

  ch.ac = 10 + dexT[2] - Math.ceil(lv / clsDef.acLv) - acSum - (polyFx.ac || 0) + (dollFx.ac || 0) + bAc;
  ch.er = Math.floor(eff.dex / 2) + (polyFx.er || 0) + (dollFx.er || 0) + bEr;
  ch.mr = clsDef.mr + Math.max(0, (eff.wis - 10) * 4) + (bon['魔防'] || 0) + (polyFx.mr || 0) + bMr;

  const mBon = getActiveMasteryBonuses(ch);
  const drakeBon = cleanNames.has('德雷克的戒指') ? 1 : 0;
  ch.meleeDmg = strT[0] + (ch.ranged ? 0 : baseDmgBon) + (bon['近距離傷害'] || 0) + (polyFx.md || 0) + (dollFx.md || 0) + bMd + mBon.dmg + mBon.md;
  ch.meleeHit = strT[1] + (ch.ranged ? 0 : baseHitBon) + (bon['近距離命中'] || 0) + 4 + (clsDef.mh || 0) + (polyFx.mh || 0) + (dollFx.mh || 0) + bMh + mBon.hit + mBon.mh;
  ch.rangedDmg = dexT[0] + (ch.ranged ? baseDmgBon : 0) + (bon['遠距離傷害'] || 0) + (polyFx.rd || 0) + (dollFx.rd || 0) + bRd + mBon.dmg + mBon.rd;
  ch.rangedHit = dexT[1] + (ch.ranged ? baseHitBon : 0) + (bon['遠距離命中'] || 0) + (polyFx.rh || 0) + (dollFx.rh || 0) + bRh + mBon.hit + mBon.rh;

  ch.meleeCrit = strT[2] + (clsDef.crit || 0) + (dollFx.critM || 0) + mBon.mc;
  ch.rangedCrit = dexT[4] + (dollFx.critR || 0);

  ch.magicDmg = intT[0] + (bon['魔法傷害'] || 0) + (polyFx.mg || 0) + (dollFx.mgd || 0);
  ch.magicHit = intT[1] + (bon['魔法命中'] || 0);
  ch.sp = intT[2] + (bon['額外魔法點數'] || 0) + (polyFx.sp || 0);
  ch.mpReduce = intT[3];
  ch.magicCrit = intT[4] + (dollFx.mcrit || 0);

  ch.hpRegen = 12 + conT[0] + (bon['HP恢復'] || 0) + (dollFx.hpRegen || 0);
  ch.mpRegen = wisT[0] + (bon['MP恢復'] || 0) + (polyFx.mpr || 0) + (dollFx.mpr || 0) + bMpr;
  ch.extraDmg = polyFx.xdmg || 0;
  ch.extraHit = polyFx.xhit || 0;
  ch.sumHit = (polyFx.sh || 0) + drakeBon;
  ch.sumDmg = drakeBon * 5;
  ch.petHit = drakeBon;
  ch.petDmg = drakeBon * 5;
  ch.dr = (bon['傷害減免'] || 0) + (polyFx.dr || 0) + (dollFx.dr || 0) + bDr + (skills.has('sk_反擊屏障') && is2H ? 2 : 0);
  ch.pveDmg = 5 + (skills.has('sk_反擊屏障') && is2H ? 6 : 0);
  ch.pveDr = 4 + (skills.has('sk_聖結界') ? 10 : 0);
  ch.dollExp = dollFx.exp || 0;
  ch.dollPhys = dollFx.physPct || 0;

  // Apply equip mod stats (blessed/cursed/ancient/element/dia)
  for (const eq of Object.values(ch.eq || {})) {
    if (!eq) continue;
    const ms = getItemModStats(gd, eq);
    ch.extraDmg += ms.xdmg || 0;
    ch.extraHit += ms.xhit || 0;
    ch.sp += ms.sp || 0;
    ch.ac -= ms.ac || 0;
    ch.mr += ms.mr || 0;
    ch.magicDmg += ms.mg || 0;
    ch.er += ms.er || 0;
    ch.dr += ms.dr || 0;
    ch.meleeDmg += ms.md || 0;
    ch.meleeHit += ms.mh || 0;
    ch.rangedDmg += ms.rd || 0;
    ch.rangedHit += ms.rh || 0;
    ch.maxHp += ms.hp || 0;
    ch.maxMp += ms.mp || 0;
    ch.mpRegen += ms.mpr || 0;
    if (ms.eleDmg) {
      ch.wEle = { dmg: ms.eleDmg, vs: ms.eleVs, bonus: ms.eleBonus };
    }
  }

  // Apply active Pledge blessing auras (precise / blaze / brave / support)
  if (ch._pledgeAuras) {
    const pa = ch._pledgeAuras;
    if (pa.precise) ch.extraHit += 3;
    if (pa.blaze) {
      ch.hpRegen += 15;
      ch.mpRegen += 3;
    }
    if (pa.brave) {
      ch.extraDmg += 3;
      ch.sp += 6;
    }
    if (pa.support) ch.dr += 3;
  }

  const wpnAspd = wpnDef ? (WEAPON_ASPD[wpnDef.part] || 1) : 1;
  ch.aspd = +(buffAspd * extraBraveAspd * (clsDef.aspd || 1) * (1 - (polyFx.spd || 0) / 100) * wpnAspd).toFixed(2);
  ch.summon = getSummonSpec(ch);
  ch.expToNext = calcExpToNext(lv);
  ch.hp = Math.min(ch.hp == null ? ch.maxHp : ch.hp, ch.maxHp);
  ch.mp = Math.min(ch.mp == null ? ch.maxMp : ch.mp, ch.maxMp);
  return ch;
}

export function calcPower(gd, ch) {
  let p = 11 + (ch.level || 1) * 20;
  for (const eq of Object.values(ch.eq || {})) {
    if (!eq) continue;
    const en = eq.en || 0;
    p += 10 + en * en * 10;
    if (eq.bl === '祝福的') p += 30;
    if (eq.an) p += 50;
    if (eq.at && gd.equipMods.at[eq.at]) p += gd.equipMods.at[eq.at][1] * 20;
    if (Array.isArray(eq.dia)) p += eq.dia.length * 15;
  }
  return p;
}

export function createBotChar(gd, { name, cls, rawCls, alloc, personality, rng }) {
  const clsDef = gd.classes[cls] || gd.classes.knight;
  const attr = Object.assign({}, clsDef.baseAttr);
  if (alloc) {
    for (const [k, v] of Object.entries(alloc)) {
      attr[k] = (attr[k] || 8) + (v || 0);
    }
  }
  const ch = {
    name,
    cls,
    raw: rawCls || (`m_${cls}`),
    personality: personality || 'balanced',
    level: 1,
    exp: 0,
    gold: 5000,
    align: 0,
    kills: 0,
    bonus: 0,
    home: 'town_talking',
    zone: 'zone_training',
    huntMode: 'level',
    attr,
    eq: {},
    inv: [
      { n: '紅色藥水', cnt: 200 },
      { n: '自我加速藥水', cnt: 10 }
    ],
    skills: [],
    spells: [],
    buffs: {},
    mastery: {},
    mastVer: 28,
    doll: null,
    dollBag: [],
    rebirths: 0,
    poly: null,
    pana: {},
    levelLogs: [],
    tickLogs: [],
    auto: {
      potType: 'potion_heal',
      hpPot: 50,
      healHp: 60,
      atkMp: 20,
      openMp: 50,
      convertHp: 70,
      convertMp: 30,
      buffs: {}
    },
    afk: { zone: 'zone_training', at: Date.now() }
  };

  for (const itemName of clsDef.kit) {
    const slot = getEquipSlot(gd, itemName);
    if (slot) ch.eq[slot] = { n: itemName, en: 0 };
  }
  if (cls === 'elf') {
    ch.inv.push({ n: '銀箭', cnt: 1000 });
  }
  // Starter gift for diverse bot start variance
  if (rng && rng() < 0.2) ch.gold += 5000;

  recalcCharStats(gd, ch);
  ch.hp = ch.maxHp;
  ch.mp = ch.maxMp;
  return ch;
}

const HIGH_TIER_WEAPONS = new Set([
  '古老的劍', '古老的巨劍', '古老的弩槍', '惡魔王雙手劍', '鋼鐵瑪那魔杖', '雷雨之劍',
  '沙哈之弓', '惡魔王雙刀', '瑟魯基之劍', '幽暗十字弓', '幽暗鋼爪', '幽暗雙刀',
  '屠龍劍', '武官雙手劍', '暗黑十字弓', '暗黑鋼爪', '暗黑雙刀', '巴蘭卡鋼爪',
  '底比斯歐西里斯雙刀', '底比斯歐西里斯雙手劍', '底比斯歐西里斯魔杖', '底比斯歐西里斯弓',
  '赤焰之弓', '赤焰之劍', '熾炎天使弓', '紅水晶魔杖', '力量魔法杖', '黑法師之杖', '黑暗之劍'
]);

const MID_TIER_WEAPONS = new Set([
  '十字弓', '尤米弓', '銀光鋼爪', '銀光雙刀', '血色巨劍', '黑燄之劍', '巨劍', '牛人斧頭',
  '暗影鋼爪', '暗影雙刀', '死亡之指', '紅騎士之劍', '水晶魔杖', '瑪那魔杖', '美基魔法杖',
  '細劍', '水晶短劍', '狂風之斧', '破壞鋼爪'
]);

const HIGH_TIER_ARMORS = new Set([
  '水龍鱗盔甲', '火龍鱗盔甲', '地龍鱗盔甲', '風龍鱗盔甲',
  '水屬性斗篷', '火屬性斗篷', '地屬性斗篷', '風屬性斗篷',
  '古老的皮盔甲', '古老的長袍', '古老的金屬盔甲', '古老的鱗甲',
  '伊娃之盾', '精靈金屬盔甲', '深水長靴', '艾爾穆的祝福', '力量手套', '體力臂甲',
  '古代守護臂甲', '古代法師臂甲', '古代神射臂甲', '古代鬥士臂甲',
  '光明身體腰帶', '光明精神腰帶', '光明靈魂腰帶',
  '巴土瑟之帽', '卡士柏之帽', '西瑪之帽', '馬庫爾之帽',
  '隱身斗篷', '銀光斗篷', '反射之盾', '瑪那水晶球', '黑暗斗篷', '黑暗頭飾'
]);

const MID_TIER_ARMORS = new Set([
  '鋼鐵金屬盔甲', '鋼鐵頭盔', '鋼鐵盾牌', '鋼鐵手套', '鋼鐵長靴',
  '藍海賊頭巾', '藍海賊皮盔甲', '藍海賊手套', '藍海賊長靴', '藍海賊斗篷', '曼波帽子', '曼波外套',
  '保護者斗篷', 'T恤', '精靈T恤', '精靈鏈甲', '精靈盾牌', '精靈護胸金屬板',
  '精靈斗篷', '精靈敏捷頭盔', '精靈體質頭盔', '法師之帽', '法師長袍',
  '紅騎士頭巾', '紅騎士盾牌', '瑪那斗篷', '魔法能量之書', '腕甲', '水晶手套',
  '影子面具', '影子手套', '影子長靴', '抗魔法頭盔', '抗魔法鏈甲', '抗魔法斗篷',
  '銀騎士之盾', '身體腰帶', '精神腰帶', '靈魂腰帶'
]);

/**
 * Classify equipment into 'high', 'mid', or 'low' progression tier.
 */
export function getGearTier(gd, itemName) {
  const raw = String(itemName || '');
  const clean = cleanItemName(raw);
  if (!clean) return 'low';
  if (raw.startsWith('★') || /^冰涼/.test(clean)) return 'high';
  const def = getItemDef(gd, clean);
  if (HIGH_TIER_WEAPONS.has(clean) || HIGH_TIER_ARMORS.has(clean)) return 'high';
  if (/^(武官|神官|死亡騎士|克特|惡魔|黑長者|墮落|暗殺軍王|法令軍王|魔獸軍王|大將軍)/.test(clean)) return 'high';
  if (MID_TIER_WEAPONS.has(clean) || MID_TIER_ARMORS.has(clean) || /^拉斯塔巴德/.test(clean)) return 'mid';
  if (def && def.type === '飾品') return (def.sell || 0) >= 3000 ? 'high' : 'mid';
  return 'low';
}

export function scoreItemForChar(gd, ch, itemObj) {
  const def = getItemDef(gd, itemObj.n);
  if (!def) return -1;
  if (def.desc && def.desc.join('').includes('無法裝備')) return -1;
  const clsName = (gd.classes[ch.cls] || {}).n;
  const allowed = String(def.cls || '全職業');
  if (allowed !== '全職業' && !allowed.split('／').includes(clsName)) return -1;

  const en = itemObj.en || 0;
  const tier = getGearTier(gd, itemObj.n);
  let score = en * 18;
  if (def.type === '武器') {
    const [d1, d2] = calcWeaponDice(gd, itemObj.n);
    const isBow = /弓/.test(def.part || '');
    // Keep class affinity: elf prefers bow, knight/dark prefer melee, mage prefers staff/dagger
    if (ch.cls === 'elf' && !isBow) score -= 50;
    if (ch.cls !== 'elf' && isBow) score -= 100;
    score += (d1 + d2) * 1.5;
    if (tier === 'high') score += 75;
    else if (tier === 'mid') score += 32;
    if (cleanItemName(itemObj.n) === '尤米弓') score += 18;
    if (ch.cls === 'mage' && /法杖|魔杖/.test((def.part || '') + itemObj.n)) score += 45;
    if (ch.cls === 'mage' && itemObj.n === '水晶魔杖') score += 30;
  } else {
    score += (+def.df || 0) * 6;
    if (tier === 'high') score += 35;
    else if (tier === 'mid') score += 14;
    if (cleanItemName(itemObj.n) === '精靈金屬盔甲') score += 30;
  }
  for (const [k, v] of Object.entries(def.bon || {})) {
    if (typeof v === 'number') score += v * 5;
  }
  for (const [k, v] of Object.entries(def.perEn || {})) {
    if (typeof v === 'number') score += v * en * 5;
  }
  if (itemObj.bl === '祝福的') score += 20;
  if (itemObj.an) score += 35;
  if (Array.isArray(itemObj.dia)) score += itemObj.dia.length * 15;
  return score;
}

export function getVillageForZone(zoneId) {
  const id = String(zoneId || '');
  if (!id) return 'town_talking';
  if (id.startsWith('town_')) return id;
  if (/^(training|talking_island|zone_13|zone_14)/.test(id)) return 'town_talking';
  if (/^(silver_knight|zone_34|zone_35|zone_36)/.test(id)) return 'town_silver_knight';
  if (/^(zone_01|elf_forest|zone_15|zone_16|zone_17)/.test(id)) return 'town_elf';
  if (/^(gludio|windwood|kent|desert|zone_0[6-9]|zone_1[0-2]|zone_2[2-5]|zone_32|zone_33)/.test(id)) return 'town_gludio';
  if (/^(heine|mirror_forest|eva_kingdom|oblivion_island|pirate_)/.test(id)) return 'town_heine';
  if (/^(zone_0[2-5]|crystal_cave)/.test(id)) return 'town_oren';
  if (/^(zone_3[7-9]|zone_40|zone_41|dream_island)/.test(id)) return 'town_ivory_tower';
  if (/^fire_dragon/.test(id)) return 'town_witon';
  if (/^(rastabad|dark_magic_lab|necro_training|elder_room)/.test(id)) return 'town_silent';
  return 'town_giran';
}

export function isZoneUnlockedForChar(zoneId, ch) {
  const lv = ch.level || 1;
  const pm = /^pride_f(\d+)$/.exec(zoneId || '');
  if (pm) {
    const f = +pm[1];
    if (f >= 41) return lv >= 58;
    if (f >= 31) return lv >= 60;
    if (f >= 21) return lv >= 58;
    if (f >= 11) return lv >= 55;
    return lv >= 50;
  }
  if (zoneId === 'pirate_dg3') return lv >= 53;
  if (zoneId === 'pirate_dg2') return lv >= 50;
  if (zoneId === 'pirate_dg1') return lv >= 48;
  if (zoneId === 'pirate_island') return lv >= 45;
  if (zoneId === 'twilight_mt') return lv >= 55;
  if (zoneId === 'oblivion_island') return lv >= 41;
  if (zoneId === 'dream_island') return lv >= 39;
  if (/^(dark_magic_lab|necro_training|elder_room)$/.test(zoneId || '')) return lv >= 44;
  return true;
}

export function chooseHuntingZone(gd, ch) {
  const lv = ch.level || 1;
  const ac = ch.ac ?? 10;
  const huntingZones = gd.zones.filter(z => z.cat !== 'village' && Array.isArray(z.mobs) && z.mobs.length > 0 && isZoneUnlockedForChar(z.id, ch));

  let best = huntingZones[0];
  let bestScore = -1e9;
  for (const z of huntingZones) {
    const rec = z.recLv || 1;
    // Allow unlocked Pride Tower floors (up to lv+15) while keeping standard lv+6 cap elsewhere
    const maxRec = /^pride_f/.test(z.id) ? lv + 15 : lv + 6;
    if (rec > maxRec) continue;
    if (z.acReq != null && ac > z.acReq + 26) continue;
    // Prefer zones within [lv-4, lv+3] matching monster exp/HP ratio
    const diff = rec - lv;
    let sc = 100 - Math.abs(diff) * 8;
    if (z.acReq != null && ac > z.acReq) sc -= (ac - z.acReq) * 1.1;
    if (diff > 2) sc -= /^pride_f/.test(z.id) ? Math.min(28, diff * 2.5) : diff * 10;
    if (diff < -6) sc -= (-diff - 6) * 10;
    // Encourage entering newly unlocked milestone maps (Dream Island, Oblivion Island, Rastabad, Pride Tower, Twilight Mt)
    if (/^(dream_island|oblivion_island|pirate_island|pirate_dg|twilight_mt|rastabad_|dark_magic_lab|necro_training|elder_room|pride_f)/.test(z.id)) {
      sc += 18;
    }
    if (sc > bestScore) {
      bestScore = sc;
      best = z;
    }
  }
  return best || gd.zones[1];
}

const MAT_ZONE_RE = /^(皮革|高級皮革|骨頭碎片|不死族的骨頭|不死族的鑰匙|金屬塊|純粹的米索莉塊|粗糙的米索莉塊|黑色米索莉|米索莉線|米索莉金屬板|奧里哈魯根|奧里哈魯根金屬板|線|銀|精靈羽翼|魔法笛子|藍色長笛|安特的樹枝|安特的樹皮|潘的鬃毛|芮克妮的網|芮克妮的蛻皮|食人巨魔的血|變形怪的血|食屍鬼的指甲|食屍鬼的牙齒|骷髏頭|人魚之鱗|蛇女之鱗|光明的鱗片|火龍鱗|水龍鱗|風龍鱗|地龍鱗|火之氣息|水之氣息|風之氣息|地之氣息|惡魔之氣息|黑色血痕|海賊藏寶圖碎片|炎魔之心|炎魔之劍|炎魔之爪|元素石|精靈玉|魔法寶石|綠寶石|紅寶石|藍寶石|鑽石|品質綠寶石|品質紅寶石|品質藍寶石|品質鑽石|高品質綠寶石|高品質紅寶石|高品質藍寶石|高品質鑽石|三級黑魔石|四級黑魔石|五級黑魔石|古代鑰匙|墮落鑰匙|黑騎士的誓約|古老的交易文件|龍龜甲|雪怪首級|妖魔長老首級|都達瑪拉妖魔魔法書|甘地妖魔魔法書|那魯加妖魔魔法書|阿吐巴妖魔魔法書|受封印 被遺忘的劍|受封印 被遺忘的巨劍|受封印 被遺忘的弩槍|古代的卷軸|月光碎片|BOSS結晶|力量魔法頭盔|敏捷魔法頭盔|黑暗精靈水晶\(暗影之牙\))/;
const SCROLL_ZONE_RE = /對(武器|盔甲|飾品)施法的卷軸/;

export const TRIAL_QUESTS = [
  { id: 'knight_15', cls: 'knight', lv: 15, req: { '古老的交易文件': 1, '黑騎士的誓約': 1, '龍龜甲': 1 }, rw: ['紅騎士頭巾'] },
  { id: 'knight_30a', cls: 'knight', lv: 30, req: { '夏洛伯之爪': 1 }, rw: ['紅騎士之劍'] },
  { id: 'knight_30b', cls: 'knight', lv: 30, req: { '蛇女之鱗': 1 }, rw: ['紅騎士盾牌'] },
  { id: 'knight_45', cls: 'knight', lv: 45, req: { '夜之視野': 1, '古代鑰匙': 1 }, rw: ['勇敢皮帶'] },
  { id: 'knight_50_d', cls: 'knight', lv: 50, req: { '炎魔之心': 1, '炎魔之劍': 1 }, rw: ['黑燄之劍'] },
  { id: 'mage_15', cls: 'mage', lv: 15, req: { '食屍鬼的指甲': 1, '食屍鬼的牙齒': 1, '骷髏頭': 1 }, rw: ['魔法能量之書'] },
  { id: 'mage_30', cls: 'mage', lv: 30, req: { '不死族的鑰匙': 1, '不死族的骨頭': 1 }, rw: ['水晶魔杖'] },
  { id: 'mage_45', cls: 'mage', lv: 45, req: { '變形怪的血': 1 }, rw: ['瑪那魔杖', '瑪那斗篷'] },
  { id: 'mage_50_d', cls: 'mage', lv: 50, req: { '炎魔之心': 1, '炎魔之爪': 1 }, rw: ['瑪那水晶球'] },
  { id: 'elf_15', cls: 'elf', lv: 15, req: { '都達瑪拉妖魔魔法書': 1, '那魯加妖魔魔法書': 1, '甘地妖魔魔法書': 1, '阿吐巴妖魔魔法書': 1 }, rw: ['精靈敏捷頭盔', '精靈體質頭盔'] },
  { id: 'elf_30', cls: 'elf', lv: 30, req: { '受詛咒的精靈書': 1 }, rw: ['精靈水晶(召喚屬性精靈)', '精靈T恤'] },
  { id: 'elf_45', cls: 'elf', lv: 45, req: { '藍色長笛': 1, '古代鑰匙': 1 }, rw: ['保護者手套', '精靈水晶(召喚強力屬性精靈)'] },
  { id: 'elf_50_d', cls: 'elf', lv: 50, req: { '炎魔之心': 1, '炎魔之爪': 1 }, rw: ['赤焰之弓', '赤焰之劍'] },
  { id: 'dark_15', cls: 'dark', lv: 15, req: { '妖魔長老首級': 1 }, rw: ['影子面具'] },
  { id: 'dark_30', cls: 'dark', lv: 30, req: { '死亡誓約': 1 }, rw: ['影子手套'] },
  { id: 'dark_45', cls: 'dark', lv: 45, req: { '雪怪首級': 1 }, rw: ['影子長靴'] },
  { id: 'dark_50', cls: 'dark', lv: 50, req: { '墮落鑰匙': 1 }, rw: ['死亡之指'] },
  { id: 'dark_50_d', cls: 'dark', lv: 50, req: { '炎魔之心': 1, '炎魔之劍': 1, '炎魔之爪': 1 }, rw: ['黑燄之劍', '赤焰之劍'] }
];

export function getZoneProfiles(gd) {
  if (gd._zoneProfiles) return gd._zoneProfiles;
  const profiles = [];
  for (const z of (gd.zones || [])) {
    if (z.cat === 'village' || !Array.isArray(z.mobs) || !z.mobs.length) continue;
    let matScore = 0;
    let scrollScore = 0;
    let panaScore = 0;
    const dropItems = new Set();
    for (const mn of z.mobs) {
      const m = gd.mons?.[mn];
      const dt = gd.dropTable?.[mn];
      if ((m?.lv || 1) >= 40 && (m?.maxHp || m?.hp || 0) >= 1000) {
        panaScore += 1.2;
      }
      if (!dt) continue;
      for (const [dn, pct] of (dt.explicit || [])) {
        const clean = cleanItemName(dn);
        dropItems.add(clean);
        if (MAT_ZONE_RE.test(clean)) matScore += pct;
        if (SCROLL_ZONE_RE.test(clean)) scrollScore += pct;
        if (/^萬能藥\(|^純白的萬能藥$/.test(clean)) panaScore += pct * 25;
      }
      for (const dn of (dt.extra || [])) {
        const clean = cleanItemName(dn);
        dropItems.add(clean);
        if (MAT_ZONE_RE.test(clean)) matScore += 1;
        if (SCROLL_ZONE_RE.test(clean)) scrollScore += 1;
        if (/^萬能藥\(|^純白的萬能藥$/.test(clean)) panaScore += 5;
      }
    }
    if (/^(妖精森林周邊|眠龍洞穴[123]樓)$/.test(z.name)) matScore += 12;
    profiles.push({
      zone: z,
      recLv: z.recLv || 1,
      acReq: z.acReq ?? null,
      matScore,
      scrollScore,
      panaScore,
      dropItems
    });
  }
  gd._zoneProfiles = profiles;
  return profiles;
}

function pickWeightedZone(candidates, weightFn, rng) {
  let total = 0;
  const weights = candidates.map(c => {
    const w = Math.max(0.01, weightFn(c));
    total += w;
    return w;
  });
  let r = rng() * (total || 1);
  for (let i = 0; i < candidates.length; i++) {
    r -= weights[i];
    if (r <= 0) return candidates[i].zone;
  }
  return candidates[0].zone;
}

export function isCapableForZone(gd, ch, zone) {
  if (!zone || !isZoneUnlockedForChar(zone.id, ch)) return false;
  const lv = ch.level || 1;
  const ac = ch.ac ?? 10;
  if (lv < (zone.recLv || 1)) return false;
  if (zone.acReq != null && ac > zone.acReq + 16) return false;
  const mobs = (zone.mobs || []).map(n => Object.assign({ n }, gd.mons?.[n])).filter(m => m && m.hp);
  if (!mobs.length) return false;
  let avgTtk = 0;
  let avgInDps = 0;
  for (const m of mobs) {
    const dps = expectedMonsterDPS(gd, ch, m);
    avgTtk += Math.max(1.2, (m.hp || 50) / dps);
    avgInDps += expectedIncomingDPS(gd, ch, m, zone.id);
  }
  avgTtk /= mobs.length;
  avgInDps /= mobs.length;
  const netDmgPerSec = Math.max(0, avgInDps - (ch.hpRegen || 12) / 5);
  return avgTtk <= 30 && netDmgPerSec <= (ch.maxHp || 100) * 0.14 && netDmgPerSec <= 32;
}

export function chooseHuntingTask(gd, ch, rng, personality = 'balanced', marketNeeds = null) {
  const lv = ch.level || 1;
  const ac = ch.ac ?? 10;
  const profiles = getZoneProfiles(gd);

  // Precompute bag clean-item counts and usable scroll count in one O(N) pass
  const invCleanCounts = new Map();
  let usableScrolls = 0;
  for (const x of (ch.inv || [])) {
    if (!x) continue;
    const c = cleanItemName(x.n);
    invCleanCounts.set(c, (invCleanCounts.get(c) || 0) + (x.cnt || 1));
    if (c === '對武器施法的卷軸' || c === '對盔甲施法的卷軸') {
      usableScrolls += Math.max(0, (x.cnt || 1) - (x.sellCnt || 0));
    }
  }

  // Check incomplete class trials and missing ingredients so bots revisit trial drop zones!
  const doneTrials = ch.trialsDone || {};
  const missingTrialMats = new Set();
  for (const t of TRIAL_QUESTS) {
    if (t.cls !== ch.cls || lv < t.lv || doneTrials[t.id]) continue;
    for (const [mn, need] of Object.entries(t.req)) {
      if ((invCleanCounts.get(mn) || 0) < need) missingTrialMats.add(mn);
    }
  }

  // Check incomplete class masteries for missing acc/bkItems materials or targeted kill zones
  const missingMasteryMats = new Set();
  const targetKillZones = new Set();
  const targetKillMobs = new Set();
  const mstMap = ch.mastery || {};
  const chSkills = new Set(ch.skills || []);
  for (const m of MASTERY_DEFS) {
    if (m.cls !== ch.cls) continue;
    const st = mstMap[m.key];
    const mLv = st?.lv || 0;
    if (mLv >= m.cap) continue;
    if (m.need) {
      const reqDef = MASTERY_DEFS.find(x => x.key === m.need);
      if (reqDef && (mstMap[m.need]?.lv || 0) < reqDef.cap) continue;
    }
    if (m.needSkill && !chSkills.has(m.needSkill)) continue;
    if (m.acc && m.acc[mLv]) {
      for (const [mn, need] of m.acc[mLv]) {
        if ((st?.got?.[mn] || 0) < need) missingMasteryMats.add(mn);
      }
    }
    if (m.bkItems && m.bkItems[mLv]) {
      for (const [mn, need] of m.bkItems[mLv]) {
        if ((invCleanCounts.get(mn) || 0) < need) missingMasteryMats.add(mn);
      }
    }
    if (m.kill && m.kill[mLv] && (st?.exp || 0) < m.kill[mLv][0]) {
      const [, zName] = m.kill[mLv];
      if (zName) targetKillZones.add(zName);
      if (m.tm?.[mLv]) targetKillMobs.add(m.tm[mLv]);
      if (m.tmAny?.[mLv]) targetKillMobs.add(m.tmAny[mLv]);
    }
  }

  // Mixed behavior probabilities per personality (strong grinders/high-lv also farm mats/trials/panaceas!)
  const modeRates = {
    grinder: { mat: 0.12, scroll: 0.08, pana: 0.30 },
    gambler: { mat: 0.10, scroll: 0.25, pana: 0.22 },
    merchant: { mat: 0.18, scroll: 0.22, pana: 0.36 },
    conservative: { mat: 0.22, scroll: 0.08, pana: 0.26 },
    balanced: { mat: 0.12, scroll: 0.14, pana: 0.30 }
  };
  const base = modeRates[personality] || modeRates.balanced;
  let matProb = base.mat;
  let scrollProb = base.scroll;
  let panaProb = lv >= 39 ? base.pana : 0;

  // Individual bot flavor (deterministic per name) so some players focus more on scrolls, crafting, or panaceas
  const trait = hashSeed(ch.name, 'huntTrait') % 10;
  if (trait < 2) scrollProb += 0.10;
  else if (trait < 4) matProb += 0.08;
  else if (trait < 7 && lv >= 39) panaProb += 0.12;

  const totalPana = Object.values(ch.pana || {}).reduce((a, b) => a + b, 0);
  if (lv >= 39 && totalPana < getPanaceaCap(ch)) panaProb += 0.15;
  const wpnTier = ch.eq?.wpn ? getGearTier(gd, ch.eq.wpn.n) : 'low';
  if (lv >= 28 && wpnTier === 'low') matProb += 0.16; // Mid-game: actively farm materials to transition off low-tier gear!
  else if (lv >= 42 && wpnTier !== 'high') matProb += 0.08;
  else if (lv >= 30) matProb += 0.04;
  if (missingTrialMats.size > 0) matProb += 0.16; // Seek incomplete class trial materials!
  if (lv >= 18 && missingMasteryMats.size > 0) matProb += 0.14; // Seek mastery materials (headgear/ores/scrolls/etc.)
  if (lv >= 15 && (ch.gold || 0) < 40000) scrollProb += 0.10; // Need gold/scrolls -> hunt scroll zones

  // Dynamic scroll-hunting & ore-mining response to personal reserve and Exchange scarcity
  if (lv >= 15 && usableScrolls < 6) {
    scrollProb += (personality === 'merchant' || personality === 'gambler') ? 0.18 : (personality === 'balanced' ? 0.12 : 0.08);
  }
  if (lv >= 15 && marketNeeds && (marketNeeds.scrollSupply || 0) < 60) {
    scrollProb += 0.08;
  }
  const wantMithrilMarket = !!(marketNeeds && (marketNeeds.mithrilSupply || 0) < 300);
  const wantMetalMarket = !!(marketNeeds && (marketNeeds.metalSupply || 0) < 300);
  if (lv >= 15 && (wantMithrilMarket || wantMetalMarket)) {
    matProb += (personality === 'conservative' || personality === 'merchant' || personality === 'balanced') ? 0.12 : 0.06;
  }

  const roll = rng();
  const survivable = profiles.filter(p =>
    isZoneUnlockedForChar(p.zone.id, ch) &&
    p.recLv <= (/^pride_f/.test(p.zone.id) ? lv + 15 : lv + 6) &&
    (p.acReq == null || ac <= p.acReq + 26)
  );

  // Dedicated farmers (伐伐伐木工01~04): 40% basic materials, 40% Elmore Battlefield (only when capable), 20% other hunting zones
  if (ch.basicMatFarmer) {
    const fRoll = rng();
    if (fRoll < 0.40) {
      const basicMatSet = ['皮革', '高級皮革', '金屬塊', '骨頭碎片', '線', '白色布料', '紅色布料', '藍色布料', '安特的樹枝', '安特的樹皮', '潘的鬃毛', '精靈玉', '粗糙的米索莉塊', '純粹的米索莉塊'];
      const basicCands = survivable.filter(p => p.recLv <= 18 && p.matScore >= 70 && basicMatSet.some(m => p.dropItems.has(m)));
      if (basicCands.length) {
        const picked = pickWeightedZone(basicCands, c => {
          const hitCnt = basicMatSet.reduce((s, m) => s + (c.dropItems.has(m) ? 1 : 0), 0);
          const lowBonus = c.recLv <= 12 ? 1.5 : 1.0;
          const rawBonus = (c.dropItems.has('皮革') || c.dropItems.has('金屬塊') || c.dropItems.has('粗糙的米索莉塊') || c.dropItems.has('骨頭碎片')) ? 1.4 : 1.0;
          return Math.sqrt(c.matScore) * (1 + hitCnt * 0.35) * lowBonus * rawBonus;
        }, rng);
        return { zone: picked, mode: 'material' };
      }
    } else if (fRoll < 0.80) {
      const elmore = survivable.find(p => p.zone.id === 'zone_04' && isCapableForZone(gd, ch, p.zone));
      if (elmore) return { zone: elmore.zone, mode: 'level' };
    }
    return { zone: chooseHuntingZone(gd, ch), mode: 'level' };
  }

  // Adventurers (balanced) & Farmers (conservative): 10% Dragon Valley Dungeon 5F/6F + 10% Elmore / Dream Island (only when capable)
  if (personality === 'balanced' || personality === 'conservative') {
    const spotRoll = rng();
    if (spotRoll < 0.10) {
      const dv56 = survivable.filter(p => (p.zone.id === 'zone_30' || p.zone.id === 'zone_31') && isCapableForZone(gd, ch, p.zone));
      if (dv56.length) {
        return { zone: dv56[Math.floor(rng() * dv56.length)].zone, mode: 'level' };
      }
    } else if (spotRoll < 0.20) {
      const elDream = survivable.filter(p => (p.zone.id === 'zone_04' || p.zone.id === 'dream_island') && isCapableForZone(gd, ch, p.zone));
      if (elDream.length) {
        return { zone: elDream[Math.floor(rng() * elDream.length)].zone, mode: 'level' };
      }
    }
  }

  // If missing class trial ingredients, actively visit zones that drop them
  if (missingTrialMats.size > 0 && rng() < 0.24) {
    const trialCands = survivable.filter(p => {
      for (const mn of missingTrialMats) {
        if (p.dropItems.has(mn)) return true;
      }
      return false;
    });
    if (trialCands.length) {
      const picked = pickWeightedZone(trialCands, c => {
        let hits = 0;
        for (const mn of missingTrialMats) if (c.dropItems.has(mn)) hits++;
        return hits * 5 + Math.max(1, c.recLv * 0.2);
      }, rng);
      return { zone: picked, mode: 'material' };
    }
  }

  // If working on mastery kill zone or missing mastery materials (Lv.20+)
  if (lv >= 20 && (missingMasteryMats.size > 0 || targetKillZones.size > 0 || targetKillMobs.size > 0) && rng() < 0.35) {
    const mstCands = survivable.filter(p => {
      if (targetKillZones.has(p.zone.name)) return true;
      if (p.zone.name === '傲慢之塔1~10樓' && targetKillZones.has('傲慢之塔')) return true;
      if (/^pride_f/.test(p.zone.id) && targetKillZones.has('傲慢之塔')) return true;
      for (const mob of (p.zone.mobs || [])) if (targetKillMobs.has(mob)) return true;
      for (const mn of missingMasteryMats) {
        if (p.dropItems.has(mn)) return true;
        if (mn === '粗糙的米索莉塊' && /^(妖精森林周邊|眠龍洞穴[123]樓)$/.test(p.zone.name)) return true;
      }
      return false;
    });
    if (mstCands.length) {
      const picked = pickWeightedZone(mstCands, c => {
        let sc = 1;
        if (targetKillZones.has(c.zone.name) || (/^pride_f/.test(c.zone.id) && targetKillZones.has('傲慢之塔'))) sc += 8;
        for (const mob of (c.zone.mobs || [])) if (targetKillMobs.has(mob)) sc += 6;
        for (const mn of missingMasteryMats) {
          if (c.dropItems.has(mn)) sc += 4;
          if (mn === '粗糙的米索莉塊' && /^(妖精森林周邊|眠龍洞穴[123]樓)$/.test(c.zone.name)) sc += 6;
        }
        return sc;
      }, rng);
      return { zone: picked, mode: 'material' };
    }
  }

  if (lv >= 39 && roll < panaProb) {
    const panaCands = survivable.filter(p => p.panaScore > 0);
    if (panaCands.length) {
      const picked = pickWeightedZone(panaCands, c => Math.pow(c.panaScore, 1.15) * (c.zone.id === 'dream_island' ? 2.2 : 1), rng);
      return { zone: picked, mode: 'panacea' };
    }
  } else if (lv >= 4 && roll < panaProb + matProb) {
    const matCands = survivable.filter(p => p.matScore >= 5);
    if (matCands.length) {
      // Allow high-level players to visit material hotspots (Ore caves, Elf forest, Oren ash, Rastabad/Silent dark stones, Dragons, etc.)
      const armTier = ch.eq?.armor ? getGearTier(gd, ch.eq.armor.n) : 'low';
      const needHighDiamond = lv >= 30 && armTier !== 'high' && (invCleanCounts.get('高品質鑽石') || 0) < 1;
      const seekMidHighMats = (lv >= 28 && wpnTier !== 'high') || needHighDiamond;
      const picked = pickWeightedZone(matCands, c => {
        const lvAffinity = c.recLv <= lv ? 1 / (1 + Math.max(0, lv - c.recLv) * ((wantMithrilMarket || wantMetalMarket) ? 0.025 : 0.04)) : 0.6;
        let oreMul = 1;
        if (wantMithrilMarket && /^(妖精森林周邊|眠龍洞穴[123]樓)$/.test(c.zone.name)) oreMul *= 2.4;
        if (wantMetalMarket && c.dropItems.has('金屬塊')) oreMul *= 2.0;
        if (seekMidHighMats) {
          if (/^(妖精森林周邊|眠龍洞穴[123]樓|火龍窟|龍之谷|象牙塔)/.test(c.zone.name)) oreMul *= 1.45;
          if (c.dropItems.has('火龍鱗') || c.dropItems.has('水龍鱗') || c.dropItems.has('地龍鱗') || c.dropItems.has('風龍鱗') || c.dropItems.has('阿西塔基奧的灰燼') || c.dropItems.has('元素石') || c.dropItems.has('三級黑魔石')) oreMul *= 1.5;
          if (needHighDiamond && c.dropItems.has('高品質鑽石')) oreMul *= 1.85;
        }
        return Math.sqrt(c.matScore) * lvAffinity * (c.recLv <= 26 ? 1.35 : 1) * oreMul;
      }, rng);
      return { zone: picked, mode: 'material' };
    }
  } else if (lv >= 10 && roll < panaProb + matProb + scrollProb) {
    const scrollCands = survivable.filter(p => p.scrollScore >= 1.2);
    if (scrollCands.length) {
      const picked = pickWeightedZone(scrollCands, c => Math.pow(c.scrollScore, 0.85) * (c.recLv >= 15 ? 1.2 : 0.7), rng);
      return { zone: picked, mode: 'scroll' };
    }
  }

  return { zone: chooseHuntingZone(gd, ch), mode: 'level' };
}

export function expectedMonsterDPS(gd, ch, mon) {
  const skills = new Set(ch.skills || []);
  const hitVal = (ch.ranged ? ch.rangedHit : ch.meleeHit) + (ch.extraHit || 0);
  const hitProb = Math.max(0.15, Math.min(0.95, 0.85 + (hitVal - (mon.lv - (mon.ac || 0) / 2)) * 0.015));
  const critProb = Math.min(0.8, (5 + (ch.ranged ? ch.rangedCrit : ch.meleeCrit)) / 100);
  const avgDice = (ch.dice[0] + 1) / 2 + (ch.ranged ? 3 : 0);
  const baseStat = ch.ranged ? ch.rangedDmg : ch.meleeDmg;

  // Passive / active melee & ranged skill multipliers
  let dmgMul = 1;
  if (!ch.ranged) {
    if (skills.has('sk_雙重破壞')) dmgMul *= 1.30;
    if (skills.has('sk_燃燒鬥志')) dmgMul *= 1.15;
    if (skills.has('sk_烈焰之魂')) dmgMul *= 1.35;
    else if (skills.has('sk_屬性之火')) dmgMul *= 1.22;
  }
  const eleDmg = ch.wEle ? ch.wEle.dmg : 0;
  const rawHitDmg = Math.max(1, (avgDice + baseStat) * dmgMul * (1 + critProb) + (ch.extraDmg || 0) + eleDmg + (ch.pveDmg || 0));
  const atkInterval = Math.max(0.35, 1.0 * (ch.aspd || 1));
  let physDps = (rawHitDmg * hitProb) / atkInterval;
  if (ch.dollPhys) physDps *= (1 + ch.dollPhys / 100);

  // Active attack skills sustained by MP regen
  const mpPerSec = Math.max(0.4, (ch.mpRegen || 3) / 16 + ((ch.maxMp || 40) / 300));
  let skillDps = 0;

  if (ch.ranged && skills.has('sk_三重矢')) {
    const castsPerSec = Math.min(0.6, mpPerSec / 15);
    skillDps += castsPerSec * (rawHitDmg * hitProb * 2.4);
  } else if (skills.has('sk_會心一擊') && !ch.ranged) {
    skillDps += 0.25 * rawHitDmg * hitProb;
  } else if (skills.has('sk_衝擊之暈') && !ch.ranged) {
    const castsPerSec = Math.min(0.25, mpPerSec / 12);
    skillDps += castsPerSec * rawHitDmg * 1.1;
  }

  // Elf Spirit summon DPS
  if (skills.has('sk_召喚強力屬性精靈')) {
    skillDps += 18 + (ch.level || 1) * 0.6;
  } else if (skills.has('sk_召喚屬性精靈')) {
    skillDps += 10 + (ch.level || 1) * 0.35;
  }

  // Mage / hybrid active attack spells from gd.skills
  let bestSpellDps = 0;
  for (const sk of (gd.skills || [])) {
    if (sk.type !== 'atk' || !sk.dice || !skills.has(sk.id)) continue;
    const avgBase = (sk.dice[0] * (sk.dice[1] + 1)) / 2;
    const spellDmg = avgBase + (ch.magicDmg || 0) + (ch.sp || 0) * 1.35;
    const mpCost = Math.max(1, (sk.mp || 5) - Math.floor((ch.mpReduce || 0) * 0.5));
    const castsPerSec = Math.min(0.9, mpPerSec / mpCost);
    const d = spellDmg * castsPerSec;
    if (d > bestSpellDps) bestSpellDps = d;
  }
  if (!bestSpellDps && ch.cls === 'mage' && ch.level >= 15) {
    bestSpellDps = Math.max(0, (ch.magicDmg || 0) + (ch.sp || 0) * 1.4) * 0.4;
  }
  skillDps += bestSpellDps;

  // Summon monster DPS (sk_召喚術)
  let summonDps = 0;
  const sum = ch.summon || getSummonSpec(ch);
  if (sum) {
    const hasRing = Object.values(ch.eq || {}).some(e => e && e.n === '召喚控制戒指');
    const ringBon = hasRing ? 10 : 0;
    const cha = (ch.eff && ch.eff.cha) || (ch.attr && ch.attr.cha) || 8;
    const sumHitRaw = (ch.level || 1) + (sum.mod || 0) + cha + (ch.sumHit || 0) + ringBon - (mon.lv || 1) + (mon.ac || 0) / 2;
    const sumHitProb = Math.max(0.05, Math.min(0.95, sumHitRaw * 0.05));
    const avgSumDice = sum.dice[0] * (sum.dice[1] + 1) / 2;
    const acMit = Math.floor(Math.max(0, -(mon.ac || 0)) / 2.75);
    let singleHit = Math.max(1, avgSumDice + Math.floor((cha * (ch.level || 1)) / 60) + ringBon + (ch.sumDmg || 0) - acMit);
    if (sum.n === '黑豹') singleHit *= 1.5;
    summonDps = (singleHit * sumHitProb * (sum.cnt || 1)) / 1.4;
  }

  return Math.max(1, physDps + skillDps + summonDps);
}

export function expectedIncomingDPS(gd, ch, mon, zoneId) {
  const skills = new Set(ch.skills || []);
  const monAtkMul = gd.monAtkMap[mon.n] || 1;
  const isPride = /^pride_f/.test(zoneId || '');
  const baseHit = isPride ? 0.9 : 0.7;
  const lvDiff = mon.lv - ch.level;
  const hitProb = Math.max(0.1, Math.min(0.95, baseHit + lvDiff * (lvDiff < 0 ? 0.005 : 0.02) + (ch.ac || 0) * 0.004));
  const evade = Math.min(0.45, ((ch.er || 0) * 0.5) / 100);
  const monBaseDmg = (mon.lv * 1.2 + (mon.lv * mon.lv) / 40) * monAtkMul;
  const acFactor = ch.ac < 0 ? 1 - (-ch.ac) / (50 - ch.ac) : 1;
  const acHard = 1 - Math.min(0.6, Math.max(0, -(ch.ac || 0) - 80) * 0.025);
  let raw = Math.max(1, Math.floor(monBaseDmg * acFactor * acHard) - (ch.dr || 0) - (ch.pveDr || 0));
  if (skills.has('sk_聖結界')) raw = Math.max(1, Math.round(raw * 0.65));
  // Average monster attack interval ~ 1.6s
  return (raw * hitProb * (1 - evade)) / 1.6;
}

export function addItemToInv(gd, ch, itemName, cnt = 1, extra = null) {
  const clean = normalizeItemName(gd, itemName);
  const def = getItemDef(gd, clean);
  if (!ch.inv) ch.inv = [];
  const isStackableCraftInter = /^(潘的角|覆上奧里哈魯根的角|覆上米索莉的角|奧里哈魯根的劍身|長劍的劍身|短劍的劍身)$/.test(clean);
  const stackable = !extra && def && (isStackableCraftInter || !['武器', '防具', '飾品'].includes(def.type));
  if (stackable) {
    const found = ch.inv.find(it => it.n === clean && !(it.en > 0) && !it.lock && !it.dia);
    if (found) {
      found.cnt = (found.cnt || 1) + cnt;
      return;
    }
  }
  for (let i = 0; i < (stackable ? 1 : cnt); i++) {
    const obj = { n: clean, cnt: stackable ? cnt : 1 };
    if (extra) Object.assign(obj, extra);
    ch.inv.push(obj);
  }
}

export function removeItemFromInv(ch, idx, cnt = 1, fromSell = false) {
  const it = ch.inv[idx];
  if (!it) return false;
  if ((it.cnt || 1) <= cnt) {
    ch.inv.splice(idx, 1);
  } else {
    it.cnt -= cnt;
    if (it.decidedCnt != null) {
      it.decidedCnt = Math.max(0, Math.min(it.cnt, it.decidedCnt - cnt));
    }
    if (it.sellCnt != null) {
      if (fromSell) it.sellCnt = Math.max(0, it.sellCnt - cnt);
      it.sellCnt = Math.min(it.cnt, it.sellCnt);
    }
  }
  return true;
}

export function simulateHourHunt(gd, ch, zone, rng, cfg) {
  const mult = cfg.multipliers;
  const paDragonLv = Math.min(5, Math.max(0, Number(ch._pledgeAuras?.dragonLv || 0)));
  const dragonExpBonus = [0, 5, 7, 10, 12, 15][paDragonLv] || 0;
  const dragonGoldBonus = [0, 0, 0, 5, 5, 10][paDragonLv] || 0;
  const expMul = (mult.exp_mul ?? 1) * (1 + dragonExpBonus / 100);
  const goldMul = (mult.gold_mul ?? 1) * (1 + dragonGoldBonus / 100);
  const dropMul = mult.drop_mul ?? 1;
  const catchupMul = mult.catchup_exp_mul ?? 1;
  const rarePct = mult.rare_rate_pct ?? 0.01;

  const mobs = (zone.mobs || []).map(n => Object.assign({ n }, gd.mons[n])).filter(m => m && m.hp);
  if (!mobs.length) return { kills: 0, expGained: 0, goldGained: 0, drops: [] };

  // Weighted random pick if zone.mobW exists or hunting specifically for Panaceas
  const pickWeighted = () => {
    const isPanaHunt = ch.huntMode === 'panacea';
    if (!zone.mobW && !isPanaHunt) return mobs[Math.floor(rng() * mobs.length)];
    let total = 0;
    const weights = mobs.map(m => {
      let w = (zone.mobW && zone.mobW[m.n] != null) ? zone.mobW[m.n] : 1;
      if (isPanaHunt) {
        const dt = gd.dropTable?.[m.n];
        const hasDirectPana = (dt?.explicit || []).some(([n]) => /^萬能藥\(/.test(n));
        if (hasDirectPana) w *= 2.5;
        else if ((m.lv || 1) >= 40 && (m.maxHp || m.hp || 0) >= 1000) w *= 1.6;
      }
      total += w;
      return w;
    });
    let r = rng() * (total || 1);
    for (let i = 0; i < mobs.length; i++) {
      r -= weights[i];
      if (r <= 0) return mobs[i];
    }
    return mobs[0];
  };

  // Evaluate average monster in zone for analytical 1-hour combat pacing
  let avgTtk = 0;
  let avgInDps = 0;
  for (const m of mobs) {
    const dps = expectedMonsterDPS(gd, ch, m);
    const ttk = Math.max(1.2, (m.hp || 50) / dps);
    avgTtk += ttk;
    avgInDps += expectedIncomingDPS(gd, ch, m, zone.id);
  }
  avgTtk /= mobs.length;
  avgInDps /= mobs.length;

  // Net damage after natural HP regen (~2 HP/sec)
  const netDmgPerSec = Math.max(0, avgInDps - (ch.hpRegen || 12) / 5);
  // 1 in-game hour = 3600s, search+respawn delay ~1.5s per kill
  const totalSec = 3600 * (cfg.in_game_hours_per_tick || 1);
  // Check survivability: potion budget (Red pot heals ~45HP, costs ~25g)
  const potHeal = 45;
  const potCostPerSec = (netDmgPerSec / potHeal) * 25;
  let effectiveUptime = 1.0;
  let died = false;
  if (netDmgPerSec > ch.maxHp * 0.22) {
    // Zone too dangerous -> frequent deaths / retreats
    effectiveUptime = 0.25;
    died = rng() < 0.35;
  } else if (netDmgPerSec > potHeal * 0.8) {
    effectiveUptime = 0.72;
  }

  const rawKills = Math.floor((totalSec * effectiveUptime) / (avgTtk + 1.5));
  const kills = Math.max(1, Math.min(900, rawKills));

  // Deduct consumable expenses (potions & arrows)
  const potCount = Math.floor((netDmgPerSec * totalSec * effectiveUptime) / potHeal);
  const potGoldCost = potCount * 22;
  const arrowGoldCost = ch.ranged ? kills * 3 * 2 : 0;

  let expGained = 0;
  let goldGained = 0;
  const drops = [];
  let levelsGained = 0;
  const levelUps = [];

  // Hoist per-zone mastery kill matching and drop batching outside the 900-kill inner loop
  ch.mastVer = 28;
  ch.mastery = ch.mastery || {};
  const curSkills = new Set(ch.skills || []);
  const isPrideZone = /^pride_f/.test(zone.id);
  const prideFloor = isPrideZone ? (+zone.id.slice(7) || 0) : 0;
  const isOreZone = /^(妖精森林周邊|眠龍洞穴[123]樓)$/.test(zone.name || '');
  const activeKillMasteries = [];
  for (const md of MASTERY_DEFS) {
    if (md.cls !== ch.cls || !md.kill) continue;
    if (md.need) {
      const reqDef = MASTERY_DEFS.find(x => x.key === md.need);
      if (reqDef && (ch.mastery[md.need]?.lv || 0) < reqDef.cap) continue;
    }
    if (md.needSkill && !curSkills.has(md.needSkill)) continue;
    const st = ch.mastery[md.key] || (ch.mastery[md.key] = { lv: 0, exp: 0, got: {}, on: false, ab: 'bal' });
    if (st.lv >= md.cap) continue;
    const kr = md.kill[st.lv];
    if (!kr) continue;
    activeKillMasteries.push({ md, st, needKills: kr[0], reqZoneName: kr[1] });
  }
  const mobMasteryHits = new Map();
  if (activeKillMasteries.length) {
    for (const m of mobs) {
      const hits = [];
      for (const item of activeKillMasteries) {
        const { md, st, needKills, reqZoneName } = item;
        const match = md.tmAny ? m.n === md.tmAny[st.lv]
          : md.tm ? (isPrideZone && m.n === md.tm[st.lv])
            : (!reqZoneName || reqZoneName === zone.name);
        if (match) hits.push([st, needKills]);
      }
      if (hits.length) mobMasteryHits.set(m.n, hits);
    }
  }
  const pendingDrops = new Map();
  const recordDrop = (dName) => {
    pendingDrops.set(dName, (pendingDrops.get(dName) || 0) + 1);
    drops.push(dName);
  };

  // Sample kills or compute per-kill rewards faithfully
  // Since kills <= 900 per tick, iterating each kill gives genuine stochastic drops & exact level-up monster!
  for (let k = 0; k < kills; k++) {
    const m = pickWeighted();
    const lvGoldMul = (ch.level || 1) <= 45 ? 2 : 1;
    const g = Math.round((m.maxHp || m.hp || 30) * goldMul * lvGoldMul);
    const diffPen = levelDiffPenalty((ch.level || 1) - (m.lv || 1));
    const e = Math.round((m.exp || 20) * expMul * catchupMul * diffPen * (1 + (ch.dollExp || 0) / 100));

    goldGained += g;
    expGained += e;
    ch.exp = (ch.exp || 0) + e;

    while (ch.exp >= ch.expToNext) {
      const fromLv = ch.level;
      ch.exp -= ch.expToNext;
      ch.level += 1;
      levelsGained += 1;
      if (ch.level > 50) {
        ch.bonus = (ch.bonus || 0) + 1;
        // Auto-allocate bonus stat according to class priority
        const prio = ch.cls === 'knight' ? ['str', 'con']
          : ch.cls === 'elf' ? ['dex', 'wis']
            : ch.cls === 'mage' ? ['int', 'wis']
              : ['str', 'dex'];
        const chosen = (ch.attr[prio[0]] || 8) < 35 ? prio[0] : prio[1];
        ch.attr[chosen] = (ch.attr[chosen] || 8) + 1;
      }
      recalcCharStats(gd, ch);
      levelUps.push({
        from: fromLv,
        to: ch.level,
        zoneId: zone.id,
        zoneName: zone.name,
        mob: m.n,
        mobLv: m.lv || 1
      });
    }

    // Drops from explicit / extra tables
    const dt = gd.dropTable[m.n];
    if (dt) {
      if (dt.explicit && dt.explicit.length) {
        const jenisMul = m.n === '扭曲的潔尼斯女王' ? 0.25 : 1;
        for (const [dName, ratePct] of dt.explicit) {
          if (rng() * 100 < ratePct * getItemDropMul(gd, cfg, dName) * jenisMul) {
            recordDrop(dName);
          }
        }
        for (const dName of (dt.extra || [])) {
          const pct = dName.startsWith('★') ? rarePct : 1;
          if (rng() * 100 < pct * getItemDropMul(gd, cfg, dName)) {
            recordDrop(dName);
          }
        }
      } else {
        const normal = (dt.extra || []).filter(x => !x.startsWith('★'));
        if (normal.length) {
          let hasOverride = false;
          for (let ni = 0; ni < normal.length; ni++) {
            if (getItemDropMul(gd, cfg, normal[ni]) !== dropMul) {
              hasOverride = true;
              break;
            }
          }
          if (!hasOverride) {
            if (rng() < 0.35 * dropMul) {
              recordDrop(normal[Math.floor(rng() * normal.length)]);
            }
          } else {
            const eachPct = 35 / normal.length;
            for (const dName of normal) {
              if (rng() * 100 < eachPct * getItemDropMul(gd, cfg, dName)) {
                recordDrop(dName);
              }
            }
          }
        }
        for (const dName of (dt.extra || [])) {
          if (dName.startsWith('★') && rng() * 100 < rarePct * getItemDropMul(gd, cfg, dName)) {
            recordDrop(dName);
          }
        }
      }
    }

    if (gd.breatheDrops[m.n] && rng() * 100 < 0.01 * getItemDropMul(gd, cfg, gd.breatheDrops[m.n])) {
      recordDrop(gd.breatheDrops[m.n]);
    }

    // Pure Panacea (純白的萬能藥) from Lv.40+ monsters/elites (3 craft into any 萬能藥)
    if ((m.lv || 1) >= 40) {
      const purePct = (m.maxHp || m.hp || 0) >= 1000 ? 0.28 : 0.05;
      if (rng() * 100 < purePct * getItemDropMul(gd, cfg, '純白的萬能藥')) {
        recordDrop('純白的萬能藥');
      }
      // Vanilla prefix-blessing scrolls from Lv.40+ monsters (0.01% tooltip rate so Exchange/exchange quest retain value)
      for (const blessScr of ['賦予武器祝福卷軸', '賦予盔甲祝福卷軸', '賦予飾品祝福卷軸']) {
        if (rng() * 100 < 0.01 * getItemDropMul(gd, cfg, blessScr)) {
          recordDrop(blessScr);
        }
      }
    }

    // Vanilla Arrogance Tower 21F+ & elite drops (excluding World Bosses per user request)
    if (isPrideZone && prideFloor >= 21 && rng() * 100 < 0.2 * getItemDropMul(gd, cfg, '祝福粉末')) {
      recordDrop('祝福粉末');
    }
    if (/^殘暴的(食屍鬼|史巴托|骷髏斧兵)$/.test(m.n) && rng() * 100 < 0.01 * getItemDropMul(gd, cfg, '黑色血痕')) {
      recordDrop('黑色血痕');
    }
    if (/^(恐怖的吸血鬼|死亡的殭屍王)$/.test(m.n) && rng() * 100 < 0.01 * getItemDropMul(gd, cfg, '技術書(反擊屏障)')) {
      recordDrop('技術書(反擊屏障)');
    }

    // Native Elf Forest / Sleepy Dragon Cave extra material drops (元素石 / 粗糙的米索莉塊 / 精靈玉)
    if (isOreZone) {
      for (const matName of ['元素石', '粗糙的米索莉塊', '精靈玉']) {
        if (rng() * 100 < 3 * getItemDropMul(gd, cfg, matName)) {
          recordDrop(matName);
        }
      }
    }

    const hits = mobMasteryHits.get(m.n);
    if (hits) {
      for (let hi = 0; hi < hits.length; hi++) {
        const pair = hits[hi];
        if (pair[0].exp < pair[1]) pair[0].exp += 1;
      }
    }
  }

  for (const [dName, qty] of pendingDrops) {
    addItemToInv(gd, ch, dName, qty);
  }

  const notableDrops = [...pendingDrops.entries()]
    .map(([name, qty]) => {
      const clean = String(name).replace(/^★/, '');
      const def = gd?.items?.[clean] || gd?.items?.[name];
      let rank = 0;
      if (String(name).startsWith('★') || /古代|龍鱗|奧里哈魯根|祝福的/.test(clean)) rank = 5;
      else if (/^(?:魔法書|精靈水晶|技術書|黑暗精靈水晶)\(/.test(clean)) rank = 4;
      else if (/卷軸/.test(clean) && !/解咒|回城|傳送/.test(clean)) rank = 3;
      else if (def && (def.type === '武器' || def.type === '防具' || def.type === '飾品')) rank = 2;
      else if (/寶石|鑽石|結晶|氣息|龍鱗|精靈玉|米索莉|奧里哈魯根|黑魔石|樹枝|鬃毛|皮|金屬塊|鐵塊|礦石|布料|線|網|魔法寶石|蘑菇汁|寶箱/.test(clean)) rank = 1;
      return { name: clean, raw: name, qty, rank };
    })
    .filter(x => x.rank >= 1)
    .sort((a, b) => (b.rank - a.rank) || (b.qty - a.qty))
    .slice(0, 4)
    .map(x => `${x.raw}${x.qty > 1 ? `×${x.qty}` : ''}`);

  ch.kills = (ch.kills || 0) + kills;
  ch.align = Math.min(32767, (ch.align || 0) + kills);
  const netGold = Math.max(0, goldGained - potGoldCost - arrowGoldCost);
  ch.gold = (ch.gold || 0) + netGold;

  if (died) {
    // Minor death EXP setback (5% of current expToNext, never drops level)
    ch.exp = Math.max(0, ch.exp - Math.floor((ch.expToNext || 100) * 0.05));
  }

  ch.zone = zone.id;
  ch.afk = { zone: zone.id, at: Date.now() };

  return {
    zoneId: zone.id,
    zoneName: zone.name,
    kills,
    expGained,
    goldGained: netGold,
    dropsCount: drops.length,
    notableDrops,
    levelsGained,
    levelUps,
    died
  };
}
