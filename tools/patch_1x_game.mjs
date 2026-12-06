import fs from 'fs';

const READABLE_PATH = 'd:/1/Afei/QOO/tools/output/game-debug2.readable.js';
const ORIG_BACKUP = 'd:/1/Afei/QOO/tools/game-debug2.orig.js';
const OUT_PATH = 'd:/1/Afei/QOO/game-debug2.js';

if (!fs.existsSync(ORIG_BACKUP) && fs.existsSync(OUT_PATH)) {
  fs.copyFileSync(OUT_PATH, ORIG_BACKUP);
  console.log('[patch-1x] Backed up original game-debug2.js -> tools/game-debug2.orig.js');
}

let code = fs.readFileSync(READABLE_PATH, 'utf8');

function replaceExact(label, target, replacement) {
  if (!code.includes(target)) {
    throw new Error(`[patch-1x] Target not found for "${label}"`);
  }
  code = code.replace(target, replacement);
  console.log(`[patch-1x] Applied: ${label}`);
}

// 1. Halved Catchup EXP for real human player only (+50% per level below serverLevel, cap 6x / +500%).
//    Simulated bots (including inspection mode & sim/engine.mjs) never receive catchup EXP.
replaceExact(
  'halved catchup EXP (human only, max 6x)',
  `        const _0x2a41fb = (_0x5994c9.serverLevel || 56) - _0x2d46ec;
        if (_0x2a41fb <= 0) return 1;
        return 1001;`,
  `        if (typeof window !== 'undefined' && window.__simInspectingBot) return 1;
        const _srvRaw = (typeof window !== 'undefined' && window.__simServerLevel != null && isFinite(Number(window.__simServerLevel)))
          ? Number(window.__simServerLevel)
          : (_0x5994c9.serverLevel || 56);
        const _0x2a41fb = Math.floor(_srvRaw) - Math.floor(_0x2d46ec || 1);
        if (_0x2a41fb <= 0) return 1;
        return Math.min(6, 1 + _0x2a41fb * 0.5);`
);

// 2. Initial mockSave_v4 multipliers -> 1x
replaceExact(
  'initial mockSave_v4 multipliers -> 1x',
  `    _0x5994c9.dropMul = 10;
    _0x5994c9.wbDrop = 10;
    _0x5994c9.goldMul = 1000;`,
  `    _0x5994c9.dropMul = 1;
    _0x5994c9.wbDrop = 1;
    _0x5994c9.goldMul = 1;`
);

// 3. Enhance probabilities (bracers + regular equipment) -> remove * 1000
replaceExact(
  'bracer enhance prob 1x',
  `        const _0x4b3f0b = Math.min(1, _0x1a76e1 * 1000);`,
  `        const _0x4b3f0b = Math.min(1, _0x1a76e1);`
);

replaceExact(
  'equipment enhance prob 1x',
  `      const _0x4b3f0b = Math.min(1, Math.max(0, _0x45f1a8 * 1000));`,
  `      const _0x4b3f0b = Math.min(1, Math.max(0, _0x45f1a8));`
);

// 4. World boss dropMul -> 1x
replaceExact(
  'wbDrop 1000 -> 1',
  `      _0x25ccc9 = () => 1e3,`,
  `      _0x25ccc9 = () => 1,`
);

// 5. GoldMul fallback & dropMul -> 1x
replaceExact(
  'goldMul & dropMul -> 1x',
  `      _0x2a978b = () => _0x5994c9.goldMul != null ? +_0x5994c9.goldMul : 5,
      _0x3ac7e1 = () => 1e3;`,
  `      _0x2a978b = () => _0x5994c9.goldMul != null ? +_0x5994c9.goldMul : 1,
      _0x3ac7e1 = () => 1;`
);

// 6. Pet exp -> 1x
replaceExact(
  'pet exp += 10000000 -> += 1',
  `      _0x14f9d2.exp += 10000000;`,
  `      _0x14f9d2.exp += 1;`
);

