import fs from 'fs';
import vm from 'vm';
import path from 'path';

const INPUT_FILE = 'd:/1/Afei/QOO/tools/output/game-debug2.readable.js';
const OUT_FILE = 'd:/1/Afei/QOO/sim/gamedata.json';

const lines = fs.readFileSync(INPUT_FILE, 'utf8').split(/\r?\n/);

function slice(start1, end1) {
  return lines.slice(start1 - 1, end1).join('\n');
}
function closeDecl(start1, end1) {
  return slice(start1, end1).replace(/,\s*$/, ';');
}

// Build a clean JS snippet combining only the pure static data definitions & post-processing transforms
const script = `
const window = globalThis;
const navigator = { userAgent: '' };
const localStorage = { getItem: () => null, setItem: () => {} };
const setTimeout = () => 0;
const setInterval = () => 0;
const clearInterval = () => {};
const _0x56e5ca = () => '';
const _0x429043 = () => '';
const _0x2172 = () => '';
const _0x5994c9 = {};
const _0x2cb18d = (k, d) => d;
const _0x482cdd = (k, d) => d;

// 1. window.MOCK_DATA (lines 1428..14461)
${slice(1428, 14460)}
};

// 2 & 3. Core setup, post-processing, equip mods, gems, masteries, polys (lines 14463..15683)
let ${slice(14463, 15683)}

// 4. Potions, buffs, slot maps (lines 15733..15799)
${closeDecl(15733, 15799)}

// 5. Monster attack multipliers (lines 18413..18431)
const ${slice(18413, 18431)}

// 6. Monster drops & breatheDrops & sell price autofill (lines 15916..15930, 18510..18844)
const ${slice(15916, 15930)}
${slice(18510, 18844)}

// 7. Enhance table (lines 15975..15984)
const ${closeDecl(15975, 15984)}

// 8. Exact HP/MP level-up formulas (_0x316e0d, lines 21126..21151)
${slice(21126, 21151)}

// 9. Dolls (lines 27286..27566)
${closeDecl(27286, 27566)}

// Clean helpers to strip base64 data URIs and UI-only fields
function cleanItem(it) {
  const out = {};
  for (const [k, v] of Object.entries(it)) {
    if (k === 'img' || k === 'desc') continue;
    if (typeof v === 'string' && v.startsWith('data:')) continue;
    out[k] = v;
  }
  return out;
}

function cleanMon(m) {
  const out = {};
  for (const [k, v] of Object.entries(m)) {
    if (k === 'img' || k === 'terror') continue;
    if (typeof v === 'string' && v.startsWith('data:')) continue;
    out[k] = v;
  }
  return out;
}

function cleanSkill(s) {
  const out = {};
  for (const [k, v] of Object.entries(s)) {
    if (k === 'icon' || k === 'desc') continue;
    out[k] = v;
  }
  return out;
}

// Evaluate dynamic mobW getters on zones (e.g. pride_f23..29) into plain objects
const cleanZones = _0x1c3f3c.map(z => {
  const copy = Object.assign({}, z);
  if (copy.mobW && typeof copy.mobW === 'object') {
    copy.mobW = Object.assign({}, copy.mobW);
  }
  delete copy.bg;
  delete copy.players;
  return copy;
});

const cleanMons = Object.fromEntries(Object.entries(_0x4ac22b).map(([k, v]) => [k, cleanMon(v)]));
const cleanItems = Object.fromEntries(Object.entries(_0x151d8e).map(([k, v]) => [k, cleanItem(v)]));
const cleanSkills = _0x46478d.map(cleanSkill);

// Combine explicit _0x44ea26 with implicit _0x46e609 (which rolls at 0.01% rareRate or normal table)
const dropTable = {};
for (const monName of Object.keys(_0x4ac22b)) {
  const explicit = _0x44ea26[monName] ? _0x44ea26[monName].map(([n, r]) => [n, r]) : [];
  const extra = _0x46e609(monName);
  const mon = _0x4ac22b[monName];
  dropTable[monName] = {
    explicit,
    extra: extra && extra.length ? extra : (!explicit.length && mon.drops ? mon.drops : [])
  };
}

const cleanClasses = {};
for (const [k, v] of Object.entries(_0x818067)) {
  cleanClasses[k] = {
    n: v.n,
    hp: v.hp,
    mp: v.mp,
    mr: v.mr,
    acLv: v.acLv,
    aspd: v.aspd || 1,
    mh: v.mh || 0,
    crit: v.crit || 0,
    kit: v.kit,
    baseAttr: _0x41bad6[k]
  };
}

const cleanMasteries = _0x10d6d6.map(m => ({
  key: m.key,
  cls: m.cls,
  n: m.n,
  lv: m.lv,
  range: m.range,
  choice: m.choice || 0,
  share: m.share || 1,
  need: m.need || null,
  needSkill: m.needSkill || null,
  eff: m.eff || null
}));

globalThis.__EXTRACTED__ = {
  classes: cleanClasses,
  stats: _0x4fe215,
  zones: cleanZones,
  mons: cleanMons,
  monAtkMap: _0x31f257,
  items: cleanItems,
  skills: cleanSkills,
  dropTable,
  breatheDrops: _0x2483cc,
  dolls: _0x5715ae,
  dollCfg: _0x3669d6,
  polys: _0x3b3c42,
  polyTiers: _0x143c93.map(([min, label, color, list]) => ({ min, label, names: list.map(x => x[0]) })),
  masteries: cleanMasteries,
  masteryChoiceScale: _0x3a0149,
  enhanceTable: _0x56a2e2,
  slotMap: _0x312a95,
  slots: _0x308b6f,
  speedBuffs: _0x526bdf,
  equipMods: {
    bl: _0x2d303a,
    an: _0x4de923,
    at: _0x31b218,
    atCounter: _0x1a04f3,
    atRes: _0x2164c0
  }
};
`;

const ctx = vm.createContext({});
try {
  vm.runInContext(script, ctx, { filename: 'extract_vm.js' });
} catch (err) {
  // Dump lines around error if any
  console.error('VM Error:', err);
  const stackLines = String(err.stack || '').split('\n').slice(0, 6).join('\n');
  console.error(stackLines);
  process.exit(1);
}

const out = ctx.__EXTRACTED__;
fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
fs.writeFileSync(OUT_FILE, JSON.stringify(out, null, 2), 'utf8');
const stat = fs.statSync(OUT_FILE);
console.log(`Extracted ${OUT_FILE} (${(stat.size / 1024).toFixed(1)} KB)`);
console.log(`  classes: ${Object.keys(out.classes).length}`);
console.log(`  zones:   ${out.zones.length}`);
console.log(`  mons:    ${Object.keys(out.mons).length}`);
console.log(`  items:   ${Object.keys(out.items).length}`);
console.log(`  skills:  ${out.skills.length}`);
console.log(`  dolls:   ${out.dolls.length}`);
console.log(`  polys:   ${Object.keys(out.polys).length}`);
console.log(`  drops:   ${Object.keys(out.dropTable).length}`);