// 7. Reset saved dropMul/wbDrop/goldMul & remove hardcoded serverLevel = 100 on auth()
replaceExact(
  'auth() 1x save sanitize & dynamic serverLevel',
  `            _0x3a1205 = _0x642ab, _0x29e19e = null;
            _0x5994c9.serverLevel = 100;`,
  `            _0x3a1205 = _0x642ab, _0x29e19e = null;
            _0x5994c9.dropMul = 1;
            _0x5994c9.wbDrop = 1;
            _0x5994c9.goldMul = 1;`
);

// 8. Expose native item view/icon & live character editor helpers on window for sim-bridge
replaceExact(
  'expose __mockItemIcon, __mockItemView, __mockEditChar',
  `    window.__mockProfileOf = _0x25326a;`,
  `    window.__mockProfileOf = _0x25326a;
    window.__mockItemView = _0x386b20;
    window.__mockItemIcon = _0x56593b;
    window.__mockEditChar = _patch => {
      if (!_0x29e19e || !_patch || typeof _patch !== 'object') return null;
      if (_patch.level != null && isFinite(Number(_patch.level))) {
        const _lv = Math.max(1, Math.min(999, Math.floor(Number(_patch.level))));
        _0x29e19e.level = _lv;
        _0x29e19e.exp = 0;
        if (_0x29e19e.bonus == null) _0x29e19e.bonus = 0;
      }
      if (_patch.gold != null && isFinite(Number(_patch.gold))) {
        _0x29e19e.gold = Math.max(0, Math.floor(Number(_patch.gold)));
      }
      if (_patch.bonus != null && isFinite(Number(_patch.bonus))) {
        _0x29e19e.bonus = Math.max(0, Math.floor(Number(_patch.bonus)));
      }
      if (_patch.attr && typeof _patch.attr === 'object') {
        _0x29e19e.attr = _0x29e19e.attr || {};
        for (const _k of ['str', 'dex', 'con', 'int', 'wis', 'cha']) {
          if (_patch.attr[_k] != null && isFinite(Number(_patch.attr[_k]))) {
            _0x29e19e.attr[_k] = Math.max(1, Math.min(999, Math.floor(Number(_patch.attr[_k]))));
          }
        }
      }
      _0x3a5c90(_0x29e19e);
      _0x29e19e.hp = _0x29e19e.maxHp;
      _0x29e19e.mp = _0x29e19e.maxMp;
      _0x2060cc();
      _0x27779d();
      return {
        name: _0x29e19e.name,
        level: _0x29e19e.level,
        gold: _0x29e19e.gold,
        bonus: _0x29e19e.bonus || 0,
        maxHp: _0x29e19e.maxHp,
        maxMp: _0x29e19e.maxMp,
        attr: Object.assign({}, _0x29e19e.attr)
      };
    };`
);

// 9. Restore Mastery accumulation checks (require genuine materials/kills before breakthrough, not gold-only bypass)
replaceExact(
  'restore mastery accumulation requirement check',
  `    function _0x292a9a(_0x11833f, _0x5685e3) {
      return true;
    }`,
  `    function _0x292a9a(_0x11833f, _0x5685e3) {
      const _st = _0x43dc67(_0x11833f, _0x5685e3);
      if (_st.lv >= _0x5685e3.lv) return false;
      if (_0x5685e3.acc) {
        const _req = _0x5685e3.acc[_st.lv];
        return !!_req && _req.every(([_mn, _q]) => (_st.got[_mn] || 0) >= _q);
      }
      if (_0x5685e3.kill) {
        const _kr = _0x5685e3.kill[_st.lv];
        return !!_kr && (_st.exp || 0) >= _kr[0];
      }
      return true;
    }`
);

replaceExact(
  'remove mastery accumulation bypass UI override',
  `            if (!_0x406708 && !_0x543036) {
              _0x48370c = '累積已免除，可進行突破';
              _0x36fd76 = 100;
            }`,
  ``
);

fs.writeFileSync(OUT_PATH, code, 'utf8');
console.log(`[patch-1x] Wrote 1x vanilla ${OUT_PATH} (${(Buffer.byteLength(code, 'utf8') / 1024).toFixed(1)} KB)`);
