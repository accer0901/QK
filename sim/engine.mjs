import {
  mulberry32,
  hashSeed,
  cleanItemName,
  getItemDef,
  getEquipSlot,
  calcEnhanceProb,
  recalcCharStats,
  calcPower,
  createBotChar,
  getGearTier,
  scoreItemForChar,
  getVillageForZone,
  chooseHuntingZone,
  chooseHuntingTask,
  addItemToInv,
  removeItemFromInv,
  simulateHourHunt,
  expectedMonsterDPS,
  getPanaceaCap,
  getItemDropMul,
  TRIAL_QUESTS,
  MASTERY_DEFS
} from './core-rules.mjs';
import {
  rollDailyEvent,
  refreshDailyEventWithLiveSignals,
  getDailyEventItemMult
} from './daily-event.mjs';

const CLASSES = ['knight', 'elf', 'mage', 'dark'];
const MAJOR_PLEDGE_NAMES = [
  '亞丁榮耀', '奇岩商會', '白金騎士團', '妖森守護', '沉默暗影',
  '象牙塔聖殿', '傲慢征服者', '屠龍先鋒', '海音海賊團', '銀騎兄弟會'
];
const PLEDGE_CREATE_COST = 200000;
const PLEDGE_LEVEL_REQ = { 1: 1000, 2: 3000, 3: 6000, 4: 10000 };
const PLEDGE_EXP_UNIT_GOLD = 10000;
const PLEDGE_AURA_DEFS = [
  { key: 'dragon', name: '大威天龍', minLv: 1, cost: 50000, duration: 12 },
  { key: 'brave', name: '勇敢靈氣', minLv: 2, cost: 40000, duration: 12 },
  { key: 'precise', name: '精準目標', minLv: 2, cost: 30000, duration: 12 },
  { key: 'support', name: '援護盟友', minLv: 2, cost: 30000, duration: 12 },
  { key: 'blaze', name: '灼熱靈氣', minLv: 2, cost: 30000, duration: 12 }
];
const EVENT_CATEGORY_LIMIT = 100;
const EVENT_TAG_CATEGORY = {
  市場風向: 'eco', 新血加入: 'eco', 世界王討伐: 'eco', 世界王逃脫: 'eco',
  十大血盟: 'pledge', 血盟升級: 'pledge', 血盟光環: 'pledge',
  升級: 'growth', 試煉完成: 'growth', 滿級轉生: 'growth', 週期重生: 'growth',
  商人贊助: 'growth', 萬能藥: 'growth', 精通突破: 'growth',
  強化成功: 'enhance', 祝武防強化: 'enhance', 古代臂甲強化: 'enhance', 衝裝爆裂: 'enhance',
  祝武防洗字首: 'enhance', 飾品洗字首: 'enhance', 洗字首詛咒: 'enhance', 解除詛咒: 'enhance',
  詛咒神裝保留: 'enhance', 詛咒爆裂: 'enhance', 養裝進階: 'enhance', 商賭衝裝: 'enhance',
  賭徒備品三字首: 'enhance', 詛咒神裝誕生: 'enhance',
  製作裝備: 'craft', 克里斯特兌換: 'craft', 阿肥提煉: 'craft', 寶石鑲嵌: 'craft',
  潘朵拉十連: 'gacha', 海賊寶箱: 'gacha', 魔法娃娃: 'gacha', 娃娃合成: 'gacha'
};
function getEventCategoryKey(text) {
  const m = /^【(.+?)】/.exec(String(text || ''));
  return (m && EVENT_TAG_CATEGORY[m[1]]) || 'eco';
}
const PERSONALITY_COUNTS = {
  balanced: 26,
  conservative: 28,
  grinder: 21,
  gambler: 14,
  merchant: 15
};
const PERSONALITY_POOL = Object.entries(PERSONALITY_COUNTS).flatMap(([p, n]) => Array(n).fill(p));

export const PERSONALITY_SPECS = {
  balanced: { zh: '穩健冒險者', huntRatio: 0.86, townRatio: 0.14, safeExtra: 1, priceMin: 0.85, priceMax: 1.15 },
  conservative: { zh: '保守農夫', huntRatio: 0.82, townRatio: 0.18, safeExtra: 0, priceMin: 0.90, priceMax: 1.10 },
  gambler: { zh: '衝裝賭徒', huntRatio: 0.86, townRatio: 0.14, safeExtra: 3, priceMin: 1.00, priceMax: 1.28 },
  merchant: { zh: '奇岩商人', huntRatio: 0.65, townRatio: 0.35, safeExtra: 1, priceMin: 1.05, priceMax: 1.28 },
  grinder: { zh: '練功肝帝', huntRatio: 0.95, townRatio: 0.05, safeExtra: 1, priceMin: 0.75, priceMax: 0.95 }
};

const BOT_NAMES = [
  '風雲再起', '亞丁劍神', '月下獨酌', '黑夜行者', '奇岩小商',
  '妖森守衛', '冰炎法聖', '血盟先鋒', '龍谷獵人', '傲慢之巔',
  '白金騎士', '微風細雨', '天幣收購站', '暗影雙刀', '烈焰戰魂',
  '精靈箭神', '銀騎隊長', '古魯丁老王', '海音漁夫', '歐瑞雪狼',
  '威頓鐵匠', '象牙塔學者', '沉默刺客', '狂戰阿虎', '紫楓戀曲',
  '星辰之淚', '孤傲蒼狼', '魔導士阿哲', '聖潔白袍', '紅水批發商',
  '祝武專賣', '衝裝歐皇', '安定不爆', '九劍封魔', '破曉晨曦',
  '幽冥雙爪', '極光射手', '寒冰箭雨', '火焰風暴', '大地守護',
  '雷霆一擊', '疾風迅影', '蒼穹飛龍', '夜雨聲煩', '醉夢紅塵',
  '千山暮雪', '碧海青天', '雲端漫步', '霸氣阿凱', '小資農夫',
  '大富翁阿貴', '歐吉克星', '不死鳥之羽', '潔尼斯獵手', '死騎追隨者',
  '肯特城主', '風木遊俠', '沙漠旅人', '水晶礦工', '米索莉匠人',
  '黑魔石研究', '祝福加持', '潘朵拉幸運', '魔法書商', '捲軸屯貨王',
  '暴風神射', '三重矢連發', '雙重破壞', '火球連轟', '治癒小天使',
  '騎士精神', '黑妖無雙', '孤星淚痕', '無名劍客', '赤血狂刀',
  '翡翠之弓', '青龍偃月', '白虎咆哮', '朱雀焚天', '玄武重甲',
  '晨星微光', '暮色蒼茫', '長夜將盡', '黎明破軍', '鐵血丹心',
  '逍遙散人', '隨風飄逝', '靜水深流', '一騎當千', '百步穿楊',
  '奧術新星', '影舞者', '奇岩拍賣王', '火龍窟常客', '拉洞清道夫',
  '傲塔先遣隊', '海音小富婆', '銀騎士新人', '說島老玩家', '亞丁傳奇',
  '伐伐伐木工01', '伐伐伐木工02', '伐伐伐木工03', '伐伐伐木工04'
];

const STAT_ZH = { str: '力量', dex: '敏捷', con: '體質', int: '智力', wis: '精神', cha: '魅力' };
const PANACEA_PREF = {
  knight: ['str', 'con', 'dex', 'wis'],
  elf: ['dex', 'wis', 'con', 'int'],
  mage: ['int', 'wis', 'con', 'cha'],
  dark: ['str', 'dex', 'con', 'wis']
};

const CLASS_STARTER_ALLOC = {
  knight: { str: 3, con: 3 },
  elf: { dex: 4, wis: 2 },
  mage: { int: 4, wis: 2 },
  dark: { str: 3, dex: 3 }
};

const NPC_SHOP_EXACT_NAMES = new Set([
  '箭', '銀箭', '米索莉箭', '肉', '瞬間移動卷軸',
  '白色布料', '紅色布料', '藍色布料',
  '解除詛咒的卷軸', '一級黑魔石', '二級黑魔石'
]);

function hasEquipUpgrades(it) {
  return !!(it && ((it.en || 0) > 0 || it.bl || it.an || it.at || (Array.isArray(it.dia) && it.dia.length > 0)));
}

function getGearMaxEnhance(gd, itemName, personality, safeOverride = null) {
  const def = getItemDef(gd, itemName);
  const safe = safeOverride != null ? safeOverride : (def?.type === '飾品' ? 0 : (+def?.safe || 0));
  const tier = getGearTier(gd, itemName);
  if (tier === 'low') return safe;
  const persSpec = PERSONALITY_SPECS[personality] || PERSONALITY_SPECS.balanced;
  const extra = persSpec.safeExtra ?? 1;
  return safe + (tier === 'mid' ? Math.min(2, extra) : extra);
}

function isNpcShopBaseItem(gd, itemName) {
  const c = cleanItemName(itemName);
  if (/^古代.+臂甲$/.test(c) || /^(臂甲強化卷軸|德雷克的戒指|火靈戒指|海賊寶箱|海賊藏寶圖碎片)$/.test(c)) return false;
  if (NPC_SHOP_EXACT_NAMES.has(c)) return true;
  const def = getItemDef(gd, c);
  if (!def || def.rare) return false;
  return !!(def.buy > 0 && (def.sell == null || def.sell < def.buy));
}

function isPanaceaItem(itemName) {
  const c = cleanItemName(itemName);
  return /^萬能藥\((STR|DEX|CON|INT|WIS|CHA)\)$/.test(c) || c === '純白的萬能藥';
}

export const CRAFT_OR_TRIAL_ITEMS = new Set([
  // Crafting & trial materials (including bone/skull/ghoul/ent/pan/mermaid/serpent/spider/orc trial drops + intermediate refine mats)
  '皮革', '高級皮革', '金屬塊', '純粹的米索莉塊', '粗糙的米索莉塊', '黑色米索莉', '米索莉金屬板', '米索莉線',
  '奧里哈魯根', '奧里哈魯根金屬板', '線', '銀', '皮帶', '精靈羽翼', '精靈粉末', '魔法笛子', '藍色長笛',
  '白色布料', '紅色布料', '藍色布料',
  '骨頭碎片', '不死族的骨頭', '不死族的鑰匙', '骷髏頭', '食屍鬼的指甲', '食屍鬼的牙齒',
  '安特的樹枝', '安特的樹皮', '潘的鬃毛', '潘的角', '芮克妮的網', '芮克妮的蛻皮', '蘑菇汁',
  '覆上米索莉的角', '覆上奧里哈魯根的角', '長劍的劍身', '短劍的劍身', '奧里哈魯根的劍身',
  '人魚之鱗', '蛇女之鱗', '光明的鱗片', '火龍鱗', '水龍鱗', '風龍鱗', '地龍鱗',
  '火之氣息', '水之氣息', '風之氣息', '地之氣息', '惡魔之氣息', '黑色血痕', '銀礦石',
  '元素石', '精靈玉', '魔法寶石',
  '綠寶石', '紅寶石', '藍寶石', '鑽石',
  '品質綠寶石', '品質紅寶石', '品質藍寶石', '品質鑽石',
  '高品質綠寶石', '高品質紅寶石', '高品質藍寶石', '高品質鑽石',
  '一級黑魔石', '二級黑魔石', '三級黑魔石', '四級黑魔石', '五級黑魔石',
  '奇美拉之皮(龍)', '奇美拉之皮(山羊)', '奇美拉之皮(獅子)', '奇美拉之皮(蛇)',
  '詛咒的皮革(水)', '詛咒的皮革(火)', '詛咒的皮革(地)', '詛咒的皮革(風)',
  '都達瑪拉妖魔魔法書', '甘地妖魔魔法書', '那魯加妖魔魔法書', '阿吐巴妖魔魔法書',
  '妖魔長老首級', '雪怪首級', '食人巨魔的血', '變形怪的血', '阿西塔基奧的灰燼',
  '古老的交易文件', '黑騎士的誓約', '龍龜甲', '墮落鑰匙', '古代鑰匙', '夏洛伯之爪',
  '死亡誓約', '夜之視野', '受詛咒的精靈書',
  '被遺忘的皮盔甲', '被遺忘的金屬盔甲', '被遺忘的長袍', '被遺忘的鱗甲',
  '受封印 被遺忘的劍', '受封印 被遺忘的巨劍', '受封印 被遺忘的弩槍',
  '古代的卷軸', 'BOSS結晶', '月光碎片', '格利芬羽毛',
  '海賊藏寶圖碎片', '海賊寶箱'
]);

const PIRATE_CHEST_TABLE = [
  ['藍海賊頭巾', 1, 12], ['藍海賊皮盔甲', 1, 12], ['藍海賊手套', 1, 12], ['藍海賊長靴', 1, 12], ['藍海賊斗篷', 1, 12],
  ['曼波帽子', 1, 5], ['曼波外套', 1, 5],
  ['鑽石', 3, 3.5], ['綠寶石', 3, 3.5], ['紅寶石', 3, 3.5], ['藍寶石', 3, 3.5],
  ['品質鑽石', 1, 1.75], ['品質綠寶石', 1, 1.75], ['品質紅寶石', 1, 1.75], ['品質藍寶石', 1, 1.75],
  ['高品質鑽石', 1, 0.75], ['高品質綠寶石', 1, 0.75], ['高品質紅寶石', 1, 0.75], ['高品質藍寶石', 1, 0.75],
  ['臂甲強化卷軸', 1, 3],
  ['水龍鱗', 1, 0.5], ['地龍鱗', 1, 0.5], ['火龍鱗', 1, 0.5], ['風龍鱗', 1, 0.5],
  ['BOSS結晶', 1, 1], ['德雷克的戒指', 1, 0.0001]
];

function isSellableMaterial(itemName) {
  return CRAFT_OR_TRIAL_ITEMS.has(cleanItemName(itemName));
}

function isMaterialMarketDemand(itemName) {
  return CRAFT_OR_TRIAL_ITEMS.has(cleanItemName(itemName));
}

function isUsefulConsumable(itemName) {
  return /^(紅色藥水|橙色藥水|白色藥水|藍色藥水|自我加速藥水|勇敢藥水|精靈餅乾|慎重藥水|銀箭|米索莉箭)$/.test(itemName);
}

function isEnhanceScroll(itemName) {
  const c = cleanItemName(itemName);
  return /^(對武器施法的卷軸|對盔甲施法的卷軸|對飾品施法的卷軸|臂甲強化卷軸|祝福的 對武器施法的卷軸|祝福的 對盔甲施法的卷軸)$/.test(c);
}

function isBlessPrefixScroll(itemName) {
  const c = cleanItemName(itemName);
  return /^賦予(武器|盔甲|飾品)祝福卷軸$/.test(c);
}

function isAnyScroll(itemName) {
  const c = cleanItemName(itemName);
  return isEnhanceScroll(c) || isBlessPrefixScroll(c) || /卷軸/.test(c);
}

function rollEquipPrefix(eq, rng) {
  if (!eq || eq.bl === '詛咒的') return null;
  const roll = Math.floor(rng() * 3);
  let key, val;
  if (roll === 0) {
    key = 'bl';
    val = rng() < 0.5 ? '祝福的' : '詛咒的';
  } else if (roll === 1) {
    key = 'an';
    val = ANCIENT_PREFIXES[Math.floor(rng() * ANCIENT_PREFIXES.length)];
  } else {
    key = 'at';
    let tot = ELEMENT_PREFIX_WEIGHTS.reduce((s, x) => s + x[1], 0);
    let r = rng() * tot;
    val = ELEMENT_PREFIX_WEIGHTS[0][0];
    for (const [k, w] of ELEMENT_PREFIX_WEIGHTS) {
      r -= w;
      if (r <= 0) { val = k; break; }
    }
  }
  if (eq[key] === val) delete eq[key];
  else eq[key] = val;
  return { key, val };
}

function getPrefixCount(eq) {
  if (!eq) return 0;
  return (eq.bl ? 1 : 0) + (eq.an ? 1 : 0) + (eq.at ? 1 : 0);
}

function isCursedMiracleGear(gd, it) {
  if (!it || it.bl !== '詛咒的') return false;
  const def = getItemDef(gd, it.n);
  if (!def || def.noEnh) return false;
  const isAncientArm = /^古代.+臂甲$/.test(cleanItemName(it.n));
  const safe = (isAncientArm || def.type === '飾品') ? 0 : (+def.safe || 0);
  return (it.en || 0) >= safe + 5;
}

function getDesiredPrefixCap(ch) {
  return ((ch?.personality || 'balanced') === 'gambler' && (ch?.level || 1) >= 53) ? 3 : 1;
}

function needsPrefixBlessing(gd, ch, blessScrollName) {
  const clean = cleanItemName(blessScrollName);
  const cap = getDesiredPrefixCap(ch);
  const slots = clean === '賦予武器祝福卷軸'
    ? ['wpn']
    : clean === '賦予盔甲祝福卷軸'
      ? ['armor', 'helm', 'cloak', 'shield', 'glove', 'boots', 'shirt']
      : clean === '賦予飾品祝福卷軸'
        ? ['neck', 'belt', 'ring1', 'ring2']
        : [];
  for (const s of slots) {
    const eq = ch.eq?.[s];
    if (!eq || eq.bl === '詛咒的') continue;
    const def = getItemDef(gd, eq.n);
    if (!def || def.noEnh) continue;
    const safe = def.type === '飾品' ? 0 : (+def.safe || 0);
    if ((eq.en || 0) <= safe + 2 && getPrefixCount(eq) < cap) return true;
  }
  return false;
}

function needsEnhanceScroll(gd, ch, scrollName) {
  const clean = cleanItemName(scrollName);
  const pers = ch.personality || 'balanced';
  const slots = (clean === '對武器施法的卷軸' || clean === '祝福的 對武器施法的卷軸')
    ? ['wpn']
    : (clean === '對盔甲施法的卷軸' || clean === '祝福的 對盔甲施法的卷軸')
      ? ['armor', 'helm', 'cloak', 'shield', 'glove', 'boots', 'shirt']
      : clean === '臂甲強化卷軸'
        ? ['shield']
        : clean === '對飾品施法的卷軸'
          ? ['neck', 'belt', 'ring1', 'ring2']
          : [];
  const isBlessed = /^祝福的 /.test(clean);
  for (const s of slots) {
    const eq = ch.eq?.[s];
    if (!eq) continue;
    const def = getItemDef(gd, eq.n);
    if (!def || def.noEnh) continue;
    const eqClean = cleanItemName(eq.n);
    const isAncientArm = /^古代.+臂甲$/.test(eqClean);
    if (clean === '臂甲強化卷軸' && !isAncientArm) continue;
    if (clean === '對盔甲施法的卷軸' && isAncientArm) continue;
    if (eq.bl === '詛咒的') {
      const safe = (isAncientArm || def.type === '飾品') ? 0 : (+def.safe || 0);
      if (!isBlessed && (eq.en || 0) <= safe + 3) return true;
      continue;
    }
    const tier = getGearTier(gd, eq.n);
    if (isBlessed && tier === 'low') continue;
    const safe = (isAncientArm || def.type === '飾品') ? 0 : (+def.safe || 0);
    const maxTarget = isAncientArm
      ? (pers === 'gambler' ? 9 : pers === 'conservative' ? 3 : 7)
      : ((pers === 'gambler' && def.type === '防具')
        ? (tier === 'low' ? safe : safe + 1)
        : getGearMaxEnhance(gd, eq.n, pers, safe));
    if ((eq.en || 0) < maxTarget) return true;
  }
  if (clean === '臂甲強化卷軸' && (ch.inv || []).some(x => /^古代.+臂甲$/.test(cleanItemName(x?.n || '')))) return true;
  if (clean === '對武器施法的卷軸' && (ch.level || 1) >= 40) {
    const curWpnBase = ch.eq?.wpn ? scoreItemForChar(gd, ch, { n: ch.eq.wpn.n, en: 0 }) : 0;
    if ((ch.inv || []).some(x => {
      if (!x || x.lock || x.bl === '詛咒的') return false;
      const d = getItemDef(gd, x.n);
      return d?.type === '武器' && !d?.noEnh && getGearTier(gd, x.n) !== 'low'
        && scoreItemForChar(gd, ch, { n: cleanItemName(x.n), en: 0 }) >= curWpnBase + 6;
    })) return true;
  }
  if ((clean === '對武器施法的卷軸' || clean === '對盔甲施法的卷軸') && (ch.level || 1) >= 45
    && (pers === 'merchant' || pers === 'gambler' || pers === 'balanced')) {
    const needType = clean === '對武器施法的卷軸' ? '武器' : '防具';
    if ((ch.inv || []).some(x => {
      if (!x || x.lock) return false;
      const d = getItemDef(gd, x.n);
      if (!d || d.noEnh || d.type !== needType) return false;
      if (x.bl === '詛咒的') return !isCursedMiracleGear(gd, x);
      return getGearTier(gd, x.n) !== 'low' && (d.sell || 0) >= 1200;
    })) return true;
  }
  return false;
}

function getScrollMasteryNeed(ch, cleanScrollName) {
  if ((ch.level || 1) < 15) return 0;
  const mstMap = ch.mastery || {};
  const skills = new Set(ch.skills || []);
  let needTotal = 0;
  for (const m of MASTERY_DEFS) {
    if (m.cls !== ch.cls && m.cls !== 'all') continue;
    if (m.minLv && (ch.level || 1) < m.minLv) continue;
    if (m.need) {
      const reqDef = MASTERY_DEFS.find(x => x.key === m.need);
      if (reqDef && (mstMap[m.need]?.lv || 0) < reqDef.cap) continue;
    }
    if (m.needSkill && !skills.has(m.needSkill)) continue;
    const st = mstMap[m.key];
    const mLv = st?.lv || 0;
    if (mLv >= m.cap) continue;
    if (m.acc?.[mLv]) {
      for (const [mn, q] of m.acc[mLv]) {
        if (mn === cleanScrollName) {
          needTotal += Math.max(0, q - (st?.got?.[mn] || 0));
        }
      }
    }
  }
  return needTotal;
}

function needsKristaScrollReserve(gd, ch, cleanScrollName) {
  if (cleanScrollName !== '對武器施法的卷軸' && cleanScrollName !== '對盔甲施法的卷軸') return false;
  if ((ch.level || 1) < 45 || (ch.personality || 'balanced') === 'merchant' || (ch.gold || 0) < 2500000) return false;
  const targetBless = cleanScrollName === '對武器施法的卷軸' ? '賦予武器祝福卷軸' : '賦予盔甲祝福卷軸';
  if (!needsPrefixBlessing(gd, ch, targetBless)) return false;
  const usableBless = (ch.inv || []).reduce((s, x) => cleanItemName(x?.n) === targetBless ? s + Math.max(0, (x.cnt || 1) - (x.sellCnt || 0)) : s, 0);
  return usableBless < 5;
}

function getScrollMaxKeep(gd, ch, scrollName) {
  const clean = cleanItemName(scrollName);
  const pers = ch.personality || 'balanced';
  if (isBlessPrefixScroll(clean)) {
    return needsPrefixBlessing(gd, ch, clean) ? (pers === 'merchant' ? 6 : 20) : 0;
  }
  const mastNeed = getScrollMasteryNeed(ch, clean);
  const enhNeeded = needsEnhanceScroll(gd, ch, clean);
  const baseKeep = enhNeeded
    ? (pers === 'merchant' ? 6 : 20)
    : ((clean === '對武器施法的卷軸' || clean === '對盔甲施法的卷軸') ? 2 : 0);
  if (needsKristaScrollReserve(gd, ch, clean)) {
    return Math.max(baseKeep, 100) + mastNeed;
  }
  return Math.max(baseKeep, mastNeed);
}

function isNearlyFreeOrJunk(gd, itemObj) {
  const c = cleanItemName(itemObj?.n || itemObj);
  if (/^(肉|箭|銀箭|米索莉箭|瞬間移動卷軸)$/.test(c)) return true;
  if (hasEquipUpgrades(itemObj)) return false;
  const def = getItemDef(gd, c);
  if (!def) return true;
  if (isPanaceaItem(c) || isEnhanceScroll(c) || isBlessPrefixScroll(c) || extractSkillName(c)) return false;
  if (['武器', '防具', '飾品', '技能書'].includes(def.type)) return false;
  if (isSellableMaterial(c) || /卷軸$/.test(c)) return false;
  return (def.sell || 0) <= 200;
}

const EXTRACT_GEM_STATS = [
  ['md', '近距離傷害', [1, 1], [2, 2], [3, 3]],
  ['mh', '近距離命中', [1, 1], [2, 2], [3, 3]],
  ['rd', '遠距離傷害', [1, 1], [2, 2], [3, 3]],
  ['rh', '遠距離命中', [1, 1], [2, 2], [3, 3]],
  ['xdmg', '額外傷害', [1, 1], [2, 2], [3, 3]],
  ['xhit', '額外命中', [1, 1], [2, 2], [3, 3]],
  ['ac', '防禦', [1, 1], [2, 2], [3, 3]],
  ['mr', '魔防', [1, 2], [3, 4], [5, 5]],
  ['hp', '最大HP', [10, 19], [20, 29], [30, 30]],
  ['mp', '最大MP', [10, 19], [20, 29], [30, 30]],
  ['mpr', 'MP恢復', [1, 2], [3, 4], [5, 5]],
  ['sp', '額外魔法點數', [1, 2], [3, 4], [5, 5]],
  ['dr', '傷害減免', [1, 1], [2, 2], [3, 3]]
];

const ANCIENT_PREFIXES = ['遠古', '永恆', '不朽', '太初'];
const ELEMENT_PREFIX_WEIGHTS = [
  ['火之', 5], ['水之', 5], ['風之', 5], ['地之', 5],
  ['爆炎', 2.5], ['海嘯', 2.5], ['暴風', 2.5], ['崩裂', 2.5],
  ['火靈', 0.8333], ['水靈', 0.8333], ['風靈', 0.8333], ['地靈', 0.8333]
];

function extractItemExtras(eq, includeInternal = false) {
  if (!eq) return null;
  const ex = {};
  if (eq.en) ex.en = eq.en;
  if (eq.bl) ex.bl = eq.bl;
  if (eq.an) ex.an = eq.an;
  if (eq.at) ex.at = eq.at;
  if (Array.isArray(eq.dia) && eq.dia.length) ex.dia = eq.dia.map(d => Object.assign({}, d));
  if (includeInternal && eq._flips > 0) ex._flips = eq._flips;
  return Object.keys(ex).length ? ex : null;
}

function extractSkillName(itemName) {
  const m = /^(?:魔法書|精靈水晶|技術書|黑暗精靈水晶)\((.+)\)$/.exec(cleanItemName(itemName));
  return m ? m[1] : null;
}

export const REFINE_RECIPES = [
  // Elf Forest & multi-village intermediate material refining (with sane caps to prevent hoarding/dumping)
  { out: '安特的樹皮', outQty: 1, gold: 0, mats: { '蘑菇汁': 1 }, cap: 100, batchMax: 100 },
  { out: '純粹的米索莉塊', outQty: 20, gold: 0, mats: { '粗糙的米索莉塊': 1 }, cap: 400, batchMax: 20 },
  { out: '線', outQty: 1, gold: 0, mats: { '潘的鬃毛': 1 }, cap: 100, batchMax: 100 },
  { out: '米索莉線', outQty: 1, gold: 0, mats: { '線': 1, '純粹的米索莉塊': 5 }, cap: 200, ashCap: 550, batchMax: 50 },
  { out: '精靈羽翼', outQty: 1, gold: 0, mats: { '米索莉線': 5, '元素石': 2 }, cap: 10, batchMax: 2 },
  { out: '奧里哈魯根', outQty: 1, gold: 0, mats: { '純粹的米索莉塊': 10 }, cap: 200, ashCap: 1100, keepSrcMin: { '純粹的米索莉塊': 40 }, batchMax: 50 },
  { out: '芮克妮的網', outQty: 1, gold: 0, mats: { '安特的樹枝': 2 }, cap: 55, batchMax: 10 },
  { out: '芮克妮的蛻皮', outQty: 1, gold: 0, mats: { '安特的樹皮': 3 }, cap: 15, batchMax: 10 },
  { out: '奧里哈魯根金屬板', outQty: 1, gold: 0, mats: { '奧里哈魯根': 30, '芮克妮的蛻皮': 1 }, cap: 15, keepSrcMin: { '奧里哈魯根': 40 }, batchMax: 5 },
  { out: '米索莉金屬板', outQty: 1, gold: 0, mats: { '純粹的米索莉塊': 50, '芮克妮的蛻皮': 1 }, cap: 6, keepSrcMin: { '純粹的米索莉塊': 40 }, batchMax: 2 },
  { out: '魔法笛子', outQty: 1, gold: 0, mats: { '安特的樹皮': 1, '奧里哈魯根': 10 }, cap: 4, keepSrcMin: { '安特的樹皮': 3, '奧里哈魯根': 30 }, batchMax: 2 },
  { out: '潘的角', outQty: 1, gold: 0, mats: { '魔法笛子': 1 }, cap: 4 },
  { out: '覆上奧里哈魯根的角', outQty: 1, gold: 0, mats: { '潘的角': 4, '奧里哈魯根': 80, '紅寶石': 3 }, cap: 1, minLv: 30 },
  { out: '覆上米索莉的角', outQty: 1, gold: 0, mats: { '潘的角': 2, '純粹的米索莉塊': 80 }, cap: 1, minLv: 16, keepSrcMin: { '純粹的米索莉塊': 40 } },
  { out: '奧里哈魯根的劍身', outQty: 1, gold: 0, mats: { '精靈羽翼': 3, '紅寶石': 3, '奧里哈魯根': 150 }, cap: 1, minLv: 30 },
  { out: '短劍的劍身', outQty: 1, gold: 0, mats: { '精靈羽翼': 1, '純粹的米索莉塊': 50 }, cap: 1, minLv: 18, keepSrcMin: { '純粹的米索莉塊': 40 } },
  { out: '長劍的劍身', outQty: 1, gold: 0, mats: { '精靈羽翼': 3, '純粹的米索莉塊': 150 }, cap: 1, minLv: 25, keepSrcMin: { '純粹的米索莉塊': 40 } },
  { out: '銀', outQty: 1, gold: 500, mats: { '銀礦石': 10 }, cap: 30, skipCls: 'knight' },
  { out: '高級皮革', outQty: 1, gold: 0, mats: { '皮革': 20 }, cap: 35 },
  { out: '皮帶', outQty: 1, gold: 0, mats: { '高級皮革': 5, '金屬塊': 2 }, cap: 1 },
  { out: '詛咒的皮革(水)', outQty: 1, gold: 500, mats: { '奇美拉之皮(龍)': 5 }, cap: 100 },
  { out: '詛咒的皮革(火)', outQty: 1, gold: 500, mats: { '奇美拉之皮(獅子)': 5 }, cap: 100 },
  { out: '詛咒的皮革(地)', outQty: 1, gold: 500, mats: { '奇美拉之皮(蛇)': 5 }, cap: 100 },
  { out: '詛咒的皮革(風)', outQty: 1, gold: 500, mats: { '奇美拉之皮(山羊)': 5 }, cap: 100 },
  // 兩階段寶石提煉（適度門檻 + 保留來源原料，讓玩家能從品質順利進階至高品質並供應市場）
  { out: '品質鑽石', outQty: 1, gold: 10000, mats: { '鑽石': 50 }, cap: 16, batchMax: 5, minLv: 30, prob: 0.50, keepSrcMin: { '鑽石': 30 } },
  { out: '品質紅寶石', outQty: 1, gold: 10000, mats: { '紅寶石': 50 }, cap: 16, batchMax: 5, minLv: 30, prob: 0.50, keepSrcMin: { '紅寶石': 30 } },
  { out: '品質藍寶石', outQty: 1, gold: 10000, mats: { '藍寶石': 50 }, cap: 16, batchMax: 5, minLv: 30, prob: 0.50, keepSrcMin: { '藍寶石': 30 } },
  { out: '品質綠寶石', outQty: 1, gold: 10000, mats: { '綠寶石': 50 }, cap: 16, batchMax: 5, minLv: 30, prob: 0.50, keepSrcMin: { '綠寶石': 30 } },
  { out: '高品質鑽石', outQty: 1, gold: 50000, mats: { '品質鑽石': 10 }, cap: 5, batchMax: 5, minLv: 35, prob: 0.50, keepSrcMin: { '品質鑽石': 2 } },
  { out: '高品質紅寶石', outQty: 1, gold: 50000, mats: { '品質紅寶石': 10 }, cap: 5, batchMax: 5, minLv: 35, prob: 0.50, keepSrcMin: { '品質紅寶石': 2 } },
  { out: '高品質藍寶石', outQty: 1, gold: 50000, mats: { '品質藍寶石': 10 }, cap: 5, batchMax: 5, minLv: 35, prob: 0.50, keepSrcMin: { '品質藍寶石': 2 } },
  { out: '高品質綠寶石', outQty: 1, gold: 50000, mats: { '品質綠寶石': 10 }, cap: 5, batchMax: 5, minLv: 35, prob: 0.50, keepSrcMin: { '品質綠寶石': 2 } }
];

const REFINED_MAT_NAMES = new Set(REFINE_RECIPES.map(r => r.out));

function isRawMaterial(gd, itemName) {
  const clean = cleanItemName(itemName);
  return isSellableMaterial(clean)
    && !REFINED_MAT_NAMES.has(clean)
    && !isNpcShopBaseItem(gd, clean)
    && clean !== '精靈粉末'
    && clean !== '海賊寶箱';
}

const ALL_TRIALS_DONE_SENTINEL = Object.fromEntries(TRIAL_QUESTS.map(t => [t.id, 1]));

function computeMaterialListingPlan(ch, clean, cnt, masteryNeedQty = 0) {
  const neededForOwnTrial = TRIAL_QUESTS.some(t =>
    t.cls === ch.cls && !ch.trialsDone?.[t.id] && (t.req[clean] || 0) > 0
  );
  const isCraftMat = /^(皮革|高級皮革|金屬塊|銀礦石|銀|純粹的米索莉塊|粗糙的米索莉塊|奧里哈魯根|奧里哈魯根金屬板|米索莉金屬板|線|米索莉線|精靈羽翼|元素石|精靈玉|魔法寶石|安特的樹枝|安特的樹皮|潘的鬃毛|潘的角|魔法笛子|芮克妮的網|芮克妮的蛻皮|蘑菇汁|覆上米索莉的角|覆上奧里哈魯根的角|長劍的劍身|短劍的劍身|奧里哈魯根的劍身|奇美拉之皮\(龍\)|奇美拉之皮\(山羊\)|奇美拉之皮\(獅子\)|奇美拉之皮\(蛇\)|詛咒的皮革\(水\)|詛咒的皮革\(火\)|詛咒的皮革\(地\)|詛咒的皮革\(風\)|阿西塔基奧的灰燼|一級黑魔石|二級黑魔石|三級黑魔石|四級黑魔石|綠寶石|紅寶石|藍寶石|鑽石|品質鑽石|品質綠寶石|品質紅寶石|品質藍寶石|高品質鑽石|高品質綠寶石|高品質紅寶石|高品質藍寶石|古代鑰匙|光明的鱗片|人魚之鱗|火龍鱗|水龍鱗|地龍鱗|風龍鱗|火之氣息|水之氣息|地之氣息|風之氣息|惡魔之氣息|黑色血痕|BOSS結晶)$/.test(clean);
  const isElfLine = ch.cls === 'elf' || ch.cls === 'knight';
  const isDarkBowLine = ch.cls === 'dark' || ch.cls === 'elf';
  const canCrossYumi = ch.cls === 'elf' || (ch.level || 1) >= 45;
  const resByItem = {
    '銀礦石': ch.cls === 'knight' ? 10000 : (ch.cls === 'dark' ? 30 : 0),
    '純粹的米索莉塊': isElfLine ? 120 : 15, '奧里哈魯根': (isElfLine || canCrossYumi) ? 160 : 20, '米索莉線': (isElfLine || canCrossYumi) ? 165 : 10,
    '精靈羽翼': isElfLine ? 10 : 0, '元素石': isElfLine ? 12 : 6,
    '安特的樹皮': (isElfLine || canCrossYumi) ? 10 : 0, '安特的樹枝': isElfLine ? 25 : 0, '潘的鬃毛': (isElfLine || canCrossYumi) ? 15 : 0,
    '線': (isElfLine || canCrossYumi) ? 20 : 0, '芮克妮的網': isElfLine ? 50 : 0, '芮克妮的蛻皮': (isElfLine || canCrossYumi) ? 10 : 0, '蘑菇汁': (isElfLine || canCrossYumi) ? 10 : 0,
    '奧里哈魯根金屬板': (isElfLine || ch.cls === 'dark') ? 8 : 0, '米索莉金屬板': isElfLine ? 6 : 0,
    '覆上奧里哈魯根的角': canCrossYumi ? 1 : 0, '覆上米索莉的角': isElfLine ? 1 : 0,
    '奧里哈魯根的劍身': 1, '長劍的劍身': 1, '短劍的劍身': 1,
    '魔法笛子': (isElfLine || canCrossYumi) ? 3 : 0, '潘的角': (isElfLine || canCrossYumi) ? 4 : 0,
    '三級黑魔石': isDarkBowLine ? 100 : 15, '四級黑魔石': isDarkBowLine ? 20 : 5,
    '高級皮革': isDarkBowLine ? 30 : 10, '金屬塊': ch.cls === 'knight' ? 200 : 10,
    '詛咒的皮革(水)': 100, '詛咒的皮革(火)': 100, '詛咒的皮革(地)': 100, '詛咒的皮革(風)': 100,
    '奇美拉之皮(龍)': 15, '奇美拉之皮(獅子)': 15, '奇美拉之皮(蛇)': 15, '奇美拉之皮(山羊)': 15,
    '阿西塔基奧的灰燼': 300, '人魚之鱗': 100, '光明的鱗片': 50, '銀': ch.cls === 'dark' ? 30 : 0,
    '水龍鱗': 15, '火龍鱗': 15, '地龍鱗': 15, '風龍鱗': 15,
    '火之氣息': 5, '水之氣息': 5, '地之氣息': 5, '風之氣息': 5,
    '惡魔之氣息': 10, '黑色血痕': 10, 'BOSS結晶': 5,
    '紅寶石': 30, '藍寶石': 30, '綠寶石': 30, '鑽石': 30,
    '品質紅寶石': 2, '品質藍寶石': 2, '品質綠寶石': 2, '品質鑽石': 2,
    '高品質鑽石': ch.cls === 'mage' ? 0 : 1,
    '高品質藍寶石': ch.cls === 'mage' ? 1 : 0,
    '高品質紅寶石': 1,
    '高品質綠寶石': 1,
    '古代鑰匙': 1
  };
  const baseCraftRes = (ch.personality !== 'merchant' && !ch.basicMatFarmer && isCraftMat) ? (resByItem[clean] ?? 5) : 0;
  const craftReserve = Math.max(neededForOwnTrial ? 1 : 0, masteryNeedQty, baseCraftRes);
  const surplusMat = cnt - craftReserve;
  const isBulkOre = /^(粗糙的米索莉塊|金屬塊|銀礦石)$/.test(clean);
  const isMediumBulkMat = /^(潘的鬃毛|蘑菇汁|安特的樹枝)$/.test(clean);
  const isRareMat = /龍鱗|之氣息|黑色血痕|惡魔之氣息|BOSS結晶|黑色米索莉|純粹的米索莉塊|高品質|古代鑰匙/.test(clean);
  const minBatch = (isRareMat || /^品質/.test(clean)) ? 1 : 2;
  const maxPack = isBulkOre ? 1000 : (isMediumBulkMat ? 100 : 50);
  return { surplusMat, minBatch, maxPack };
}

export function getMaterialRuleInfo(gd, rawName) {
  const clean = cleanItemName(rawName);
  const sample = (cls, level = 55) => {
    const p = computeMaterialListingPlan(
      { cls, level, personality: 'balanced', basicMatFarmer: false, trialsDone: ALL_TRIALS_DONE_SENTINEL },
      clean,
      100000,
      0
    );
    return { res: 100000 - p.surplusMat, minBatch: p.minBatch, maxPack: p.maxPack };
  };
  const res55 = {
    knight: sample('knight', 55).res,
    elf: sample('elf', 55).res,
    mage: sample('mage', 55).res,
    dark: sample('dark', 55).res
  };
  const resLow = {
    knight: sample('knight', 30).res,
    elf: sample('elf', 30).res,
    mage: sample('mage', 30).res,
    dark: sample('dark', 30).res
  };
  const pSample = sample('elf', 55);
  return {
    name: clean,
    isSellableMat: isSellableMaterial(clean),
    isRawMat: isRawMaterial(gd, clean),
    isNpcBase: isNpcShopBaseItem(gd, clean),
    isBannedMarket: clean === '精靈粉末' || clean === '祝福粉末' || clean === '藍鑽',
    isPriorityPass1: /^高?品質(鑽石|紅寶石|藍寶石|綠寶石)$/.test(clean),
    isGemSocketProtected: /^高?品質(鑽石|紅寶石|藍寶石|綠寶石)$/.test(clean),
    minBatch: pSample.minBatch,
    maxPack: pSample.maxPack,
    res55,
    resLow,
    trialQuests: TRIAL_QUESTS.filter(t => (t.req?.[clean] || 0) > 0).map(t => ({ cls: t.cls, lv: t.lv, qty: t.req[clean] })),
    refine: REFINE_RECIPES.find(r => r.out === clean) || null,
    crafts: CRAFT_RECIPES.filter(r => r.out === clean)
  };
}

// 象牙塔「克里斯特」兌換（比照真人版配方）
export const KRISTA_EXCHANGE_RECIPES = [
  { out: '賦予武器祝福卷軸', gold: 1000000, mats: { '對武器施法的卷軸': 100 } },
  { out: '賦予盔甲祝福卷軸', gold: 1000000, mats: { '對盔甲施法的卷軸': 100 } },
  { out: '賦予飾品祝福卷軸', gold: 1000000, mats: { '對飾品施法的卷軸': 5 } },
  { out: '解除詛咒的卷軸', gold: 1000000, mats: { '祝福的 對武器施法的卷軸': 1, '祝福的 對盔甲施法的卷軸': 1 } }
];

export const CRAFT_RECIPES = [
  // Sealed / Ancient equipment (Ivory Tower)
  { out: '古老的劍', kind: '製作', cls: ['knight', 'elf', 'dark'], minLv: 30, gold: 0, mats: { '受封印 被遺忘的劍': 1, '古代的卷軸': 1 } },
  { out: '古老的巨劍', kind: '製作', cls: ['knight'], minLv: 30, gold: 0, mats: { '受封印 被遺忘的巨劍': 1, '古代的卷軸': 1 } },
  { out: '古老的弩槍', kind: '製作', cls: ['elf'], minLv: 30, gold: 0, mats: { '受封印 被遺忘的弩槍': 1, '古代的卷軸': 1 } },
  { out: '古老的皮盔甲', kind: '製作', cls: ['elf', 'dark'], minLv: 30, gold: 0, mats: { '被遺忘的皮盔甲': 1, '古代的卷軸': 1 } },
  { out: '古老的長袍', kind: '製作', cls: ['mage'], minLv: 30, gold: 0, mats: { '被遺忘的長袍': 1, '古代的卷軸': 1 } },
  { out: '古老的金屬盔甲', kind: '製作', cls: ['knight'], minLv: 30, gold: 0, mats: { '被遺忘的金屬盔甲': 1, '古代的卷軸': 1 } },
  { out: '古老的鱗甲', kind: '製作', cls: ['knight', 'elf', 'dark'], minLv: 30, gold: 0, mats: { '被遺忘的鱗甲': 1, '古代的卷軸': 1 } },
  // Endgame weapons & boss gear
  { out: '惡魔王雙手劍', kind: '製作', cls: ['knight'], minLv: 55, gold: 25000000, mats: { '祝福粉末': 200, '銀礦石': 10000, '惡魔之氣息': 10 } },
  { out: '鋼鐵瑪那魔杖', kind: '製作', cls: ['mage'], minLv: 45, gold: 20000000, mats: { '地龍鱗': 2, '黑色血痕': 10, '地之氣息': 5, '水之氣息': 5 } },
  { out: '雷雨之劍', kind: '製作', cls: ['knight', 'elf', 'dark'], minLv: 45, gold: 20000000, mats: { '水龍鱗': 2, '黑色血痕': 10, '水之氣息': 5, '地之氣息': 5 } },
  { out: '沙哈之弓', kind: '製作', cls: ['elf'], minLv: 45, gold: 20000000, mats: { '火龍鱗': 2, '黑色血痕': 10, '火之氣息': 5, '風之氣息': 5 } },
  { out: '惡魔王雙刀', kind: '製作', cls: ['dark'], minLv: 45, gold: 20000000, mats: { '風龍鱗': 2, '黑色血痕': 10, '風之氣息': 5, '火之氣息': 5 } },
  { out: '體力臂甲', kind: '製作', cls: ['knight', 'elf', 'mage', 'dark'], minLv: 45, gold: 20000000, mats: { 'BOSS結晶': 5 } },
  // Oren Village (伊貝爾賓) Dragon Scale Armors & Tsurugi
  { out: '瑟魯基之劍', kind: '製作', cls: ['knight'], minLv: 45, gold: 0, mats: { '阿西塔基奧的灰燼': 300, '奧里哈魯根': 500, '高品質紅寶石': 5, '高品質藍寶石': 5, '高品質綠寶石': 5, '高品質鑽石': 5, '火龍鱗': 3 } },
  { out: '水龍鱗盔甲', kind: '製作', cls: ['knight', 'elf', 'mage', 'dark'], minLv: 45, gold: 0, mats: { '阿西塔基奧的灰燼': 150, '奧里哈魯根': 1000, '高品質紅寶石': 3, '高品質藍寶石': 3, '高品質綠寶石': 3, '高品質鑽石': 3, '米索莉線': 500, '水龍鱗': 15 } },
  { out: '火龍鱗盔甲', kind: '製作', cls: ['knight', 'elf', 'mage', 'dark'], minLv: 45, gold: 0, mats: { '阿西塔基奧的灰燼': 150, '奧里哈魯根': 1000, '高品質紅寶石': 3, '高品質藍寶石': 3, '高品質綠寶石': 3, '高品質鑽石': 3, '米索莉線': 500, '火龍鱗': 15 } },
  { out: '地龍鱗盔甲', kind: '製作', cls: ['knight', 'elf', 'mage', 'dark'], minLv: 45, gold: 0, mats: { '阿西塔基奧的灰燼': 150, '奧里哈魯根': 1000, '高品質紅寶石': 3, '高品質藍寶石': 3, '高品質綠寶石': 3, '高品質鑽石': 3, '米索莉線': 500, '地龍鱗': 15 } },
  { out: '風龍鱗盔甲', kind: '製作', cls: ['knight', 'elf', 'mage', 'dark'], minLv: 45, gold: 0, mats: { '阿西塔基奧的灰燼': 150, '奧里哈魯根': 1000, '高品質紅寶石': 3, '高品質藍寶石': 3, '高品質綠寶石': 3, '高品質鑽石': 3, '米索莉線': 500, '風龍鱗': 15 } },
  // Heine (琉米埃爾) Shield, Boots & Belts
  { out: '伊娃之盾', kind: '製作', cls: ['knight', 'elf', 'mage'], minLv: 35, gold: 0, mats: { '塔盾': 1, '人魚之鱗': 100, '水龍鱗': 10 } },
  { out: '深水長靴', kind: '製作', cls: ['knight', 'elf', 'mage', 'dark'], minLv: 30, gold: 0, mats: { '長靴': 1, '光明的鱗片': 30, '人魚之鱗': 30 } },
  { out: '光明身體腰帶', kind: '製作', cls: ['knight', 'elf', 'mage', 'dark'], minLv: 40, gold: 100000, mats: { '身體腰帶': 1, '光明的鱗片': 50, '品質紅寶石': 20, '品質藍寶石': 20, '品質綠寶石': 20, '品質鑽石': 20 } },
  { out: '光明精神腰帶', kind: '製作', cls: ['knight', 'elf', 'mage', 'dark'], minLv: 40, gold: 100000, mats: { '精神腰帶': 1, '光明的鱗片': 50, '品質紅寶石': 20, '品質藍寶石': 20, '品質綠寶石': 20, '品質鑽石': 20 } },
  { out: '光明靈魂腰帶', kind: '製作', cls: ['knight', 'elf', 'mage', 'dark'], minLv: 40, gold: 100000, mats: { '靈魂腰帶': 1, '光明的鱗片': 50, '品質紅寶石': 20, '品質藍寶石': 20, '品質綠寶石': 20, '品質鑽石': 20 } },
  { out: '身體腰帶', kind: '製作', cls: ['knight', 'elf', 'mage', 'dark'], minLv: 30, gold: 50000, mats: { '老舊的身體腰帶': 1, '光明的鱗片': 20, '紅寶石': 30, '藍寶石': 30, '綠寶石': 30, '鑽石': 30 } },
  { out: '精神腰帶', kind: '製作', cls: ['knight', 'elf', 'mage', 'dark'], minLv: 30, gold: 50000, mats: { '老舊的精神腰帶': 1, '光明的鱗片': 20, '紅寶石': 30, '藍寶石': 30, '綠寶石': 30, '鑽石': 30 } },
  { out: '靈魂腰帶', kind: '製作', cls: ['knight', 'elf', 'mage', 'dark'], minLv: 30, gold: 50000, mats: { '老舊的靈魂腰帶': 1, '光明的鱗片': 20, '紅寶石': 30, '藍寶石': 30, '綠寶石': 30, '鑽石': 30 } },
  // Witon Village (巴姆特) Elemental Cloaks (Chimera skins -> Cursed Leather)
  { out: '水屬性斗篷', kind: '製作', cls: ['knight', 'elf', 'mage', 'dark'], minLv: 35, gold: 100000, mats: { '詛咒的皮革(水)': 100, '水龍鱗': 3, '綠寶石': 30, '米索莉線': 50 } },
  { out: '火屬性斗篷', kind: '製作', cls: ['knight', 'elf', 'mage', 'dark'], minLv: 35, gold: 100000, mats: { '詛咒的皮革(火)': 100, '火龍鱗': 3, '紅寶石': 30, '米索莉線': 50 } },
  { out: '地屬性斗篷', kind: '製作', cls: ['knight', 'elf', 'mage', 'dark'], minLv: 35, gold: 100000, mats: { '詛咒的皮革(地)': 100, '地龍鱗': 3, '鑽石': 30, '米索莉線': 50 } },
  { out: '風屬性斗篷', kind: '製作', cls: ['knight', 'elf', 'mage', 'dark'], minLv: 35, gold: 100000, mats: { '詛咒的皮革(風)': 100, '風龍鱗': 3, '藍寶石': 30, '米索莉線': 50 } },
  // Silent Cavern (庫普) Dark Elf & Crossbow upgrades
  { out: '幽暗十字弓', kind: '製作', cls: ['elf', 'dark'], minLv: 48, gold: 0, mats: { '黑暗十字弓': 1, '高級皮革': 30, '金屬塊': 10, '四級黑魔石': 20, '三級黑魔石': 100 } },
  { out: '幽暗鋼爪', kind: '製作', cls: ['dark'], minLv: 40, gold: 0, mats: { '黑暗鋼爪': 1, '高級皮革': 10, '金屬塊': 10, '四級黑魔石': 10, '三級黑魔石': 100 } },
  { out: '幽暗雙刀', kind: '製作', cls: ['dark'], minLv: 40, gold: 0, mats: { '黑暗雙刀': 1, '高級皮革': 20, '金屬塊': 10, '四級黑魔石': 5, '三級黑魔石': 100 } },
  { out: '銀光鋼爪', kind: '製作', cls: ['dark'], minLv: 35, gold: 0, mats: { '黑暗鋼爪': 1, '高級皮革': 10, '銀': 30, '金屬塊': 10, '四級黑魔石': 1, '二級黑魔石': 40, '鑽石': 1 } },
  { out: '銀光雙刀', kind: '製作', cls: ['dark'], minLv: 35, gold: 0, mats: { '黑暗雙刀': 1, '高級皮革': 20, '銀': 20, '金屬塊': 10, '四級黑魔石': 1, '二級黑魔石': 50, '鑽石': 1 } },
  { out: '黑暗十字弓', kind: '製作', cls: ['elf', 'dark'], minLv: 30, gold: 0, mats: { '高級皮革': 30, '金屬塊': 10, '三級黑魔石': 10, '二級黑魔石': 100 } },
  { out: '黑暗鋼爪', kind: '製作', cls: ['dark'], minLv: 30, gold: 0, mats: { '高級皮革': 10, '金屬塊': 10, '三級黑魔石': 5, '二級黑魔石': 100 } },
  { out: '黑暗雙刀', kind: '製作', cls: ['dark'], minLv: 25, gold: 0, mats: { '高級皮革': 20, '金屬塊': 10, '二級黑魔石': 100 } },
  // Elf Forest (娜魯帕 / 潘) Weapons & Armors
  { out: '尤米弓', kind: '製作', cls: ['elf'], minLv: 30, gold: 0, mats: { '奧里哈魯根金屬板': 6, '覆上奧里哈魯根的角': 1, '米索莉線': 40, '芮克妮的蛻皮': 5, '品質綠寶石': 2, '品質鑽石': 1 } },
  { out: '十字弓', kind: '製作', cls: ['knight', 'elf', 'dark'], minLv: 20, gold: 0, mats: { '奧里哈魯根金屬板': 3, '精靈羽翼': 8, '米索莉線': 20, '芮克妮的網': 30 } },
  { out: '艾爾穆的祝福', kind: '製作', cls: ['elf'], minLv: 30, gold: 0, mats: { '精靈皮盔': 1, '奧里哈魯根金屬板': 3, '米索莉線': 150, '魔法寶石': 5, '品質藍寶石': 1, '品質綠寶石': 1, '品質鑽石': 1 } },
  { out: '精靈金屬盔甲', kind: '製作', cls: ['knight', 'elf', 'dark'], minLv: 30, gold: 0, mats: { '奧里哈魯根金屬板': 8, '米索莉線': 20, '高品質鑽石': 1 } },
  { out: '細劍', kind: '製作', cls: ['knight', 'elf', 'dark'], minLv: 30, gold: 0, mats: { '奧里哈魯根的劍身': 1, '精靈羽翼': 2, '芮克妮的網': 25, '奧里哈魯根': 50, '品質紅寶石': 1 } },
  { out: '法丘', kind: '製作', cls: ['knight', 'elf'], minLv: 28, gold: 0, mats: { '精靈之矛': 1, '覆上奧里哈魯根的角': 1, '奧里哈魯根': 60, '芮克妮的網': 50, '品質紅寶石': 1 } },
  { out: '鎖子甲破壞者', kind: '製作', cls: ['knight', 'elf', 'mage', 'dark'], minLv: 25, gold: 0, mats: { '短劍的劍身': 1, '覆上米索莉的角': 1, '安特的樹枝': 10, '芮克妮的網': 50, '鑽石': 1 } },
  { out: '精靈短劍', kind: '製作', cls: ['knight', 'elf', 'mage', 'dark'], minLv: 25, gold: 0, mats: { '長劍的劍身': 1, '安特的樹枝': 5, '純粹的米索莉塊': 150, '芮克妮的網': 50 } },
  { out: '力量手套', kind: '製作', cls: ['knight', 'dark', 'elf', 'mage'], minLv: 25, gold: 0, mats: { '米索莉線': 20, '芮克妮的蛻皮': 5, '品質鑽石': 1, '食人巨魔的血': 1 } },
  { out: '腕甲', kind: '製作', cls: ['knight', 'elf', 'dark'], minLv: 20, gold: 0, mats: { '安特的樹皮': 3, '米索莉線': 20 } },
  { out: '精靈斗篷', kind: '製作', cls: ['elf', 'mage'], minLv: 15, gold: 0, mats: { '米索莉線': 10, '魔法寶石': 2, '元素石': 6 } },
  { out: '精靈鏈甲', kind: '製作', cls: ['knight', 'elf', 'dark'], minLv: 18, gold: 0, mats: { '米索莉金屬板': 4, '米索莉線': 10 } },
  { out: '精靈盾牌', kind: '製作', cls: ['knight', 'elf', 'mage', 'dark'], minLv: 15, gold: 0, mats: { '木盾': 1, '米索莉金屬板': 2, '芮克妮的網': 5 } },
  { out: '精靈護胸金屬板', kind: '製作', cls: ['knight', 'elf', 'dark'], minLv: 15, gold: 0, mats: { '芮克妮的蛻皮': 2, '線': 10 } },
  { out: '吉薩', kind: '製作', cls: ['knight', 'elf'], minLv: 18, maxLv: 30, gold: 0, mats: { '短劍的劍身': 1, '安特的樹枝': 10, '純粹的米索莉塊': 90, '芮克妮的網': 10 } },
  { out: '戰斧', kind: '製作', cls: ['knight', 'elf'], minLv: 18, maxLv: 30, gold: 0, mats: { '短劍的劍身': 1, '安特的樹枝': 10, '粗糙的米索莉塊': 3, '芮克妮的網': 5 } },
  { out: '精靈之矛', kind: '製作', cls: ['knight', 'elf', 'dark'], minLv: 16, maxLv: 32, gold: 0, mats: { '覆上米索莉的角': 1, '安特的樹枝': 10, '芮克妮的網': 30 } },
  { out: '長靴', kind: '製作', cls: ['knight', 'elf', 'mage', 'dark'], minLv: 15, gold: 0, mats: { '芮克妮的蛻皮': 2, '線': 10 } },
  { out: '精靈皮盔', kind: '製作', cls: ['elf', 'mage', 'dark'], minLv: 12, maxLv: 38, gold: 0, mats: { '安特的樹皮': 2, '精靈羽翼': 1, '潘的鬃毛': 10, '芮克妮的網': 20 } },
  { out: '短統靴', kind: '製作', cls: ['knight', 'elf', 'mage', 'dark'], minLv: 10, maxLv: 22, gold: 0, mats: { '安特的樹皮': 2, '線': 4 } },
  { out: '精靈弓', kind: '製作', cls: ['elf'], minLv: 8, maxLv: 20, gold: 0, mats: { '安特的樹枝': 10, '粗糙的米索莉塊': 1, '芮克妮的蛻皮': 2, '線': 2 } },
  { out: '精靈匕首', kind: '製作', cls: ['knight', 'elf', 'mage', 'dark'], minLv: 6, maxLv: 18, gold: 0, mats: { '安特的樹枝': 1, '粗糙的米索莉塊': 1 } },
  { out: '木盾', kind: '製作', cls: ['knight', 'elf', 'mage', 'dark'], minLv: 6, maxLv: 25, gold: 0, mats: { '安特的樹皮': 1, '安特的樹枝': 5, '芮克妮的網': 5 } },
  { out: '木甲', kind: '製作', cls: ['knight', 'elf', 'mage', 'dark'], minLv: 4, maxLv: 15, gold: 0, mats: { '安特的樹皮': 2, '潘的鬃毛': 5 } },
  { out: '木棒', kind: '製作', cls: ['knight', 'elf', 'mage', 'dark'], minLv: 4, maxLv: 15, gold: 0, mats: { '安特的樹枝': 10, '芮克妮的網': 5 } },
  { out: '木製的夾克', kind: '製作', cls: ['knight', 'elf', 'mage', 'dark'], minLv: 4, maxLv: 15, gold: 0, mats: { '安特的樹枝': 10, '線': 6 } },
  { out: '弓', kind: '製作', cls: ['elf'], minLv: 4, maxLv: 15, gold: 0, mats: { '安特的樹枝': 1, '線': 5 } },
  // Giran (哈巴特 / 海克特 / 莫麗雅)
  { out: '鋼鐵金屬盔甲', kind: '製作', cls: ['knight'], minLv: 22, gold: 30000, mats: { '金屬盔甲': 1, '金屬塊': 450 } },
  { out: '鋼鐵頭盔', kind: '製作', cls: ['knight'], minLv: 20, gold: 16500, mats: { '騎士面甲': 1, '金屬塊': 120 } },
  { out: '鋼鐵盾牌', kind: '製作', cls: ['knight'], minLv: 20, gold: 16000, mats: { '塔盾': 1, '金屬塊': 200 } },
  { out: '鋼鐵手套', kind: '製作', cls: ['knight', 'dark'], minLv: 20, gold: 25000, mats: { '手套': 1, '金屬塊': 150 } },
  { out: '鋼鐵長靴', kind: '製作', cls: ['knight', 'elf', 'dark'], minLv: 18, gold: 8000, mats: { '長靴': 1, '金屬塊': 160 } },
  { out: '保護者斗篷', kind: '製作', cls: ['knight', 'elf', 'mage', 'dark'], minLv: 20, gold: 20000, mats: { '白色布料': 10, '紅色布料': 5, '藍色布料': 5 } },
  { out: 'T恤', kind: '製作', cls: ['knight', 'elf', 'mage', 'dark'], minLv: 18, gold: 30000, mats: { '白色布料': 10, '紅色布料': 3, '藍色布料': 2 } },
  { out: '抗魔法斗篷', kind: '製作', cls: ['knight', 'elf', 'mage', 'dark'], minLv: 15, gold: 1000, mats: { '白色布料': 1, '紅色布料': 10, '藍色布料': 2 } },
  { out: '法師之帽', kind: '製作', cls: ['mage'], minLv: 22, gold: 0, mats: { '白色布料': 1, '紅色布料': 1, '藍色布料': 1, '魔法寶石': 20, '品質綠寶石': 2 } },
  { out: '法師長袍', kind: '製作', cls: ['mage'], minLv: 25, gold: 0, mats: { '白色布料': 2, '高品質藍寶石': 1, '藍色布料': 4, '魔法寶石': 25 } },
  // Talking Island / Silver Knight starter series (capped at low level)
  { out: '骷髏頭盔', kind: '製作', cls: ['knight', 'elf', 'mage', 'dark'], minLv: 10, maxLv: 24, gold: 800, mats: { '皮頭盔': 1, '骨頭碎片': 10 } },
  { out: '骷髏盔甲', kind: '製作', cls: ['knight', 'elf', 'mage', 'dark'], minLv: 10, maxLv: 24, gold: 500, mats: { '硬皮背心': 1, '骨頭碎片': 20 } },
  { out: '骷髏盾牌', kind: '製作', cls: ['knight', 'elf', 'mage', 'dark'], minLv: 10, maxLv: 24, gold: 800, mats: { '銀釘皮盾': 1, '骨頭碎片': 15 } },
  { out: '硬皮背心', kind: '製作', cls: ['knight', 'elf', 'mage', 'dark'], minLv: 8, maxLv: 22, gold: 0, mats: { '銀釘皮背心': 1, '高級皮革': 15, '金屬塊': 15 } },
  { out: '皮長靴', kind: '製作', cls: ['knight', 'elf', 'mage', 'dark'], minLv: 8, maxLv: 20, gold: 300, mats: { '銀釘皮涼鞋': 1, '高級皮革': 10, '金屬塊': 10 } },
  { out: '銀釘皮盾', kind: '製作', cls: ['knight', 'elf', 'mage', 'dark'], minLv: 6, maxLv: 18, gold: 0, mats: { '皮盾牌': 1, '高級皮革': 5, '金屬塊': 20 } },
  { out: '銀釘皮背心', kind: '製作', cls: ['knight', 'elf', 'mage', 'dark'], minLv: 6, maxLv: 18, gold: 0, mats: { '皮背心': 1, '高級皮革': 2, '金屬塊': 10 } },
  { out: '銀釘皮涼鞋', kind: '製作', cls: ['knight', 'elf', 'mage', 'dark'], minLv: 6, maxLv: 18, gold: 0, mats: { '皮涼鞋': 1, '高級皮革': 3, '金屬塊': 12 } },
  { out: '銀釘皮帽', kind: '製作', cls: ['knight', 'elf', 'mage', 'dark'], minLv: 6, maxLv: 18, gold: 0, mats: { '皮帽子': 1, '高級皮革': 2, '金屬塊': 10 } },
  { out: '皮頭盔', kind: '製作', cls: ['knight', 'elf', 'mage', 'dark'], minLv: 6, maxLv: 18, gold: 0, mats: { '皮帽子': 1, '頭盔': 1, '高級皮革': 5, '金屬塊': 5 } },
  { out: '皮盔甲', kind: '製作', cls: ['knight', 'elf', 'mage', 'dark'], minLv: 5, maxLv: 16, gold: 0, mats: { '皮背心': 1, '皮帶': 1 } },
  { out: '皮盾牌', kind: '製作', cls: ['knight', 'elf', 'mage'], minLv: 4, maxLv: 15, gold: 0, mats: { '皮革': 7 } },
  { out: '皮背心', kind: '製作', cls: ['knight', 'elf', 'mage', 'dark'], minLv: 4, maxLv: 15, gold: 0, mats: { '皮革': 10 } },
  { out: '皮涼鞋', kind: '製作', cls: ['knight', 'elf', 'mage', 'dark'], minLv: 4, maxLv: 15, gold: 0, mats: { '金屬塊': 2, '皮革': 6 } },
  { out: '皮帽子', kind: '製作', cls: ['knight', 'elf', 'mage', 'dark'], minLv: 4, maxLv: 15, gold: 0, mats: { '金屬塊': 1, '皮革': 5 } }
];

export class WorldSimulator {
  constructor(gamedata, config, state = null) {
    this.gd = gamedata;
    this.cfg = config;
    if (state) {
      this.tick = state.tick || 0;
      this.createdAt = state.createdAt || new Date().toISOString();
      this.updatedAt = state.updatedAt || new Date().toISOString();
      this.bots = state.bots || [];
      this.market = state.market || { seq: 0, list: [], log: [], totalTrades: 0, totalVolume: 0, totalTax: 0, priceMult: {} };
      if (!this.market.priceMult || typeof this.market.priceMult !== 'object') {
        this.market.priceMult = {};
      }
      if (this.market.totalTax == null) {
        const baseTaxRate = this.cfg?.multipliers?.market_tax ?? 0.1;
        this.market.totalTax = Math.round((this.market.totalVolume || 0) * baseTaxRate);
      }
      this.events = Array.isArray(state.events) ? state.events.slice() : [];
      this._trimEventsByCategory();
      this.bossState = state.bossState || { nextMidTick: Math.max(8, this.tick + 6), nextHighTick: Math.max(18, this.tick + 12), totalKills: 0 };
      this.dailyEvent = state.dailyEvent || null;
      this.recentEventIds = Array.isArray(state.recentEventIds) ? state.recentEventIds : [];
      this.pledges = Array.isArray(state.pledges) ? state.pledges : [];
      this.parties = Array.isArray(state.parties) ? state.parties : [];
      this.oversuppliedEquipKeys = new Set(Array.isArray(state.oversuppliedEquipKeys) ? state.oversuppliedEquipKeys : []);
      // Normalize any legacy open auction listings into buyout-only listings
      for (const l of (this.market.list || [])) {
        if (l && l.auc) {
          l.price = l.buyout || l.price || 100;
          l.auc = false;
          l.buyout = null;
          l.bid = 0;
          l.bidderName = null;
          l.bidders = [];
        }
      }
      // Re-derive transient computed stats & normalize home/huntZone for older snapshots
      for (const b of this.bots) {
        const ch = b.char;
        if (!Array.isArray(ch.levelLogs)) ch.levelLogs = [];
        if (!Array.isArray(ch.tickLogs)) ch.tickLogs = [];
        if (!ch.huntZone) {
          ch.huntZone = (ch.zone && !String(ch.zone).startsWith('town_')) ? ch.zone : chooseHuntingZone(this.gd, ch).id;
        }
        ch.home = getVillageForZone(ch.huntZone || ch.zone);
        if (!ch.zone) ch.zone = ch.huntZone;
        if (!Array.isArray(ch.dollBag)) ch.dollBag = ch.doll ? [ch.doll] : [];
        if (ch.rebirths == null) ch.rebirths = 0;
        if (ch.personality === 'collector') ch.personality = 'balanced';
        recalcCharStats(this.gd, ch);
      }
      this._ensureExtraFarmers();
      this._syncPledgeAurasToBots();
    } else {
      this.tick = 0;
      this.createdAt = new Date().toISOString();
      this.updatedAt = this.createdAt;
      this.bots = [];
      this.market = { seq: 0, list: [], log: [], totalTrades: 0, totalVolume: 0, totalTax: 0, priceMult: {} };
      this.events = [];
      this.bossState = { nextMidTick: 8, nextHighTick: 18, totalKills: 0 };
      this.dailyEvent = null;
      this.recentEventIds = [];
      this.pledges = [];
      this.parties = [];
      this.oversuppliedEquipKeys = new Set();
      this._initBots();
    }
    this._liveSignals = null;
    this._unitPriceCache = new Map();
    this._itemMeta = this._buildItemMarketMeta();
    this.resolvedHumanOrders = [];
    this._liveEquipMarketCounts = new Map();
    this._refreshEquipOversupplyState();
    this._econCtx = this._computeEconomyContext();
  }

  _getExactEquipKey(itemObj) {
    if (!itemObj || !itemObj.n) return null;
    const rawName = String(itemObj.n);
    const def = getItemDef(this.gd, rawName);
    if (!def || !['武器', '防具', '飾品'].includes(def.type)) return null;
    const isStar = rawName.startsWith('★');
    const clean = cleanItemName(rawName);
    const baseName = isStar ? `★${clean}` : clean;
    const en = itemObj.en || 0;
    const bl = itemObj.bl || '';
    const an = itemObj.an || '';
    const at = itemObj.at || '';
    const dia = Array.isArray(itemObj.dia) && itemObj.dia.length
      ? itemObj.dia.map(d => `${d.k || ''}:${d.g || 0}:${d.v || 0}`).sort().join(',')
      : '';
    return `${baseName}|${en}|${bl}|${an}|${at}|${dia}`;
  }

  _refreshEquipOversupplyState() {
    const counts = new Map();
    for (const l of (this.market?.list || [])) {
      if (!l || l.status !== 'open' || !l.item) continue;
      const key = this._getExactEquipKey(l.item);
      if (!key) continue;
      counts.set(key, (counts.get(key) || 0) + Math.max(1, l.item.cnt || 1));
    }
    if (!this.oversuppliedEquipKeys) this.oversuppliedEquipKeys = new Set();
    for (const key of Array.from(this.oversuppliedEquipKeys)) {
      if ((counts.get(key) || 0) < 10) {
        this.oversuppliedEquipKeys.delete(key);
      }
    }
    for (const [key, cnt] of counts) {
      if (cnt > 10) {
        this.oversuppliedEquipKeys.add(key);
      }
    }
    this._liveEquipMarketCounts = counts;
  }

  _isEquipOversupplied(itemObj) {
    const key = this._getExactEquipKey(itemObj);
    return !!(key && this.oversuppliedEquipKeys?.has(key));
  }

  _recordMarketEquipAdded(itemObj) {
    const key = this._getExactEquipKey(itemObj);
    if (!key) return;
    if (!this._liveEquipMarketCounts) this._liveEquipMarketCounts = new Map();
    const next = (this._liveEquipMarketCounts.get(key) || 0) + Math.max(1, itemObj.cnt || 1);
    this._liveEquipMarketCounts.set(key, next);
    if (next > 10) {
      if (!this.oversuppliedEquipKeys) this.oversuppliedEquipKeys = new Set();
      this.oversuppliedEquipKeys.add(key);
    }
  }

  _liquidateOversuppliedBagEquip(ch) {
    if (!ch || !Array.isArray(ch.inv) || !this.oversuppliedEquipKeys?.size) return;
    for (let i = ch.inv.length - 1; i >= 0; i--) {
      const it = ch.inv[i];
      if (!it || it.lock) continue;
      if (!this._isEquipOversupplied(it)) continue;
      const def = getItemDef(this.gd, it.n);
      const clean = cleanItemName(it.n);
      if (!def?.noSell) {
        const unitSell = Math.max(1, (def && def.sell && def.sell < 1000000) ? def.sell : 10);
        ch.gold += unitSell * Math.max(1, it.cnt || 1);
        ch.inv.splice(i, 1);
      } else if (/^(藍海賊|曼波)/.test(clean) && !hasEquipUpgrades(it)) {
        ch.inv.splice(i, 1);
      }
    }
  }

  _buildItemMarketMeta() {
    const dropMul = this.cfg.multipliers.drop_mul ?? 1;
    const goldMul = this.cfg.multipliers.gold_mul ?? 1;
    const rarePct = this.cfg.multipliers.rare_rate_pct ?? 0.01;
    const dropSources = new Map();

    const recordSource = (itemName, effPct, mob, zoneMobCount) => {
      const clean = cleanItemName(itemName);
      if (!clean || effPct <= 0) return;
      const mLv = mob.lv || 1;
      const mHp = mob.maxHp || mob.hp || 30;
      const mobGold = Math.max(12, mHp * goldMul);
      const dilution = Math.max(1, Math.sqrt(Math.max(1, zoneMobCount)));
      const zonePct = effPct / dilution;
      const expectedKills = 100 / Math.max(0.001, zonePct);
      const dangerMul = 1 + Math.max(0, mLv - 10) * 0.032;
      const rawEffortGold = expectedKills * mobGold * dangerMul * 0.085;
      const scarcityMul = effPct < 1 ? Math.pow(1 / Math.max(0.002, effPct), 0.28) : 1;
      const effortGold = rawEffortGold * scarcityMul;
      const prev = dropSources.get(clean);
      if (!prev || effortGold < prev.effortGold) {
        dropSources.set(clean, {
          effortGold,
          bestPct: effPct,
          mobLv: mLv,
          mobGold
        });
      }
    };

    for (const z of (this.gd.zones || [])) {
      if (z.cat === 'village' || !Array.isArray(z.mobs) || !z.mobs.length) continue;
      const isPrideZone = /^pride_f/.test(z.id);
      const prideFloor = isPrideZone ? (+z.id.slice(7) || 0) : 0;
      for (const mn of z.mobs) {
        const mob = this.gd.mons?.[mn];
        const dt = this.gd.dropTable?.[mn];
        if (!mob) continue;
        if (dt) {
          if (dt.explicit && dt.explicit.length) {
            const jenisMul = mn === '扭曲的潔尼斯女王' ? 0.25 : 1;
            for (const [dName, ratePct] of dt.explicit) {
              recordSource(dName, ratePct * getItemDropMul(this.gd, this.cfg, dName) * jenisMul, mob, z.mobs.length);
            }
            for (const dName of (dt.extra || [])) {
              const pct = dName.startsWith('★') ? rarePct : 1;
              recordSource(dName, pct * getItemDropMul(this.gd, this.cfg, dName), mob, z.mobs.length);
            }
          } else {
            const normal = (dt.extra || []).filter(x => !x.startsWith('★'));
            if (normal.length) {
              const eachBase = 35 / normal.length;
              for (const dName of normal) recordSource(dName, eachBase * getItemDropMul(this.gd, this.cfg, dName), mob, z.mobs.length);
            }
            for (const dName of (dt.extra || [])) {
              if (dName.startsWith('★')) recordSource(dName, rarePct * getItemDropMul(this.gd, this.cfg, dName), mob, z.mobs.length);
            }
          }
        }
        if (this.gd.breatheDrops?.[mn]) {
          recordSource(this.gd.breatheDrops[mn], 0.01 * getItemDropMul(this.gd, this.cfg, this.gd.breatheDrops[mn]), mob, z.mobs.length);
        }
        if ((mob.lv || 1) >= 40) {
          const purePct = (mob.maxHp || mob.hp || 0) >= 1000 ? 0.28 : 0.05;
          recordSource('純白的萬能藥', purePct * getItemDropMul(this.gd, this.cfg, '純白的萬能藥'), mob, z.mobs.length);
          for (const blessScr of ['賦予武器祝福卷軸', '賦予盔甲祝福卷軸', '賦予飾品祝福卷軸']) {
            recordSource(blessScr, 0.01 * getItemDropMul(this.gd, this.cfg, blessScr), mob, z.mobs.length);
          }
        }
        if (isPrideZone && prideFloor >= 21) {
          recordSource('祝福粉末', 0.2 * getItemDropMul(this.gd, this.cfg, '祝福粉末'), mob, z.mobs.length);
        }
        if (/^殘暴的(食屍鬼|史巴托|骷髏斧兵)$/.test(mn)) {
          recordSource('黑色血痕', 0.01 * getItemDropMul(this.gd, this.cfg, '黑色血痕'), mob, z.mobs.length);
        }
        if (/^(恐怖的吸血鬼|死亡的殭屍王)$/.test(mn)) {
          recordSource('技術書(反擊屏障)', 0.01 * getItemDropMul(this.gd, this.cfg, '技術書(反擊屏障)'), mob, z.mobs.length);
        }
      }
    }

    const recipeMap = new Map();
    for (const r of REFINE_RECIPES) {
      if (!recipeMap.has(r.out)) recipeMap.set(r.out, r);
    }
    for (const r of CRAFT_RECIPES) {
      recipeMap.set(r.out, r);
    }
    recipeMap.set('三級黑魔石', { out: '三級黑魔石', gold: 6250, mats: {} });
    recipeMap.set('四級黑魔石', { out: '四級黑魔石', gold: 31250, mats: {} });
    recipeMap.set('海賊寶箱', { out: '海賊寶箱', gold: 300000, mats: { '海賊藏寶圖碎片': 20 } });
    recipeMap.set('臂甲強化卷軸', { out: '臂甲強化卷軸', gold: 0, mats: { '對盔甲施法的卷軸': 200 } });
    for (const kr of KRISTA_EXCHANGE_RECIPES) {
      recipeMap.set(kr.out, kr);
    }
    for (const t of TRIAL_QUESTS) {
      for (const rwItem of t.rw) {
        if (!recipeMap.has(rwItem)) {
          recipeMap.set(rwItem, { out: rwItem, gold: 0, mats: t.req, splitBy: t.rw.length });
        }
      }
    }
    for (const st of ['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA']) {
      recipeMap.set(`萬能藥(${st})`, {
        out: `萬能藥(${st})`,
        gold: 0,
        mats: { '純白的萬能藥': 3 }
      });
    }

    // Record Pandora box availability for items with no mob drop source so rare materials don't distort craft valuation
    const pandoraRef = new Map();
    const pandoraEffort = [800, 4500, 35000, 180000, 950000];
    const tiers = this._getPandoraPool();
    for (let ti = 0; ti < tiers.length; ti++) {
      for (const itKey of tiers[ti].items) {
        const c = cleanItemName(itKey);
        if (!pandoraRef.has(c)) pandoraRef.set(c, pandoraEffort[ti]);
      }
    }
    const chestShardSrc = dropSources.get('海賊藏寶圖碎片');
    const chestEffort = 300000 + 20 * (chestShardSrc ? chestShardSrc.effortGold : 35000);
    for (const [cItem, cCnt, cWeight] of PIRATE_CHEST_TABLE) {
      const cClean = cleanItemName(cItem);
      const estChestVal = Math.round((chestEffort * Math.min(1, 15 / Math.max(0.01, cWeight))) / Math.max(1, cCnt));
      if (!pandoraRef.has(cClean)) pandoraRef.set(cClean, Math.max(30000, Math.min(50000000, estChestVal)));
    }

    return { dropSources, recipeMap, pandoraRef };
  }

  _computeEconomyContext() {
    const goldMul = this.cfg.multipliers.gold_mul ?? 1;
    let sumGold = 0;
    let nonMerchCnt = 0;
    let sumFlow = 0;
    let flowCnt = 0;
    let sumLv = 0;
    let allGold = 0;
    for (const b of this.bots) {
      const ch = b.char;
      allGold += ch.gold || 0;
      sumLv += ch.level || 1;
      const isMerch = ch.personality === 'merchant';
      if (!isMerch) {
        sumGold += ch.gold || 0;
        nonMerchCnt++;
      }
      const gFlow = ch._lastHourGold > 0
        ? ch._lastHourGold
        : (Array.isArray(ch.tickLogs) && ch.tickLogs.length ? (ch.tickLogs[ch.tickLogs.length - 1]?.g || 0) : 0);
      if (gFlow > 0 && !isMerch) {
        sumFlow += gFlow;
        flowCnt++;
      }
    }
    const nAll = Math.max(1, this.bots.length);
    const avgGold = nonMerchCnt > 0 ? (sumGold / nonMerchCnt) : (allGold / nAll);
    const avgLv = sumLv / nAll;
    const avgHourlyGold = flowCnt > 0 ? (sumFlow / flowCnt) : Math.max(8000, avgLv * 1800 * goldMul);
    const flowIndex = avgHourlyGold / 65000;
    const reserveIndex = Math.sqrt(Math.max(0.1, avgGold / 8000000));
    const econScale = Math.max(0.45, Math.min(2.6, (flowIndex * 0.65 + reserveIndex * 0.35) * Math.pow(goldMul, 0.2)));

    const openCounts = new Map();
    for (const l of (this.market.list || [])) {
      if (l.status !== 'open' || !l.item) continue;
      const c = cleanItemName(l.item.n);
      const en = l.item.en || 0;
      const key = `${c}#${en}`;
      openCounts.set(key, (openCounts.get(key) || 0) + (l.item.cnt || 1));
    }
    const tradeStats = new Map();
    for (const tr of (this.market.log || [])) {
      const c = cleanItemName(tr.n);
      const en = tr.en || 0;
      const key = `${c}#${en}`;
      const unitP = (tr.p || 0) / Math.max(1, tr.c || 1);
      if (unitP <= 0) continue;
      const prev = tradeStats.get(key) || { sum: 0, cnt: 0 };
      prev.sum += unitP;
      prev.cnt += 1;
      tradeStats.set(key, prev);
    }

    return { avgGold, avgLv, avgHourlyGold, econScale, openCounts, tradeStats };
  }

  _initBots() {
    const count = this.cfg.bot_count || 104;
    const rng = mulberry32(hashSeed(this.cfg.world_seed, 'init'));
    const deck = count === PERSONALITY_POOL.length
      ? PERSONALITY_POOL.slice()
      : Array.from({ length: count }, () => PERSONALITY_POOL[Math.floor(rng() * PERSONALITY_POOL.length)]);
    if (count === PERSONALITY_POOL.length) {
      for (let i = deck.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [deck[i], deck[j]] = [deck[j], deck[i]];
      }
    }
    for (let i = 1; i <= count; i++) {
      const idStr = String(i).padStart(3, '0');
      const account = `bot${idStr}`;
      const cls = CLASSES[(i - 1) % CLASSES.length];
      const gender = i % 2 === 1 ? 'm' : 'f';
      const isExtraFarmer = i > 100;
      const personality = isExtraFarmer ? 'conservative' : deck[i - 1];
      const name = BOT_NAMES[i - 1] || `亞丁勇者${idStr}`;
      const botChar = createBotChar(this.gd, {
        name,
        cls,
        rawCls: `${gender}_${cls}`,
        alloc: CLASS_STARTER_ALLOC[cls],
        personality,
        rng
      });
      if (isExtraFarmer) botChar.basicMatFarmer = true;
      this.bots.push({
        account,
        botId: i,
        char: botChar
      });
    }
  }

  _ensureExtraFarmers() {
    const targetCount = this.cfg.bot_count || 104;
    if (this.bots.length >= targetCount) return;
    const rng = mulberry32(hashSeed(this.cfg.world_seed, 'extra_farmers', this.bots.length));
    const avgLv = this.bots.length
      ? Math.round(this.bots.reduce((s, b) => s + (b.char.level || 1), 0) / this.bots.length)
      : 1;
    const startLv = avgLv >= 45 ? Math.max(45, Math.min(50, avgLv - 4)) : 1;
    const addedNames = [];
    for (let i = this.bots.length + 1; i <= targetCount; i++) {
      const idStr = String(i).padStart(3, '0');
      const account = `bot${idStr}`;
      if (this.bots.some(b => b.account === account)) continue;
      const cls = CLASSES[(i - 1) % CLASSES.length];
      const gender = i % 2 === 1 ? 'm' : 'f';
      const name = BOT_NAMES[i - 1] || `基礎農夫${idStr}`;
      const botChar = createBotChar(this.gd, {
        name,
        cls,
        rawCls: `${gender}_${cls}`,
        alloc: CLASS_STARTER_ALLOC[cls],
        personality: 'conservative',
        rng
      });
      botChar.basicMatFarmer = true;
      if (startLv > 1) {
        botChar.level = startLv;
        botChar.gold = 200000;
        const pts = Math.max(0, startLv - 1);
        const prefStat = (PANACEA_PREF[cls] && PANACEA_PREF[cls][0]) || 'str';
        botChar.attr[prefStat] = (botChar.attr[prefStat] || 10) + pts;
        const wpnMap = { knight: '騎士長劍', elf: '十字弓', mage: '瑪那魔杖', dark: '雙刀' };
        if (wpnMap[cls] && this.gd.items?.[wpnMap[cls]]) {
          botChar.eq.wpn = { n: wpnMap[cls], en: 4 };
        }
        botChar.eq.armor = { n: '抗魔法鏈甲', en: 4 };
        botChar.zone = 'talking_island';
        botChar.huntZone = 'talking_island';
        botChar.home = getVillageForZone('talking_island');
        botChar.huntMode = 'material';
      }
      recalcCharStats(this.gd, botChar);
      this.bots.push({ account, botId: i, char: botChar });
      addedNames.push(name);
    }
    if (addedNames.length && this.tick > 0) {
      this._pushEvent(`【新血加入】${addedNames.length} 位專職基礎材料農夫（${addedNames.join('、')}）進駐亞丁，全力採集基礎製作原料上架交易所！`);
    }
  }

  static fromSnapshot(gamedata, config, snapshot) {
    return new WorldSimulator(gamedata, config, snapshot);
  }

  _pruneMarketLog() {
    if (!Array.isArray(this.market.log)) {
      this.market.log = [];
      return this.market.log;
    }
    const minTick = Math.max(1, (this.tick || 1) - 49);
    if (this.market.log.length && ((this.market.log[this.market.log.length - 1]?.tick || 0) < minTick)) {
      this.market.log = this.market.log.filter(e => e && (e.tick || 0) >= minTick);
    }
    return this.market.log;
  }

  _computeRecentLevelUps(limit = 1500) {
    const out = [];
    for (const b of this.bots) {
      const ch = b.char;
      for (const lu of (ch.levelLogs || [])) {
        out.push({
          t: lu.t || 0,
          name: ch.name,
          cls: ch.cls,
          from: lu.from || 1,
          to: lu.to || 1,
          z: lu.z || '',
          zn: lu.zn || '',
          m: lu.m || '',
          mlv: lu.mlv || 0,
          mode: lu.mode || 'level'
        });
      }
    }
    out.sort((a, b) => (b.t - a.t) || (b.to - a.to));
    return limit > 0 ? out.slice(0, limit) : out;
  }

  toSnapshot() {
    return {
      version: 1,
      tick: this.tick,
      inGameDays: +(this.tick / 24).toFixed(2),
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
      configSummary: {
        ticks_per_hour: this.cfg.ticks_per_hour,
        snapshot_interval: this.cfg.snapshot_interval,
        multipliers: this.cfg.multipliers
      },
      bots: this.bots,
      market: {
        seq: this.market.seq,
        totalTrades: this.market.totalTrades || 0,
        totalVolume: this.market.totalVolume || 0,
        totalTax: this.market.totalTax || 0,
        priceMult: this.market.priceMult || {},
        list: this.market.list,
        log: this._pruneMarketLog()
      },
      events: (this.events || []).slice(0, 600),
      bossState: this.bossState,
      dailyEvent: this.dailyEvent,
      recentEventIds: (this.recentEventIds || []).slice(-12),
      pledges: this.pledges || [],
      parties: this.parties || [],
      oversuppliedEquipKeys: Array.from(this.oversuppliedEquipKeys || [])
    };
  }

  setLiveSignals(signals) {
    this._liveSignals = signals || null;
  }

  _getActiveTaxRate() {
    if (this.dailyEvent && this.dailyEvent.taxRate != null) {
      return Number(this.dailyEvent.taxRate);
    }
    return this.cfg.multipliers.market_tax ?? 0.1;
  }

  stepOneTick() {
    this.tick += 1;
    const rng = mulberry32(hashSeed(this.cfg.world_seed, 'tick', this.tick));
    if (!this.dailyEvent || this.tick > (this.dailyEvent.untilTick || 0)) {
      this.dailyEvent = rollDailyEvent(this.recentEventIds, rng, this.tick, this._liveSignals);
      this.recentEventIds.push(this.dailyEvent.id);
      if (this.recentEventIds.length > 12) this.recentEventIds = this.recentEventIds.slice(-12);
      this._pushEvent(`【市場風向】${this.dailyEvent.title}（有效 T${this.dailyEvent.startTick}~T${this.dailyEvent.untilTick}）— ${this.dailyEvent.desc}`);
    } else if (this._liveSignals) {
      refreshDailyEventWithLiveSignals(this.dailyEvent, this._liveSignals);
    }
    const tickTrades = [];
    this._tickSoldKeys = new Map();
    this._tickUnmetDemand = new Set();
    this._unitPriceCache?.clear();
    this._econCtx = this._computeEconomyContext();

    // 1. Expire old market listings (12 in-game hours = 12 ticks)
    this._processExpiredListings(rng);
    this._refreshEquipOversupplyState();

    // 2. Hunting phase for each bot (randomized order for fairness)
    const order = this.bots.map((_, idx) => idx);
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }

    const tickTraceMap = new Map();
    const addTraceNote = (botName, note) => {
      if (!tickTraceMap || !note) return;
      const rec = tickTraceMap.get(botName);
      if (rec && rec.notes.length < 10 && !rec.notes.includes(note)) rec.notes.push(note);
    };

    const marketNeeds = { scrollSupply: 0, mithrilSupply: 0, metalSupply: 0 };
    for (const l of this.market.list) {
      if (l.status !== 'open' || !l.item) continue;
      const cn = cleanItemName(l.item.n);
      const q = l.item.cnt || 1;
      if (cn === '對武器施法的卷軸' || cn === '對盔甲施法的卷軸') marketNeeds.scrollSupply += q;
      else if (cn === '粗糙的米索莉塊') marketNeeds.mithrilSupply += q;
      else if (cn === '金屬塊') marketNeeds.metalSupply += q;
    }

    // 1b. Ten Major Pledges ecosystem (form, join, gold upgrade, gold-only auras)
    this._processPledgeEcosystem(rng);

    for (const idx of order) {
      const bot = this.bots[idx];
      const ch = bot.char;
      recalcCharStats(this.gd, ch);

      // Mixed hunting intent: level-up, farm materials (craft/trial gear), or farm high-scroll zones
      const persSpec = PERSONALITY_SPECS[ch.personality] || PERSONALITY_SPECS.balanced;
      const { zone, mode } = chooseHuntingTask(this.gd, ch, rng, ch.personality, marketNeeds);
      ch.huntMode = mode;
      ch.huntZone = zone.id;
      ch.home = getVillageForZone(zone.id);

      let huntRes = null;
      // Reflect genuine hunting ratio vs town ratio per personality
      const stayInTown = rng() < persSpec.townRatio;
      if (stayInTown) {
        ch.zone = ch.home;
        ch.afk = { zone: ch.home, at: Date.now() };
      } else {
        huntRes = simulateHourHunt(this.gd, ch, zone, rng, this.cfg);
        ch._lastHourGold = huntRes.goldGained || 0;
        if (huntRes.levelUps && huntRes.levelUps.length) {
          if (!Array.isArray(ch.levelLogs)) ch.levelLogs = [];
          for (const lu of huntRes.levelUps) {
            ch.levelLogs.unshift({
              t: this.tick,
              from: lu.from,
              to: lu.to,
              z: lu.zoneId,
              m: lu.mob,
              mlv: lu.mobLv,
              mode: ch.huntMode || 'level'
            });
            if (lu.to % 10 === 0 || lu.to >= 50) {
              this._pushEvent(`【升級】${ch.name} 升到了 Lv.${lu.to}！（於 ${lu.zoneName} 擊殺 ${lu.mob}）`);
            }
          }
        }
      }

      if (tickTraceMap) {
        const notes = [];
        if (huntRes && huntRes.levelsGained > 0) notes.push(`升+${huntRes.levelsGained}級(Lv.${ch.level})`);
        if (huntRes && huntRes.died) notes.push('死亡撤退');
        const dr = huntRes && Array.isArray(huntRes.notableDrops) && huntRes.notableDrops.length
          ? huntRes.notableDrops.join('、')
          : '';
        tickTraceMap.set(ch.name, {
          t: this.tick,
          z: ch.zone,
          act: stayInTown ? 'town' : mode,
          lv: ch.level,
          k: huntRes ? huntRes.kills : 0,
          exp: huntRes ? huntRes.expGained : 0,
          g: huntRes ? huntRes.goldGained : 0,
          drops: huntRes ? huntRes.dropsCount : 0,
          dr,
          notes
        });
      }
    }

    // 2b. Disband dispersed bot parties & open 2/3 auto-join parties per 3 bots on same hunting map
    this._processPartiesForTick(rng);

    // 3. Shared Player-to-Player Market BUY phase BEFORE crafting/listing so newly listed items remain visible until next tick
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }

    const openByClean = new Map();
    const openList = [];
    for (const l of this.market.list) {
      if (l.status !== 'open' || !l.item) continue;
      openList.push(l);
      const c = cleanItemName(l.item.n);
      let arr = openByClean.get(c);
      if (!arr) {
        arr = [];
        openByClean.set(c, arr);
      }
      arr.push(l);
    }

    for (const idx of order) {
      const bot = this.bots[idx];
      this._botShopMarket(bot, rng, tickTrades, openByClean, openList);
    }
    this.market.list = this.market.list.filter(l => l.status === 'open');

    // Update dynamic scarcity/oversupply price multipliers from this tick's trades & unmet demand before sellers price new listings
    this._updateMarketPriceMultAfterBuy();
    this._unitPriceCache?.clear();
    this._econCtx = this._computeEconomyContext();

    // 3a. Inventory management, crafting/refining, enhancing & Exchange LIST phase (runs AFTER buying so purchased mats craft immediately and new listings stay on shelf)
    this._refreshEquipOversupplyState();
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    for (const idx of order) {
      this._manageBotInventoryAndGear(this.bots[idx], rng, addTraceNote);
    }

    // 3b. World Boss Collective Raid (every 6-12 ticks mid-tier, every 12-24 ticks high-tier; 8-15 raiders)
    this._runWorldBossRaid(rng);

    // 4. Tiered Doll (2M) or Pandora 10-pull (3M) sink + Lv.80 Retirement / Rebirth
    const graduatedThisTick = new Set();
    for (const idx of order) {
      const bot = this.bots[idx];
      const ch = bot.char;
      const isMerch = ch.personality === 'merchant';
      const g = ch.gold || 0;
      const gachaProb = isMerch
        ? (g >= 100000000 ? 0.10 : (g > 30000000 ? 0.005 : 0))
        : (g >= 50000000 ? 0.10 : (g > 30000000 ? 0.01 : 0));

      if ((ch.level || 1) >= 45 && gachaProb > 0 && rng() < gachaProb) {
        const bestTier = (ch.dollBag || []).reduce((m, d) => Math.max(m, d.g || 1), ch.doll?.g || 0);
        const dollFull = bestTier >= 4 && (ch.dollBag?.length || 0) >= 8;
        if (!dollFull && rng() < 0.30) {
          this._botDrawDoll(ch, rng);
        } else {
          this._botDrawPandora10(ch, rng, addTraceNote);
        }
      }
      if ((ch.dollBag?.length || 0) >= 4) {
        this._trySynthDolls(ch, rng);
      }
      this._syncBestEquippedDoll(ch);
      recalcCharStats(this.gd, ch);
      if (this._tryGraduateAt80(bot, rng, addTraceNote)) {
        graduatedThisTick.add(bot.account);
      }
    }

    // 4b. Every 100 ticks: Merchants with > 80M donate 10M each, split evenly (rounded) to Gamblers
    if (this.tick % 100 === 0) {
      this._runMerchantGamblerTax(rng, addTraceNote);
    }

    // 4c. Every 200 ticks: Rebirth 4 balanced + 4 conservative + 1 grinder, transferring gold & scrolls to Gamblers
    if (this.tick % 200 === 0) {
      this._runPeriodicRebirth(rng, addTraceNote, graduatedThisTick);
    }

    // Flush rolling last-100-tick activity records onto each bot (omitting zn to avoid duplicate map names)
    if (tickTraceMap) {
      for (const tr of tickTrades) {
        addTraceNote(tr.buyer, `買入${tr.item}`);
        addTraceNote(tr.seller, `賣出${tr.item}`);
      }
      for (const ev of (this.events || [])) {
        if ((ev.tick || 0) < this.tick) break;
        if (ev.tick !== this.tick) continue;
        const m = /^【([^】]+)】(\S+)/.exec(ev.text || '');
        if (m && m[1] !== '升級') addTraceNote(m[2], m[1]);
      }
      for (const bot of this.bots) {
        const ch = bot.char;
        const rec = tickTraceMap.get(ch.name);
        if (!rec) continue;
        if (!Array.isArray(ch.tickLogs)) ch.tickLogs = [];
        const entry = {
          t: rec.t,
          z: rec.z,
          act: rec.act,
          lv: ch.level,
          k: rec.k,
          exp: rec.exp,
          g: rec.g,
          drops: rec.drops
        };
        if (rec.dr) entry.dr = rec.dr;
        if (rec.notes.length) entry.d = rec.notes.join('、');
        ch.tickLogs.push(entry);
        while (ch.tickLogs.length > 100) {
          ch.tickLogs.shift();
        }
      }
    }

    this._pruneMarketLog();
    this.updatedAt = new Date().toISOString();
    return {
      tick: this.tick,
      tradesThisTick: tickTrades.length
    };
  }

  advanceTicks(n) {
    const results = [];
    for (let i = 0; i < n; i++) {
      results.push(this.stepOneTick());
    }
    return results;
  }

  _trimEventsByCategory() {
    const counts = new Map();
    const kept = [];
    for (const ev of (this.events || [])) {
      if (!ev || !ev.text || /^【變身】/.test(ev.text)) continue;
      const cat = getEventCategoryKey(ev.text);
      const cnt = counts.get(cat) || 0;
      if (cnt >= EVENT_CATEGORY_LIMIT) continue;
      counts.set(cat, cnt + 1);
      kept.push(ev);
    }
    this.events = kept;
  }

  _pushEvent(text) {
    if (!text || /^【變身】/.test(text)) return;
    this.events.unshift({ tick: this.tick, text });
    const targetCat = getEventCategoryKey(text);
    let cnt = 0;
    for (let i = 0; i < this.events.length; i++) {
      if (getEventCategoryKey(this.events[i]?.text) !== targetCat) continue;
      cnt++;
      if (cnt > EVENT_CATEGORY_LIMIT) {
        this.events.splice(i, 1);
        i--;
      }
    }
  }

  _findBotByName(name) {
    return this.bots.find(b => b.char.name === name);
  }

  _isLowMagicBook(itemObj) {
    if (!itemObj || String(itemObj.n || '').startsWith('★')) return false;
    const clean = cleanItemName(itemObj.n);
    if (!/^魔法書\(/.test(clean)) return false;
    const skName = extractSkillName(clean);
    if (!skName || skName === '魔力奪取') return false;
    const skDef = this.gd.skills?.find(s => s.n === skName || s.id === 'sk_' + skName);
    return skDef ? (skDef.tier || 0) <= 7 : clean === '魔法書(指定傳送)';
  }

  _adjustMarketPriceMult(key, factor) {
    if (!key) return;
    if (!this.market.priceMult || typeof this.market.priceMult !== 'object') {
      this.market.priceMult = {};
    }
    const prev = Number(this.market.priceMult[key] ?? 1);
    const next = Math.max(0.25, Math.min(4.50, prev * factor));
    const rounded = Math.round(next * 1000) / 1000;
    if (Math.abs(rounded - 1) < 0.005) delete this.market.priceMult[key];
    else this.market.priceMult[key] = rounded;
  }

  _updateMarketPriceMultAfterBuy() {
    if (!this.market.priceMult || typeof this.market.priceMult !== 'object') {
      this.market.priceMult = {};
    }
    const openByKey = new Map();
    for (const l of (this.market.list || [])) {
      if (l.status !== 'open' || !l.item) continue;
      const k = `${cleanItemName(l.item.n)}#${l.item.en || 0}`;
      openByKey.set(k, (openByKey.get(k) || 0) + (l.item.cnt || 1));
    }
    const touched = new Set();
    for (const [key] of (this._tickSoldKeys || [])) {
      touched.add(key);
      const isSoldOut = (openByKey.get(key) || 0) === 0;
      this._adjustMarketPriceMult(key, isSoldOut ? 1.07 : 1.02);
    }
    for (const key of (this._tickUnmetDemand || [])) {
      if (touched.has(key) || (openByKey.get(key) || 0) > 0) continue;
      touched.add(key);
      this._adjustMarketPriceMult(key, 1.03);
    }
    for (const [key, rawVal] of Object.entries(this.market.priceMult)) {
      if (touched.has(key)) continue;
      const v = Number(rawVal || 1);
      const decayed = 1 + (v - 1) * 0.99;
      const rounded = Math.round(decayed * 1000) / 1000;
      if (Math.abs(rounded - 1) < 0.005) delete this.market.priceMult[key];
      else this.market.priceMult[key] = rounded;
    }
  }

  _processExpiredListings(rng) {
    const remaining = [];
    const discountedKeys = new Set();
    const expiredKeys = new Set();
    for (const listing of this.market.list) {
      if (listing.status !== 'open') continue;

      // Mid-life 90% discount promotion when unsold after >= 7 ticks (bots only)
      if (!listing.isHumanOrder && !listing.discounted90 && !listing.bid && (this.tick - (listing.listedTick || 0)) >= 7) {
        listing.price = Math.max(100, Math.round((listing.price * 0.9) / 100) * 100);
        if (listing.buyout) {
          listing.buyout = Math.max(listing.price + 100, Math.round((listing.buyout * 0.9) / 100) * 100);
        }
        listing.discounted90 = true;
        if (listing.item) discountedKeys.add(`${cleanItemName(listing.item.n)}#${listing.item.en || 0}`);
      }

      if (this.tick >= listing.expireTick) {
        if (!listing.isHumanOrder && listing.item && !(listing.auc && listing.bid > 0 && listing.bidderName)) {
          expiredKeys.add(`${cleanItemName(listing.item.n)}#${listing.item.en || 0}`);
        }
        if (listing.auc && listing.bid > 0 && listing.bidderName) {
          // Resolve auction to highest bidder
          const seller = this._findBotByName(listing.sellerName);
          const tax = Math.floor(listing.bid * this._getActiveTaxRate());
          const net = listing.bid - tax;
          if (seller) seller.char.gold += net;
          const buyer = this._findBotByName(listing.bidderName);
          if (buyer) {
            addItemToInv(this.gd, buyer.char, listing.item.n, listing.item.cnt || 1, extractItemExtras(listing.item));
          }
          this._recordTrade(listing, listing.bidderName, listing.bid, tax, net);
        } else if (listing.isHumanOrder) {
          // Human listings expire back to seller mail cleanly after 12 ticks without auto-markdown/liquidation
          if (listing.cloudOrderId) {
            this.resolvedHumanOrders.push({ cloudOrderId: listing.cloudOrderId, status: 'expired', tick: this.tick });
          }
        } else if (!listing.relisted && !this._isLowMagicBook(listing.item)) {
          // First expiration: 65% markdown relist once before NPC liquidation (<=7-tier non-★ 魔法書 except 魔力奪取 sell immediately on 1st expire)
          listing.price = Math.max(100, Math.round((listing.price * 0.65) / 100) * 100);
          if (listing.buyout) {
            listing.buyout = Math.max(listing.price + 100, Math.round((listing.buyout * 0.65) / 100) * 100);
          }
          listing.relisted = true;
          listing.discounted90 = false;
          listing.listedTick = this.tick;
          listing.expireTick = this.tick + 12;
          remaining.push(listing);
        } else {
          // Sell immediately (<=7-tier magic book on 1st expire, or other non-reserved items on 2nd expire)
          const seller = this._findBotByName(listing.sellerName);
          const def = getItemDef(this.gd, listing.item.n);
          const safe = def?.type === '飾品' ? 0 : (+def?.safe || 0);
          const estVal = this._estimateMarketPrice(listing.item);
          const sellerPers = seller?.char?.personality;
          const itemTier = getGearTier(this.gd, listing.item.n);
          const isLowNonStar = itemTier === 'low' && !String(listing.item.n).startsWith('★') && (listing.item.en || 0) <= safe + 2;
          const forceSellLowBook = !listing.relisted && this._isLowMagicBook(listing.item);
          const isKeepableMat = isSellableMaterial(listing.item.n) && cleanItemName(listing.item.n) !== '精靈粉末';
          const keepReserve = !forceSellLowBook && (isKeepableMat
            || isAnyScroll(listing.item.n)
            || String(listing.item.n).startsWith('★')
            || (listing.item.en || 0) > safe + 2
            || estVal >= 5000000
            || (!isLowNonStar && sellerPers === 'merchant' && (estVal >= 200000 || (listing.item.en || 0) >= 4))
            || (!isLowNonStar && sellerPers === 'gambler' && (estVal >= 300000 || (listing.item.en || 0) > safe)));
          if (seller) {
            if (keepReserve) {
              addItemToInv(this.gd, seller.char, listing.item.n, listing.item.cnt || 1, extractItemExtras(listing.item, true));
            } else {
              const npcSell = (def?.sell && def.sell < 1000000) ? def.sell : Math.max(10, Math.round(this._estimateBaseUnitPrice(listing.item.n) * 0.3));
              seller.char.gold += npcSell * (listing.item.cnt || 1);
            }
          }
        }
      } else {
        remaining.push(listing);
      }
    }
    this.market.list = remaining;
    for (const key of discountedKeys) this._adjustMarketPriceMult(key, 0.96);
    for (const key of expiredKeys) this._adjustMarketPriceMult(key, 0.94);
  }

  _recordTrade(listing, buyerName, price, tax, net) {
    this.market.totalTrades = (this.market.totalTrades || 0) + 1;
    this.market.totalVolume = (this.market.totalVolume || 0) + price;
    if (!listing.isHumanOrder) {
      this.market.totalTax = (this.market.totalTax || 0) + Math.max(0, Number(tax || 0));
    }
    if (listing.item && this._tickSoldKeys) {
      const tk = `${cleanItemName(listing.item.n)}#${listing.item.en || 0}`;
      this._tickSoldKeys.set(tk, (this._tickSoldKeys.get(tk) || 0) + (listing.item.cnt || 1));
    }
    this.market.log.unshift({
      tick: this.tick,
      n: listing.item.n,
      en: listing.item.en || 0,
      c: listing.item.cnt || 1,
      p: price,
      net,
      seller: listing.sellerName,
      buyer: buyerName
    });
    this._pruneMarketLog();
    if (listing.isHumanOrder && listing.cloudOrderId) {
      this.resolvedHumanOrders.push({
        cloudOrderId: listing.cloudOrderId,
        status: 'sold',
        buyerName,
        netGold: net,
        price,
        tax,
        tick: this.tick
      });
    }
  }

  _estimateBaseUnitPrice(itemName, visited = new Set()) {
    const clean = cleanItemName(itemName);
    const isRoot = visited.size === 0;
    const cacheKey = `${String(itemName).startsWith('★') ? '★' : ''}${clean}`;
    if (isRoot && this._unitPriceCache?.has(cacheKey)) {
      return this._unitPriceCache.get(cacheKey);
    }

    const def = getItemDef(this.gd, clean);
    const econ = this._econCtx || { econScale: 1, avgHourlyGold: 45000 };
    const meta = this._itemMeta || { dropSources: new Map(), recipeMap: new Map(), pandoraRef: new Map() };

    if (visited.has(clean)) {
      return Math.max(100, (def?.sell || 100) * 3 * econ.econScale);
    }
    visited.add(clean);

    // 1. Drop probability & kill effort cost from gamedata + Pandora tier reference + live gold economy
    const src = meta.dropSources.get(clean);
    const panEffort = meta.pandoraRef?.get(clean) || 0;
    let dropVal = 0;
    if (src && panEffort > 0) {
      dropVal = Math.min(src.effortGold, panEffort * 1.4) * econ.econScale;
    } else if (src) {
      dropVal = src.effortGold * econ.econScale;
    } else if (panEffort > 0) {
      dropVal = panEffort * econ.econScale;
    }

    // 2. Crafting / trial / Panacea synthesis cost (recipe gold + ingredient sum)
    let craftVal = 0;
    const recipe = meta.recipeMap.get(clean);
    if (recipe) {
      let matSum = 0;
      for (const [mName, q] of Object.entries(recipe.mats || {})) {
        const mUnit = this._estimateBaseUnitPrice(mName, new Set(visited));
        // Prevent ultra-rare single-drop materials from hyper-inflating mid-level craft/trial pieces
        const cappedUnit = (recipe.minLv && recipe.minLv < 35 && !String(clean).startsWith('★'))
          ? Math.min(mUnit, 350000 * econ.econScale)
          : mUnit;
        matSum += cappedUnit * q;
      }
      const splitBy = Math.max(1, recipe.outQty || recipe.splitBy || 1);
      craftVal = (((recipe.gold || 0) * Math.max(0.7, econ.econScale * 0.85) + matSum) * 1.12) / splitBy;
    }

    // 3. Fallback structural reference from item attributes (equip tier, skill reqLv, sell floor, ★ rarity)
    let defVal = 0;
    if (def) {
      const npcRef = (def.sell && def.sell < 1000000) ? def.sell * 3.5 : 0;
      const buyRef = (def.buy && def.buy > 1) ? def.buy : 0;
      const skName = extractSkillName(clean);
      const skDef = skName ? this.gd.skills.find(x => x.id === 'sk_' + skName || x.n === skName) : null;
      const skLv = skDef ? Math.max(...Object.values(skDef.req || {}).filter(v => typeof v === 'number'), 15) : 0;
      const skillRef = skDef ? (skLv * skLv * 25 + (String(itemName).startsWith('★') ? econ.avgHourlyGold * 3 : 0)) : 0;
      const rareFactor = String(itemName).startsWith('★') ? 3.2 : 1;
      defVal = Math.max(npcRef, buyRef, skillRef, 250) * rareFactor * Math.max(0.65, Math.min(2.2, econ.econScale));
    }

    let base = 0;
    if (craftVal > 0 && dropVal > 0) {
      base = Math.min(craftVal, dropVal * 1.25) * 0.75 + Math.max(craftVal, dropVal) * 0.25;
    } else if (craftVal > 0) {
      base = craftVal;
    } else if (dropVal > 0) {
      base = Math.max(dropVal, defVal * 0.65);
    } else {
      base = Math.max(defVal, 500 * econ.econScale);
    }

    const res = Math.max(100, Math.round(base));
    if (isRoot && this._unitPriceCache) {
      this._unitPriceCache.set(cacheKey, res);
    }
    return res;
  }

  _estimateMarketPrice(itemObj) {
    const def = getItemDef(this.gd, itemObj.n);
    const clean = cleanItemName(itemObj.n);
    const cnt = Math.max(1, itemObj.cnt || 1);
    const econ = this._econCtx || { econScale: 1, openCounts: new Map(), tradeStats: new Map() };

    const baseUnit = this._estimateBaseUnitPrice(itemObj.n);
    let unit = baseUnit;
    let prevStepFloor = baseUnit;

    // Monotonic Enhancement Ladder (guaranteed strict price growth with +en, no flat cap)
    const en = itemObj.en || 0;
    if (en > 0 && def) {
      const isAncientArm = /^古代.+臂甲$/.test(clean);
      const safe = (isAncientArm || def.type === '飾品') ? 0 : (+def.safe || 0);
      const scrollName = isAncientArm ? '臂甲強化卷軸' : (def.type === '武器' ? '對武器施法的卷軸' : def.type === '飾品' ? '對飾品施法的卷軸' : '對盔甲施法的卷軸');
      const scrollCost = this._estimateBaseUnitPrice(scrollName);
      const enhMul = this.cfg.multipliers.enhance_mul ?? 1;
      for (let lv = 0; lv < en; lv++) {
        prevStepFloor = unit;
        const p = calcEnhanceProb(this.gd, clean, lv, false, enhMul);
        const rawSucc = p ? p[0] : 0.25;
        const succ = Math.max(0.035, rawSucc);
        if (lv >= safe) {
          // True break-even survival cost + 18% rarity risk premium per over-safe tier (allows +9/+10 into 10M+ trophy tier)
          const trueVal = Math.round(((unit + scrollCost) / succ) * 1.18);
          const monotonicFloor = Math.round(unit * 1.45) + scrollCost;
          unit = Math.max(monotonicFloor, trueVal);
        } else {
          unit = Math.round(unit * 1.04) + scrollCost;
        }
      }
    }

    // Prefix multipliers on equipment value + socket gem premiums
    if (itemObj.bl === '祝福的') {
      unit *= 2.5;
    } else if (itemObj.bl === '詛咒的' && def) {
      const safe = def.type === '飾品' ? 0 : (+def.safe || 0);
      if (en <= safe + 3) unit *= 0.45;
    }
    if (itemObj.an) {
      unit *= 1.5;
      const isStaff = def?.type === '武器' && (def?.part === '法杖' || def?.part === '魔杖' || /魔杖|魔法杖|法杖|之杖/.test(clean));
      if (itemObj.an === '太初' && isStaff) {
        unit *= 1.5;
      }
    }
    if (itemObj.at) {
      const atTier = this.gd.equipMods?.at?.[itemObj.at]?.[1] || 1;
      const atMul = atTier >= 3 ? 2 : (atTier === 2 ? 1.5 : 1.25);
      unit *= atMul;
    }
    if (Array.isArray(itemObj.dia) && itemObj.dia.length) {
      const gemRef = this._estimateBaseUnitPrice('品質鑽石');
      for (const d of itemObj.dia) {
        unit += gemRef * (d.g === 2 ? 2.5 : d.g === 1 ? 1.4 : 0.7);
      }
    }

    // Supply pressure & dynamic market scarcity drift by exact clean#en tier
    const tierKey = `${clean}#${en}`;
    const openCnt = econ.openCounts?.get(tierKey) || 0;
    const supplyMul = openCnt === 0 ? 1.45 : Math.max(0.55, 1.25 - openCnt * 0.025);
    const driftMul = Math.max(0.25, Math.min(4.50, Number(this.market?.priceMult?.[tierKey] ?? 1)));
    let marketUnit = unit * supplyMul * driftMul;

    // Blend recent real Exchange trade VWAP dynamically (up to 75% weight once >=5 trades exist)
    const trStat = econ.tradeStats?.get(tierKey);
    if (trStat && trStat.cnt > 0) {
      const rawVwap = trStat.sum / trStat.cnt;
      const vwap = Math.max(unit * 0.18, Math.min(unit * 5.5, rawVwap));
      const vwapWeight = Math.min(0.75, 0.20 + trStat.cnt * 0.11);
      marketUnit = marketUnit * (1 - vwapWeight) + vwap * vwapWeight;
    }
    if (en > 0) {
      const safe = def?.type === '飾品' ? 0 : (+(def?.safe) || 0);
      const minRatio = en > safe ? 1.50 : 1.03;
      marketUnit = Math.max(marketUnit, prevStepFloor * minRatio);
    }
    marketUnit *= getDailyEventItemMult(this.gd, this.dailyEvent, clean);

    return Math.max(100, Math.min(2000000000, Math.round(marketUnit))) * cnt;
  }

  _tryCraftOrTrialGear(bot, rng) {
    const ch = bot.char;
    if (!ch.inv) ch.inv = [];
    const invCountAll = (name) => ch.inv.reduce((s, x) => cleanItemName(x.n) === name ? s + (x.cnt || 1) : s, 0);
    const invCountSafe = (name) => ch.inv.reduce((s, x) => {
      if (!x || cleanItemName(x.n) !== name) return s;
      const d = getItemDef(this.gd, cleanItemName(x.n));
      if (d && ['武器', '防具', '飾品'].includes(d.type) && (hasEquipUpgrades(x) || String(x.n).startsWith('★'))) return s;
      return s + (x.cnt || 1);
    }, 0);
    const consumeMat = (name, need, requireUnupgraded = true) => {
      let rem = need;
      for (let i = ch.inv.length - 1; i >= 0 && rem > 0; i--) {
        const x = ch.inv[i];
        if (!x || cleanItemName(x.n) !== name) continue;
        if (requireUnupgraded) {
          const d = getItemDef(this.gd, name);
          if (d && ['武器', '防具', '飾品'].includes(d.type) && (hasEquipUpgrades(x) || String(x.n).startsWith('★'))) continue;
        }
        const take = Math.min(rem, x.cnt || 1);
        removeItemFromInv(ch, i, take, false);
        rem -= take;
      }
    };
    const npcBuyCost = (name) => {
      const d = getItemDef(this.gd, name);
      return (d && d.buy > 0) ? d.buy : 0;
    };

    // 1. Class Trial Quests & Equipment Crafting (先完成試煉與做裝，再進行材料提煉，避免先煉掉做裝庫存)
    for (const t of TRIAL_QUESTS) {
      ch.trialsDone = ch.trialsDone || {};
      if (t.cls !== ch.cls || (ch.level || 1) < t.lv || ch.trialsDone[t.id]) continue;
      const hasAll = Object.entries(t.req).every(([mn, cnt]) => invCountAll(mn) >= cnt);
      if (!hasAll) continue;

      for (const [mn, cnt] of Object.entries(t.req)) consumeMat(mn, cnt, false);
      ch.trialsDone[t.id] = this.tick;
      for (const rwName of t.rw) {
        addItemToInv(this.gd, ch, rwName, 1);
      }
      this._pushEvent(`【試煉完成】${ch.name} 完成 Lv.${t.lv} 職業試煉，獲得「${t.rw.join('、')}」！`);
      break;
    }

    const UPGRADE_BASE_NAMES = new Set([
      '身體腰帶', '精神腰帶', '靈魂腰帶', '銀光鋼爪', '銀光雙刀', '精靈皮盔', '木盾'
    ]);

    const openMarketCounts = new Map();
    for (const l of (this.market?.list || [])) {
      if (l.status !== 'open' || !l.item) continue;
      const cn = cleanItemName(l.item.n);
      openMarketCounts.set(cn, (openMarketCounts.get(cn) || 0) + 1);
    }

    for (const r of CRAFT_RECIPES) {
      const lv = ch.level || 1;
      const shieldCur = ch.eq?.shield;
      const shieldWantsSpirit = !shieldCur || getGearTier(this.gd, shieldCur.n) === 'low'
        || scoreItemForChar(this.gd, ch, { n: '精靈盾牌', en: 0 }) > scoreItemForChar(this.gd, ch, { n: shieldCur.n, en: 0 });
      const isCraftUpgradeBase = (
        (r.out === '精靈皮盔' && !this._isEquipOversupplied({ n: '艾爾穆的祝福', en: 0 }) && invCountAll('艾爾穆的祝福') < 1
          && (ch.cls === 'elf' || (lv >= 45 && (openMarketCounts.get('艾爾穆的祝福') || 0) < 4)))
        || (r.out === '木盾' && !this._isEquipOversupplied({ n: '精靈盾牌', en: 0 }) && invCountAll('精靈盾牌') < 1 && shieldWantsSpirit)
      );
      if (lv < r.minLv || (!isCraftUpgradeBase && r.maxLv && lv > r.maxLv)) continue;
      if (this._isEquipOversupplied({ n: r.out, en: 0 })) continue;
      // Do not craft low-tier equipment (starter/newbie drops handle early game); keep cross-class crafting for mid/high gear
      const outTier = getGearTier(this.gd, r.out);
      const isAllowedLowCraft = r.out === '鎖子甲破壞者';
      if (outTier === 'low' && !isCraftUpgradeBase && !isAllowedLowCraft) continue;
      const effOutTier = isAllowedLowCraft ? 'mid' : outTier;

      const isOwnCls = r.cls.includes(ch.cls);
      if (!isOwnCls && lv < 45) continue;
      const outDef = getItemDef(this.gd, r.out);
      if (!isOwnCls && !isCraftUpgradeBase && (outDef?.sell || 0) < 1500) continue;
      if (invCountAll(r.out) >= 1) continue;

      // Prevent Exchange oversupply for cross-class crafting; phase out cross-class 十字弓 in late game so 尤米弓 takes over
      const marketOpen = openMarketCounts.get(r.out) || 0;
      const marketCap = (effOutTier === 'high' || r.out === '尤米弓') ? 4 : (r.out === '十字弓' && this.tick > 450 ? 1 : 2);
      if (!isOwnCls && (marketOpen >= marketCap || (this.market?.list?.length || 0) >= 420)) continue;

      const outSlot = getEquipSlot(this.gd, r.out);
      const isPureNpcMats = Object.keys(r.mats).every(mn => npcBuyCost(mn) > 0);
      if (isPureNpcMats) {
        if (!outSlot) continue;
        const eqTarget = outSlot === 'ring' ? ch.eq?.ring1 : ch.eq?.[outSlot];
        const curScore = eqTarget ? scoreItemForChar(this.gd, ch, eqTarget) : 0;
        if (scoreItemForChar(this.gd, ch, { n: r.out, en: 0 }) <= curScore) continue;
      } else if (!UPGRADE_BASE_NAMES.has(r.out) && outSlot && isOwnCls) {
        const eqTarget = outSlot === 'ring' ? ch.eq?.ring1 : ch.eq?.[outSlot];
        const curTier = eqTarget ? getGearTier(this.gd, eqTarget.n) : 'low';
        const curBase = eqTarget ? scoreItemForChar(this.gd, ch, { n: eqTarget.n, en: 0 }) : 0;
        const candBase = scoreItemForChar(this.gd, ch, { n: r.out, en: 0 });
        if (eqTarget && curTier === 'high' && candBase <= curBase) continue;
        if (eqTarget && effOutTier === 'mid' && curTier !== 'low' && candBase <= curBase) continue;
      }

      let npcGold = 0;
      let canCraft = true;
      for (const [mn, cnt] of Object.entries(r.mats)) {
        const have = invCountSafe(mn);
        if (have < cnt) {
          const buyUnit = npcBuyCost(mn);
          if (buyUnit > 0) {
            npcGold += (cnt - have) * buyUnit;
          } else {
            canCraft = false;
            break;
          }
        }
      }
      if (!canCraft || (ch.gold || 0) < r.gold + npcGold) continue;
      const craftProb = outTier === 'high' ? 0.65 : 0.55;
      if (rng() > craftProb) continue;

      ch.gold -= (r.gold + npcGold);
      for (const [mn, cnt] of Object.entries(r.mats)) {
        const have = Math.min(cnt, invCountSafe(mn));
        if (have > 0) consumeMat(mn, have);
      }
      addItemToInv(this.gd, ch, r.out, 1);
      this._pushEvent(`【${r.kind}裝備】${ch.name} 收集材料完成了「${r.out}」！`);
      break;
    }

    // 2. Intermediate material refining (respecting Mastery reserves, keepSrcMin & caps)
    if (ch.inv.length > 0) {
      const hasAshes = invCountAll('阿西塔基奧的灰燼') >= 50;
      const needsOriHorn = (ch.level || 1) >= 30
        && invCountAll('覆上奧里哈魯根的角') < 1
        && invCountSafe('潘的角') >= 4
        && invCountSafe('紅寶石') >= 3;
      const needsOriPlate = invCountAll('奧里哈魯根金屬板') < 15 && invCountSafe('芮克妮的蛻皮') >= 1;
      if (needsOriHorn && needsOriPlate) {
        if (ch._oriChoice !== 'horn' && ch._oriChoice !== 'plate') {
          ch._oriChoice = rng() < 0.5 ? 'horn' : 'plate';
        }
      } else {
        delete ch._oriChoice;
      }
      for (const r of REFINE_RECIPES) {
        if (r.out === '奧里哈魯根金屬板' && ch._oriChoice === 'horn') continue;
        if (r.minLv && (ch.level || 1) < r.minLv) continue;
        if (r.skipCls && ch.cls === r.skipCls) continue;
        const targetCap = (hasAshes && r.ashCap) ? r.ashCap : r.cap;
        const maxRepeats = r.batchMax || 1;
        for (let rep = 0; rep < maxRepeats; rep++) {
          if ((ch.gold || 0) < r.gold) break;
          if (invCountAll(r.out) >= targetCap) break;
          let ok = true;
          for (const [mn, need] of Object.entries(r.mats)) {
            let avail = invCountSafe(mn);
            const keepMin = (r.keepSrcMin && typeof r.keepSrcMin === 'object') ? (r.keepSrcMin[mn] || 0) : (r.keepSrcMin || 0);
            if (keepMin) avail -= keepMin;
            if (avail < need) { ok = false; break; }
          }
          if (!ok) break;
          if (r.prob && rng() >= r.prob) continue;
          ch.gold -= r.gold;
          for (const [mn, need] of Object.entries(r.mats)) consumeMat(mn, need);
          addItemToInv(this.gd, ch, r.out, r.outQty || 1);
          if (r.out === '奧里哈魯根金屬板' || r.out === '覆上奧里哈魯根的角') {
            delete ch._oriChoice;
          }
        }
      }
    }

    // 2a. Dark Elf Black Stone Refinement (提煉黑魔石: 二級 -> 三級 -> 四級)
    if (ch.cls === 'dark' && (ch.level || 1) >= 35 && (ch.gold || 0) >= 2000000) {
      const wis = Math.min(35, ch.eff?.wis || ch.attr?.wis || 8);
      const p12 = Math.min(0.80, 0.035 + (ch.level || 1) * 0.01 + (wis - 8) * 0.0125);
      if (invCountAll('三級黑魔石') < 100) {
        const p23 = p12 * 0.5;
        let gained3 = 0;
        for (let k = 0; k < 25 && ch.gold >= 1000000; k++) {
          if (invCountAll('二級黑魔石') >= 1) {
            consumeMat('二級黑魔石', 1, false);
          } else {
            ch.gold -= 2500;
          }
          if (rng() < p23) gained3++;
        }
        if (gained3 > 0) addItemToInv(this.gd, ch, '三級黑魔石', gained3);
      }
      if (invCountAll('四級黑魔石') < 20 && invCountAll('三級黑魔石') >= 20) {
        const p34 = p12 * 0.25;
        let gained4 = 0;
        const maxTry = Math.min(15, invCountAll('三級黑魔石') - 10);
        for (let k = 0; k < maxTry; k++) {
          consumeMat('三級黑魔石', 1, false);
          if (rng() < p34) gained4++;
        }
        if (gained4 > 0) addItemToInv(this.gd, ch, '四級黑魔石', gained4);
      }
    }

    // 2b. Pirate Chest exchange (庫得: 海賊藏寶圖碎片 ×20 + 30萬金幣 -> 海賊寶箱) & Armguard Scroll refine (阿肥大師: 5%)
    if (invCountSafe('海賊藏寶圖碎片') >= 20 && (ch.gold || 0) >= 350000 && ch.personality !== 'merchant') {
      consumeMat('海賊藏寶圖碎片', 20, false);
      ch.gold -= 300000;
      addItemToInv(this.gd, ch, '海賊寶箱', 1);
    }
    if ((ch.level || 1) >= 45 && ch.personality !== 'merchant') {
      const hasAncientArm = /^古代.+臂甲$/.test(cleanItemName(ch.eq?.shield?.n || ''))
        || ch.inv.some(x => /^古代.+臂甲$/.test(cleanItemName(x?.n || '')));
      const armScrAvail = ch.inv.reduce((s, x) => cleanItemName(x?.n) === '對盔甲施法的卷軸' ? s + Math.max(0, (x.cnt || 1) - (x.sellCnt || 0)) : s, 0);
      if (hasAncientArm && invCountAll('臂甲強化卷軸') < 3 && armScrAvail >= 15) {
        let needArmScr = 10;
        for (let ai = ch.inv.length - 1; ai >= 0 && needArmScr > 0; ai--) {
          const ax = ch.inv[ai];
          if (!ax || cleanItemName(ax.n) !== '對盔甲施法的卷軸') continue;
          const u = Math.max(0, (ax.cnt || 1) - (ax.sellCnt || 0));
          if (u <= 0) continue;
          const tk = Math.min(needArmScr, u);
          removeItemFromInv(ch, ai, tk, false);
          needArmScr -= tk;
        }
        if (rng() < 0.05) {
          addItemToInv(this.gd, ch, '臂甲強化卷軸', 1);
          this._pushEvent(`【阿肥提煉】${ch.name} 耗費 10 張防卷成功提煉「臂甲強化卷軸」！`);
        }
      }
    }

    // 2c. Ivory Tower Krista exchange (象牙塔克里斯特兌換)
    if ((ch.level || 1) >= 45 && ch.personality !== 'merchant' && (ch.gold || 0) >= 2500000) {
      const invCountUsable = (name) => ch.inv.reduce((s, x) => cleanItemName(x?.n) === name ? s + Math.max(0, (x.cnt || 1) - (x.sellCnt || 0)) : s, 0);
      const hasHighCursedEq = Object.values(ch.eq || {}).some(eq => {
        if (!eq || eq.bl !== '詛咒的') return false;
        const d = getItemDef(this.gd, eq.n);
        const safe = d?.type === '飾品' ? 0 : (+d?.safe || 0);
        return (eq.en || 0) >= safe + 2;
      });
      const consumeScrollForKrista = (name, need) => {
        let rem = need;
        for (let i = ch.inv.length - 1; i >= 0 && rem > 0; i--) {
          const x = ch.inv[i];
          if (!x || cleanItemName(x.n) !== name) continue;
          const take = Math.min(rem, x.cnt || 1);
          removeItemFromInv(ch, i, take, true);
          rem -= take;
        }
      };

      for (const kr of KRISTA_EXCHANGE_RECIPES) {
        if ((ch.gold || 0) < kr.gold + 1500000) break;
        if (kr.out === '解除詛咒的卷軸') {
          if (!hasHighCursedEq || invCountAll('解除詛咒的卷軸') > 0) continue;
        } else {
          if (!needsPrefixBlessing(this.gd, ch, kr.out) || invCountUsable(kr.out) >= 5) continue;
          if (kr.out === '賦予飾品祝福卷軸' && needsEnhanceScroll(this.gd, ch, '對飾品施法的卷軸')) {
            const accAvail = invCountAll('對飾品施法的卷軸') - getScrollMasteryNeed(ch, '對飾品施法的卷軸');
            if (accAvail < kr.mats['對飾品施法的卷軸'] + 3) continue;
          }
        }
        const canAffordMats = Object.entries(kr.mats).every(([mn, need]) => {
          const mastKeep = getScrollMasteryNeed(ch, mn);
          return (invCountAll(mn) - mastKeep) >= need;
        });
        if (!canAffordMats) continue;

        ch.gold -= kr.gold;
        for (const [mn, need] of Object.entries(kr.mats)) consumeScrollForKrista(mn, need);
        addItemToInv(this.gd, ch, kr.out, 1);
        const outItem = ch.inv.find(x => cleanItemName(x?.n) === kr.out);
        if (outItem) outItem.decidedCnt = Math.max(outItem.decidedCnt || 0, outItem.cnt || 1);
        const matDesc = Object.entries(kr.mats).map(([mn, need]) => `${mn}×${need}`).join('、');
        this._pushEvent(`【克里斯特兌換】${ch.name} 花費 ${kr.gold.toLocaleString()} 金幣與 ${matDesc}，兌換了「${kr.out}」！`);
      }
    }
  }

  _tryUpgradeGearSystems(bot, rng) {
    const ch = bot.char;
    const lv = ch.level || 1;
    if (!ch.inv) ch.inv = [];
    if (!ch.skills) ch.skills = [];

    // A. Auto-learn affordable basic/mid class skills (excluding ★ ultra-rare boss skills)
    if (lv >= 4 && ch.gold >= 3000) {
      for (const sk of (this.gd.skills || [])) {
        if (ch.skills.includes(sk.id)) continue;
        if (!sk.req || sk.req[ch.cls] == null || lv < sk.req[ch.cls]) continue;
        if (sk.ex && (sk.price || 100) <= 100 && sk.tier >= 3) continue;
        const learnCost = Math.max(500, sk.price || 1000);
        if (!sk.ex && ch.gold >= learnCost * 3 && rng() < 0.45) {
          ch.gold -= learnCost;
          ch.skills.push(sk.id);
        }
      }
    }

    // B. Auto Polymorph system (use 變形卷軸 or buy for 1500g when lv >= 10)
    if (lv >= 10) {
      const isRanged = ch.cls === 'elf';
      const isMage = ch.cls === 'mage';
      const curPolyDef = ch.poly ? this.gd.polys?.[ch.poly.n] : null;
      const curTier = curPolyDef?.tier ?? -1;
      let bestPoly = null;
      let bestPolyScore = -1e9;
      for (const pd of Object.values(this.gd.polys || {})) {
        if ((pd.min || 0) > lv) continue;
        const e = pd.eff || {};
        let sc = (pd.tier || 0) * 20 + (e.spd || 0) * 1.5 + (e.ac || 0) * 4;
        if (isRanged) sc += (e.rd || 0) * 5 + (e.rh || 0) * 3 - (e.md || 0) * 2;
        else if (isMage) sc += (e.mg || 0) * 5 + (e.sp || 0) * 5 + (e.mpr || 0) * 4 + (e.sh || 0) * 4;
        else sc += (e.md || 0) * 5 + (e.mh || 0) * 3 - (e.rd || 0) * 2;
        if (sc > bestPolyScore) {
          bestPolyScore = sc;
          bestPoly = pd;
        }
      }
      if (bestPoly && (!ch.poly || (bestPoly.tier || 0) > curTier || rng() < 0.08)) {
        const pIdx = ch.inv.findIndex(x => cleanItemName(x.n) === '變形卷軸' && (x.cnt || 1) > 0);
        if (pIdx >= 0) {
          removeItemFromInv(ch, pIdx, 1);
          ch.poly = { n: bestPoly.n, until: Date.now() + 3600000, perm: false };
        } else if (ch.gold >= 3000) {
          ch.gold -= 1500;
          ch.poly = { n: bestPoly.n, until: Date.now() + 3600000, perm: false };
        }
      }
    }

    // C. Gem Socketing (寶石鑲嵌) on equipped items (up to 2 sockets)
    const gemOrder = ['高品質鑽石', '高品質紅寶石', '高品質藍寶石', '高品質綠寶石', '品質鑽石', '品質紅寶石', '品質藍寶石', '品質綠寶石', '鑽石', '紅寶石', '藍寶石', '綠寶石', '魔法寶石'];
    const gemIdx = ch.inv.findIndex(x => {
      const gn = cleanItemName(x.n);
      if (!gemOrder.includes(gn) || (x.cnt || 1) <= 0) return false;
      if ((gn.startsWith('高品質') || gn.startsWith('品質')) && (x.cnt || 1) <= 2) return false;
      return true;
    });
    const socketSlots = ['wpn', 'armor', 'helm', 'cloak', 'shield', 'glove', 'boots', 'ring1'].filter(s => ch.eq[s] && (ch.eq[s].dia || []).length < 2);
    if (socketSlots.length && (gemIdx >= 0 || (lv >= 25 && ch.gold >= 60000 && rng() < 0.22))) {
      let tierBon = 0;
      if (gemIdx >= 0) {
        const gName = cleanItemName(ch.inv[gemIdx].n);
        tierBon = gName.startsWith('高品質') ? 0.35 : gName.startsWith('品質') ? 0.18 : 0.05;
        removeItemFromInv(ch, gemIdx, 1);
      } else {
        ch.gold -= 15000;
      }
      const targetSlot = socketSlots[Math.floor(rng() * socketSlots.length)];
      const eq = ch.eq[targetSlot];
      eq.dia = eq.dia || [];
      const statPick = EXTRACT_GEM_STATS[Math.floor(rng() * EXTRACT_GEM_STATS.length)];
      const rGrade = rng();
      const grade = rGrade < Math.max(0.15, 0.7 - tierBon) ? 0 : rGrade < Math.max(0.55, 0.95 - tierBon * 0.5) ? 1 : 2;
      const [lo, hi] = statPick[2 + grade];
      const val = lo + Math.floor(rng() * (hi - lo + 1));
      eq.dia.push({ k: statPick[0], g: grade, v: val });
      if (grade === 2) {
        this._pushEvent(`【寶石鑲嵌】${ch.name} 為「${eq.n}」鑲嵌了暗金詞綴（${statPick[1]} +${val}）！`);
      }
    }

    // D. Uncurse >= safe+2 gear ONLY if player already looted 解除詛咒的卷軸 (never spend gold to buy it)
    for (const eq of Object.values(ch.eq || {})) {
      if (!eq || eq.bl !== '詛咒的') continue;
      const def = getItemDef(this.gd, eq.n);
      const safe = def?.type === '飾品' ? 0 : (+def?.safe || 0);
      if ((eq.en || 0) >= safe + 2) {
        const uIdx = ch.inv.findIndex(x => cleanItemName(x.n) === '解除詛咒的卷軸' && (x.cnt || 1) > 0);
        if (uIdx >= 0) {
          removeItemFromInv(ch, uIdx, 1);
          delete eq.bl;
          this._pushEvent(`【解除詛咒】${ch.name} 使用打到的解咒卷替 +${eq.en} ${eq.n} 解除詛咒！`);
        }
      }
    }
  }

  _buildMasteryNeedMap(ch) {
    const mstMap = ch.mastery || {};
    const skills = new Set(ch.skills || []);
    const needMap = new Map();
    for (const m of MASTERY_DEFS) {
      if (m.cls !== ch.cls && m.cls !== 'all') continue;
      if (m.minLv && (ch.level || 1) < m.minLv) continue;
      if (m.need) {
        const reqDef = MASTERY_DEFS.find(x => x.key === m.need);
        if (reqDef && (mstMap[m.need]?.lv || 0) < reqDef.cap) continue;
      }
      if (m.needSkill && !skills.has(m.needSkill)) continue;
      const st = mstMap[m.key];
      const mLv = st?.lv || 0;
      if (mLv >= m.cap) continue;
      if (m.acc && m.acc[mLv]) {
        for (const [mn, q] of m.acc[mLv]) {
          const left = Math.max(0, q - (st?.got?.[mn] || 0));
          if (left > 0) needMap.set(mn, (needMap.get(mn) || 0) + left);
        }
      }
      if (m.bkItems && m.bkItems[mLv]) {
        for (const [mn, q] of m.bkItems[mLv]) {
          if (q > 0) needMap.set(mn, (needMap.get(mn) || 0) + q);
        }
      }
    }
    if (needMap.size === 0) return needMap;
    const haveMap = new Map();
    for (const x of (ch.inv || [])) {
      if (!x || hasEquipUpgrades(x)) continue;
      const c = cleanItemName(x.n);
      if (needMap.has(c)) haveMap.set(c, (haveMap.get(c) || 0) + (x.cnt || 1));
    }
    for (const [mn, needTotal] of needMap) {
      const have = haveMap.get(mn) || 0;
      const rem = Math.max(0, needTotal - Math.max(0, have - 1));
      if (rem > 0) needMap.set(mn, rem);
      else needMap.delete(mn);
    }
    return needMap;
  }

  _getMasteryNeedCount(ch, cleanItem) {
    const mstMap = ch.mastery || {};
    const skills = new Set(ch.skills || []);
    let needTotal = 0;
    for (const m of MASTERY_DEFS) {
      if (m.cls !== ch.cls && m.cls !== 'all') continue;
      if (m.minLv && (ch.level || 1) < m.minLv) continue;
      if (m.need) {
        const reqDef = MASTERY_DEFS.find(x => x.key === m.need);
        if (reqDef && (mstMap[m.need]?.lv || 0) < reqDef.cap) continue;
      }
      if (m.needSkill && !skills.has(m.needSkill)) continue;
      const st = mstMap[m.key];
      const mLv = st?.lv || 0;
      if (mLv >= m.cap) continue;
      if (m.acc && m.acc[mLv]) {
        for (const [mn, q] of m.acc[mLv]) {
          if (mn === cleanItem) {
            needTotal += Math.max(0, q - (st?.got?.[mn] || 0));
          }
        }
      }
      if (m.bkItems && m.bkItems[mLv]) {
        for (const [mn, q] of m.bkItems[mLv]) {
          if (mn === cleanItem) needTotal += q;
        }
      }
    }
    if (needTotal <= 0) return 0;
    const have = (ch.inv || []).reduce((s, x) => (!hasEquipUpgrades(x) && cleanItemName(x.n) === cleanItem) ? s + (x.cnt || 1) : s, 0);
    return Math.max(0, needTotal - Math.max(0, have - 1));
  }

  _tryProgressMastery(bot, rng) {
    const ch = bot.char;
    if ((ch.level || 1) < 15) return;
    ch.mastVer = 28;
    ch.mastery = ch.mastery || {};
    const skills = new Set(ch.skills || []);
    const pers = ch.personality || 'balanced';
    const invCountUsable = (name) => ch.inv.reduce((s, x) => {
      if (!x || hasEquipUpgrades(x) || x.lock || cleanItemName(x.n) !== name) return s;
      const usable = (x.cnt || 1) - ((isEnhanceScroll(name) || isBlessPrefixScroll(name)) ? (x.sellCnt || 0) : 0);
      return s + Math.max(0, usable);
    }, 0);
    const invCountMastQuota = (name) => ch.inv.reduce((s, x) => {
      if (!x || hasEquipUpgrades(x) || x.lock || cleanItemName(x.n) !== name) return s;
      const usable = Math.max(0, (x.cnt || 1) - ((isEnhanceScroll(name) || isBlessPrefixScroll(name)) ? (x.sellCnt || 0) : 0));
      const decided = Math.min(usable, x.mDecided || 0);
      let feed = Math.min(decided, x.mFeed || 0);
      if (usable > decided) {
        const extra = usable - decided;
        feed += Math.floor(extra / 2) + ((extra % 2 === 1 && rng() < 0.5) ? 1 : 0);
        x.mDecided = usable;
        x.mFeed = feed;
      } else {
        x.mDecided = usable;
        x.mFeed = feed;
      }
      return s + Math.max(0, feed);
    }, 0);
    const consumeMastQuota = (name, need) => {
      let rem = need;
      for (let i = ch.inv.length - 1; i >= 0 && rem > 0; i--) {
        const x = ch.inv[i];
        if (!x || hasEquipUpgrades(x) || x.lock || cleanItemName(x.n) !== name) continue;
        const usable = Math.max(0, (x.cnt || 1) - ((isEnhanceScroll(name) || isBlessPrefixScroll(name)) ? (x.sellCnt || 0) : 0));
        const feedAvail = Math.min(usable, x.mFeed || 0);
        if (feedAvail <= 0) continue;
        const take = Math.min(rem, feedAvail);
        x.mFeed = Math.max(0, (x.mFeed || 0) - take);
        x.mDecided = Math.max(0, (x.mDecided || 0) - take);
        removeItemFromInv(ch, i, take, false);
        rem -= take;
      }
    };
    const consumeUsable = (name, need) => {
      let rem = need;
      for (let i = ch.inv.length - 1; i >= 0 && rem > 0; i--) {
        const x = ch.inv[i];
        if (!x || hasEquipUpgrades(x) || x.lock || cleanItemName(x.n) !== name) continue;
        const usable = (x.cnt || 1) - ((isEnhanceScroll(name) || isBlessPrefixScroll(name)) ? (x.sellCnt || 0) : 0);
        if (usable <= 0) continue;
        const take = Math.min(rem, usable);
        removeItemFromInv(ch, i, take, false);
        rem -= take;
      }
    };

    for (const m of MASTERY_DEFS) {
      if (m.cls !== ch.cls && m.cls !== 'all') continue;
      if (m.minLv && (ch.level || 1) < m.minLv) continue;
      if (m.need) {
        const reqDef = MASTERY_DEFS.find(x => x.key === m.need);
        if (reqDef && (ch.mastery[m.need]?.lv || 0) < reqDef.cap) continue;
      }
      if (m.needSkill && !skills.has(m.needSkill)) continue;

      const st = ch.mastery[m.key] || (ch.mastery[m.key] = {
        lv: 0,
        exp: 0,
        got: {},
        on: m.key === 'm_panacea',
        ab: pers === 'gambler' ? 'dmg' : pers === 'conservative' ? 'hit' : 'bal'
      });
      if (st.lv >= m.cap) continue;

      // 1. Feed materials for accumulation-based masteries (50% / 50% split: keep half for crafting & enhancing)
      let accFull = true;
      if (m.acc && m.acc[st.lv]) {
        for (const [mn, need] of m.acc[st.lv]) {
          const curGot = st.got[mn] || 0;
          if (curGot < need) {
            const quota = invCountMastQuota(mn);
            const feed = Math.min(need - curGot, quota);
            if (feed > 0) {
              consumeMastQuota(mn, feed);
              st.got[mn] = curGot + feed;
            }
          }
          if ((st.got[mn] || 0) < need) accFull = false;
        }
      } else if (m.kill && m.kill[st.lv]) {
        accFull = (st.exp || 0) >= m.kill[st.lv][0];
      }

      if (!accFull) continue;

      // 2. Check breakthrough gold + extra bkItems
      const bkCost = m.bk?.[st.lv] || 500000;
      if ((ch.gold || 0) < bkCost * 1.1) continue;
      const reqItems = m.bkItems?.[st.lv] || null;
      if (reqItems && !reqItems.every(([mn, q]) => invCountUsable(mn) >= q)) continue;
      if (rng() > 0.7) continue;

      if (reqItems) {
        for (const [mn, q] of reqItems) consumeUsable(mn, q);
      }
      ch.gold -= bkCost;
      st.lv += 1;
      st.exp = 0;
      st.got = {};
      st.on = true;
      this._pushEvent(`【精通突破】${ch.name} 成功突破「${m.n}」至 Lv.${st.lv}！`);
    }
  }

  _buildBotMarketShelfContext(ch) {
    const MARKET_GLOBAL_CAP = 1200;
    const MARKET_BOOK_RESERVE = Math.round(MARKET_GLOBAL_CAP * 0.10);
    const MARKET_MAX_NON_BOOK = MARKET_GLOBAL_CAP - MARKET_BOOK_RESERVE;
    const MARKET_MAT_SAME_ITEM_CAP = 5;
    const MARKET_BOOK_SAME_ITEM_CAP = 5;
    const MARKET_STAR_BOOK_SAME_ITEM_CAP = 6;
    const canUseMarket = (ch.level || 1) >= 45;
    const maxShelf = ch.personality === 'merchant' ? 15 : 10;
    let myOpenCount = 0;
    let nonBookOpenCount = 0;
    const sellerItemCount = new Map();
    const globalBookCount = new Map();
    const globalMatCount = new Map();
    const classifyMarketCat = (rawName) => {
      const cn = cleanItemName(rawName || '');
      const isM = isSellableMaterial(cn);
      const isB = !isM && !!extractSkillName(cn);
      return { isM, isB };
    };
    const bookShelfKeyOf = (rawName) => `${String(rawName || '').startsWith('★') ? '★' : ''}${cleanItemName(rawName || '')}`;
    if (canUseMarket) {
      for (const l of this.market.list) {
        if (l.status !== 'open' || !l.item) continue;
        const { isM, isB } = classifyMarketCat(l.item.n);
        if (!isB) nonBookOpenCount++;
        if (isM) {
          const matCn = cleanItemName(l.item.n);
          globalMatCount.set(matCn, (globalMatCount.get(matCn) || 0) + 1);
        } else if (isB) {
          const bkKey = bookShelfKeyOf(l.item.n);
          globalBookCount.set(bkKey, (globalBookCount.get(bkKey) || 0) + 1);
        }
        if (l.sellerName !== ch.name) continue;
        myOpenCount++;
        const k = `${cleanItemName(l.item.n)}#${hasEquipUpgrades(l.item) ? (l.item.en || 0) : 0}`;
        sellerItemCount.set(k, (sellerItemCount.get(k) || 0) + 1);
      }
    }
    let listedNow = 0;
    const itemKeyOf = (it) => `${cleanItemName(it.n)}#${hasEquipUpgrades(it) ? (it.en || 0) : 0}`;
    const canListKey = (it) => {
      const k = itemKeyOf(it);
      const clean = cleanItemName(it.n);
      const maxSame = (hasEquipUpgrades(it) || String(it.n).startsWith('★') || (ch.personality === 'merchant' && isEnhanceScroll(clean))) ? 2 : 1;
      return (sellerItemCount.get(k) || 0) < maxSame;
    };
    const hasShelfSpace = () => canUseMarket && (myOpenCount + listedNow < maxShelf) && this.market.list.length < MARKET_GLOBAL_CAP;
    const canAcceptMarketCat = (rawName) => {
      if (!hasShelfSpace()) return false;
      const { isM, isB } = classifyMarketCat(rawName);
      if (isM) {
        const clean = cleanItemName(rawName);
        if ((globalMatCount.get(clean) || 0) >= MARKET_MAT_SAME_ITEM_CAP) return false;
        return nonBookOpenCount < MARKET_MAX_NON_BOOK;
      }
      if (isB) {
        const bkKey = bookShelfKeyOf(rawName);
        const cap = String(rawName || '').startsWith('★') ? MARKET_STAR_BOOK_SAME_ITEM_CAP : MARKET_BOOK_SAME_ITEM_CAP;
        return (globalBookCount.get(bkKey) || 0) < cap;
      }
      return nonBookOpenCount < MARKET_MAX_NON_BOOK;
    };
    const markListedKey = (it) => {
      const k = itemKeyOf(it);
      sellerItemCount.set(k, (sellerItemCount.get(k) || 0) + 1);
      listedNow++;
      const { isM, isB } = classifyMarketCat(it.n);
      if (!isB) nonBookOpenCount++;
      if (isM) {
        const matCn = cleanItemName(it.n);
        globalMatCount.set(matCn, (globalMatCount.get(matCn) || 0) + 1);
      } else if (isB) {
        const bkKey = bookShelfKeyOf(it.n);
        globalBookCount.set(bkKey, (globalBookCount.get(bkKey) || 0) + 1);
      }
    };
    return {
      canUseMarket,
      canListKey,
      canAcceptMarketCat,
      markListedKey,
      hasShelfSpace,
      getListedNow: () => listedNow
    };
  }

  _getMaterialListingPlan(ch, clean, cnt, masteryNeedQty = 0) {
    return computeMaterialListingPlan(ch, clean, cnt, masteryNeedQty);
  }

  _manageBotInventoryAndGear(bot, rng, addTraceNote = null) {
    const ch = bot.char;
    const enhMul = this.cfg.multipliers.enhance_mul ?? 1;
    if (!ch.inv) ch.inv = [];

    // 0a. Allocate Panaceas & Scrolls: Panaceas split 60/40; Scrolls keep dynamically by enhance/prefix/mastery need
    for (const it of ch.inv) {
      if (!it) continue;
      const clean = cleanItemName(it.n);
      const isEnh = isEnhanceScroll(clean);
      const isBlessPre = isBlessPrefixScroll(clean);
      const isPana = isPanaceaItem(clean);
      if (!isPana && !isEnh && !isBlessPre) continue;
      const cnt = Math.max(1, it.cnt || 1);
      if (isEnh || isBlessPre) {
        const maxKeep = getScrollMaxKeep(this.gd, ch, clean);
        it.decidedCnt = cnt;
        it.sellCnt = Math.max(0, cnt - maxKeep);
      } else {
        const decided = Math.min(cnt, it.decidedCnt || 0);
        let sellCnt = Math.min(decided, it.sellCnt || 0);
        if (cnt > decided) {
          for (let u = decided; u < cnt; u++) {
            if (rng() < 0.6) sellCnt++;
          }
          it.decidedCnt = cnt;
        }
        it.sellCnt = sellCnt;
      }
    }

    // 0a-bis. Raw materials exceeding reserve have a 50% chance to list directly before refining/crafting
    const marketCtx = this._buildBotMarketShelfContext(ch);
    if (marketCtx.canUseMarket) {
      const preMasteryNeedMap = this._buildMasteryNeedMap(ch);
      for (let i = ch.inv.length - 1; i >= 0; i--) {
        if (!marketCtx.hasShelfSpace()) break;
        const it = ch.inv[i];
        if (!it) continue;
        const clean = cleanItemName(it.n);
        if (!isRawMaterial(this.gd, clean)) continue;
        const def = getItemDef(this.gd, it.n);
        if (/無法交易|無法上架/.test((def?.desc || []).join(''))) continue;
        if (!marketCtx.canAcceptMarketCat(it.n) || !marketCtx.canListKey(it)) continue;
        const plan = this._getMaterialListingPlan(ch, clean, it.cnt || 1, preMasteryNeedMap.get(clean) || 0);
        if (plan.surplusMat >= plan.minBatch && rng() < 0.50) {
          const batchCnt = Math.min(plan.surplusMat, plan.maxPack);
          marketCtx.markListedKey(it);
          this._createMarketListing(bot, i, batchCnt, rng);
        }
      }
    }

    // 0b. Attempt crafting / trial equipment from accumulated materials
    this._tryCraftOrTrialGear(bot, rng);
    // 0c. Skills, Polymorph, Gem Socketing & Uncurse high-enhance gear
    this._tryUpgradeGearSystems(bot, rng);
    // 0c2. Mastery contribution (materials/scrolls respecting 60% sell reserve) & Breakthrough
    this._tryProgressMastery(bot, rng);

    // Craft 3 usable 純白的萬能藥 into a preferred 萬能藥 when below Panacea cap (prioritize keeping 純白的萬能藥 for Lv.45+ 萬能藥精通 up to Lv.5)
    ch.pana = ch.pana || {};
    const panaCap = getPanaceaCap(ch);
    const panaMasteryNeed = (ch.level || 1) >= 45 ? Math.max(0, 5 - ((ch.mastery?.m_panacea?.lv) || 0)) : 0;
    let totalPanaUsed = Object.values(ch.pana).reduce((a, b) => a + b, 0);
    if (totalPanaUsed < panaCap) {
      const pureIdx = ch.inv.findIndex(x => cleanItemName(x.n) === '純白的萬能藥' && ((x.cnt || 1) - (x.sellCnt || 0)) >= panaMasteryNeed + 3);
      if (pureIdx >= 0) {
        const prefs = PANACEA_PREF[ch.cls] || ['str', 'con', 'dex'];
        const pickStat = prefs.find(s => ((ch.pana[s] || 0) + (ch.attr?.[s] || 8)) < 60) || prefs[0];
        removeItemFromInv(ch, pureIdx, 3, false);
        addItemToInv(this.gd, ch, `萬能藥(${pickStat.toUpperCase()})`, 1);
        const added = ch.inv.find(x => cleanItemName(x.n) === `萬能藥(${pickStat.toUpperCase()})`);
        if (added) {
          added.decidedCnt = Math.max(1, added.cnt || 1);
        }
      }
    }

    // Open Pirate Chests (海賊寶箱) automatically (exact client _boxTable odds)
    if (ch.personality !== 'merchant') {
      const chestTotalW = PIRATE_CHEST_TABLE.reduce((s, r) => s + r[2], 0);
      for (let ci = ch.inv.length - 1; ci >= 0; ci--) {
        const cItem = ch.inv[ci];
        if (!cItem || cleanItemName(cItem.n) !== '海賊寶箱') continue;
        const opens = Math.min(5, cItem.cnt || 1);
        for (let k = 0; k < opens; k++) {
          removeItemFromInv(ch, ci, 1, false);
          let rr = rng() * chestTotalW;
          let picked = PIRATE_CHEST_TABLE[0];
          for (const row of PIRATE_CHEST_TABLE) {
            rr -= row[2];
            if (rr <= 0) { picked = row; break; }
          }
          const [pName, pCnt] = picked;
          addItemToInv(this.gd, ch, pName, pCnt);
          if (pName === '德雷克的戒指' || /龍鱗$|BOSS結晶|曼波/.test(pName)) {
            this._pushEvent(`【海賊寶箱】${ch.name} 開啟海賊寶箱獲得「${pName}${pCnt > 1 ? '×' + pCnt : ''}」！`);
          }
          if (!ch.inv[ci] || cleanItemName(ch.inv[ci].n) !== '海賊寶箱') break;
        }
      }
    }

    // 0. Auto-use non-sell-reserved Panaceas (萬能藥), up to getPanaceaCap(ch) (20 + 萬能藥精通 lv, max 25; stat cap 60 for STR/INT/WIS/CHA)
    for (let i = ch.inv.length - 1; i >= 0; i--) {
      const it = ch.inv[i];
      if (!it) continue;
      const pm = /^萬能藥\((STR|DEX|CON|INT|WIS|CHA)\)$/.exec(cleanItemName(it.n));
      if (!pm) continue;
      const st = pm[1].toLowerCase();
      const prefs = PANACEA_PREF[ch.cls] || ['str', 'con', 'dex'];
      if (!prefs.includes(st)) continue;

      totalPanaUsed = Object.values(ch.pana).reduce((a, b) => a + b, 0);
      if (totalPanaUsed >= panaCap) break;

      const curStatTotal = (ch.attr?.[st] || 8) + (ch.pana[st] || 0);
      if (st !== 'con' && st !== 'dex' && curStatTotal >= 60) continue;

      let usable = (it.cnt || 1) - (it.sellCnt || 0);
      while (usable > 0 && totalPanaUsed < panaCap) {
        const curTot = (ch.attr?.[st] || 8) + (ch.pana[st] || 0);
        if (st !== 'con' && st !== 'dex' && curTot >= 60) break;
        removeItemFromInv(ch, i, 1, false);
        ch.pana[st] = (ch.pana[st] || 0) + 1;
        totalPanaUsed += 1;
        usable -= 1;
        recalcCharStats(this.gd, ch);
        this._pushEvent(`【萬能藥】${ch.name} 服用了 ${it.n}，${STAT_ZH[st]}永久 +1（累計 ${totalPanaUsed}/${panaCap} 瓶）！`);
        if (!ch.inv[i] || cleanItemName(ch.inv[i].n) !== cleanItemName(it.n)) break;
      }
    }

    // 1. Learn eligible skill books & auto-equip higher scoring items
    const equipBestFromInv = () => {
      for (let i = ch.inv.length - 1; i >= 0; i--) {
        const it = ch.inv[i];
        if (!it || (it.bl === '詛咒的' && !isCursedMiracleGear(this.gd, it))) continue;
        const slot = getEquipSlot(this.gd, it.n);
        if (!slot) continue;
        let targetSlot = slot;
        if (slot === 'ring') {
          const s1 = ch.eq.ring1 ? scoreItemForChar(this.gd, ch, ch.eq.ring1) : -1;
          const s2 = ch.eq.ring2 ? scoreItemForChar(this.gd, ch, ch.eq.ring2) : -1;
          targetSlot = s1 <= s2 ? 'ring1' : 'ring2';
        }
        const curEq = ch.eq[targetSlot];
        // Cursed gear cannot be unequipped directly unless uncursed or blown up
        if (curEq && curEq.bl === '詛咒的') continue;
        const newScore = scoreItemForChar(this.gd, ch, it);
        const curScore = curEq ? scoreItemForChar(this.gd, ch, curEq) : 0;
        if (newScore > curScore) {
          // Equip upgrade & put old piece in inv (keeping en/bl/an/at/dia)
          const equipped = Object.assign({}, it);
          delete equipped.cnt;
          removeItemFromInv(ch, i, 1);
          if (curEq) {
            addItemToInv(this.gd, ch, curEq.n, 1, extractItemExtras(curEq));
          }
          ch.eq[targetSlot] = equipped;
          if (addTraceNote) addTraceNote(ch.name, `換裝${equipped.en > 0 ? `+${equipped.en}` : ''}${equipped.n}`);
        }
      }
    };

    for (let i = ch.inv.length - 1; i >= 0; i--) {
      const it = ch.inv[i];
      if (!it) continue;
      const skName = extractSkillName(it.n);
      if (skName) {
        const skId = 'sk_' + skName;
        const skDef = this.gd.skills.find(s => s.id === skId || s.n === skName);
        if (skDef && skDef.req && skDef.req[ch.cls] != null && ch.level >= skDef.req[ch.cls]) {
          if (!ch.skills.includes(skDef.id)) {
            ch.skills.push(skDef.id);
            removeItemFromInv(ch, i, 1);
            if (addTraceNote) addTraceNote(ch.name, `學會${skDef.n}`);
          }
        }
      }
    }
    equipBestFromInv();

    // 2. Enhancement, Blessed Scrolls (+1~+3 & prefix rolling), and Cursed Gear Break/Keep Rule
    const rollPrefix = (eq) => rollEquipPrefix(eq, rng);

    let gearBroke = false;
    const tryEnhance = (slotKey, normalScroll) => {
      const eq = ch.eq[slotKey];
      if (!eq) return;
      const def = getItemDef(this.gd, eq.n);
      if (!def || def.noEnh) return;
      const cleanEqName = cleanItemName(eq.n);
      const isAncientArm = /^古代.+臂甲$/.test(cleanEqName);
      const safe = (isAncientArm || def.type === '飾品') ? 0 : (+def.safe || 0);
      const curEn = eq.en || 0;
      const actualScroll = isAncientArm ? '臂甲強化卷軸' : normalScroll;
      const blessedScroll = (isAncientArm || def.type === '飾品')
        ? null
        : (actualScroll === '對武器施法的卷軸' ? '祝福的 對武器施法的卷軸' : '祝福的 對盔甲施法的卷軸');
      const canBuyNpcScroll = (ch.level || 1) < 45 && (actualScroll === '對武器施法的卷軸' || actualScroll === '對盔甲施法的卷軸');
      const npcScrollCost = actualScroll === '對武器施法的卷軸' ? 100000 : 50000;

      // Rule 4: Cursed equipment -> use normal weapon/armor/acc scroll to blow it up, UNLESS en > safe + 3 (keep it!)
      if (eq.bl === '詛咒的') {
        if (curEn > safe + 3) {
          // Exceeded safe + 3 -> keep! Do not risk breaking it
          return;
        }
        const sIdx = ch.inv.findIndex(x => cleanItemName(x.n) === actualScroll && ((x.cnt || 1) - (x.sellCnt || 0)) > 0);
        if (sIdx >= 0) {
          removeItemFromInv(ch, sIdx, 1, false);
        } else if (canBuyNpcScroll && ch.gold >= npcScrollCost * 1.5) {
          ch.gold -= npcScrollCost;
        } else {
          return;
        }
        const prob = calcEnhanceProb(this.gd, eq.n, curEn, false, enhMul);
        if (!prob) return;
        if (rng() < prob[0]) {
          eq.en = curEn + 1;
          if (eq.en > safe + 3) {
            this._pushEvent(`【詛咒神裝保留】${ch.name} 硬點詛咒「${eq.n}」衝破至 +${eq.en}（超過安定+3，決定保留）！`);
          }
        } else if (isAncientArm && curEn <= 3) {
          eq.en = Math.max(0, curEn - 1);
        } else if (curEn >= safe) {
          this._pushEvent(`【詛咒爆裂】${ch.name} 故意用卷軸點爆了詛咒的 +${curEn} ${eq.n}`);
          delete ch.eq[slotKey];
          gearBroke = true;
        }
        return;
      }

      // Prefix-blessing scroll rolling (只有 Lv.53+ 賭徒衝到 3 字首，其餘與 Lv.53 前最多洗到 1 字首)
      const prefixCap = getDesiredPrefixCap(ch);
      if (def.type !== '飾品') {
        const blessPrefixName = slotKey === 'wpn' ? '賦予武器祝福卷軸' : '賦予盔甲祝福卷軸';
        const powIdx = ch.inv.findIndex(x => cleanItemName(x.n) === blessPrefixName && ((x.cnt || 1) - (x.sellCnt || 0)) > 0);
        if (powIdx >= 0 && curEn <= safe + 2 && eq.bl !== '詛咒的' && getPrefixCount(eq) < prefixCap && rng() < 0.40) {
          removeItemFromInv(ch, powIdx, 1, false);
          const res = rollPrefix(eq);
          if (res && res.val === '詛咒的') {
            this._pushEvent(`【洗字首詛咒】${ch.name} 幫 +${curEn} ${eq.n} 使用「${blessPrefixName}」不幸變成「詛咒的」！（安定+3內將嘗試硬衝）`);
          } else if (res && res.val === '祝福的') {
            this._pushEvent(`【祝武防洗字首】${ch.name} 幫 +${curEn} ${eq.n} 使用「${blessPrefixName}」洗出了「祝福的」字首！`);
          }
          if (eq.bl === '詛咒的') return;
        }
      }

      const tier = getGearTier(this.gd, eq.n);
      const maxDesired = isAncientArm
        ? (ch.personality === 'gambler' ? 9 : ch.personality === 'conservative' ? 3 : 7)
        : ((ch.personality === 'gambler' && def.type === '防具')
          ? (tier === 'low' ? safe : safe + 1)
          : getGearMaxEnhance(this.gd, eq.n, ch.personality, safe));
      if (curEn >= maxDesired) return;

      // Safe-zone fill: < Lv.45 may buy 對武器/盔甲施法的卷軸 from NPC shop when bag lacks it; Lv.45+ strictly uses bag/Exchange scrolls
      if (curEn < safe) {
        let didFill = false;
        let guard = 0;
        while ((eq.en || 0) < safe && guard++ < 12) {
          const sIdxSafe = ch.inv.findIndex(x => cleanItemName(x.n) === actualScroll && ((x.cnt || 1) - (x.sellCnt || 0)) > 0);
          if (sIdxSafe >= 0) {
            removeItemFromInv(ch, sIdxSafe, 1, false);
          } else if (canBuyNpcScroll && ch.gold >= npcScrollCost) {
            ch.gold -= npcScrollCost;
          } else {
            break;
          }
          eq.en = (eq.en || 0) + 1;
          didFill = true;
        }
        if (didFill || (eq.en || 0) < safe) return;
      }

      // Over-safe single-step risk per tick (mid/high gear only; never waste blessed scrolls on low-tier gear, ancient armguards, or accessories)
      if (tier === 'low') return;
      const bIdx = blessedScroll ? ch.inv.findIndex(x => cleanItemName(x.n) === blessedScroll && ((x.cnt || 1) - (x.sellCnt || 0)) > 0) : -1;
      if (bIdx >= 0) {
        removeItemFromInv(ch, bIdx, 1, false);
        const prob = calcEnhanceProb(this.gd, eq.n, curEn, true, enhMul);
        if (!prob) return;
        if (rng() < prob[0]) {
          const step = curEn <= 2 ? 1 + Math.floor(rng() * 3) : Math.min(3, 1 + Math.floor(rng() * 2));
          eq.en = Math.min(100, curEn + step);
          if (eq.en >= safe + 2) {
            this._pushEvent(`【祝武防強化】${ch.name} 用祝福卷軸把 ${eq.n} 衝到了 +${eq.en}！`);
          }
        } else if (curEn >= safe) {
          if (curEn > safe + 1) {
            this._pushEvent(`【衝裝爆裂】${ch.name} 的 +${curEn} ${eq.n} 祝福強化失敗碎裂了`);
          }
          delete ch.eq[slotKey];
          gearBroke = true;
        }
        return;
      }

      const sIdx = ch.inv.findIndex(x => cleanItemName(x.n) === actualScroll && ((x.cnt || 1) - (x.sellCnt || 0)) > 0);
      if (sIdx < 0 && !(canBuyNpcScroll && ch.gold >= npcScrollCost * 2)) return;
      const prob = calcEnhanceProb(this.gd, eq.n, curEn, false, enhMul);
      if (!prob) return;

      if (sIdx >= 0) removeItemFromInv(ch, sIdx, 1, false);
      else ch.gold -= npcScrollCost;

      if (rng() < prob[0]) {
        eq.en = curEn + 1;
        if (isAncientArm && eq.en >= 5) {
          this._pushEvent(`【古代臂甲強化】${ch.name} 把 ${eq.n} 強化到了 +${eq.en}！`);
        } else if (eq.en >= safe + 2) {
          this._pushEvent(`【強化成功】${ch.name} 把 ${eq.n} 衝到了 +${eq.en}！`);
        }
      } else if (isAncientArm && curEn <= 3) {
        eq.en = Math.max(0, curEn - 1);
      } else if (curEn >= safe) {
        // Destroyed! Replaces from inventory if spare exists (< Lv.45 else empty; Lv.45+ else Exchange)
        if (curEn > safe + 1) {
          this._pushEvent(`【衝裝爆裂】${ch.name} 的 +${curEn} ${eq.n} 強化失敗碎裂了`);
        }
        delete ch.eq[slotKey];
        gearBroke = true;
      }
    };

    // Prioritize cursed slots within <= safe + 3 so bots blow them up (skip > safe + 3 kept ones; +4+ kept for accessories)
    const cursedSlot = ['wpn', 'armor', 'helm', 'cloak', 'shield', 'glove', 'boots', 'shirt', 'neck', 'belt', 'ring1', 'ring2'].find(s => {
      const eq = ch.eq[s];
      if (!eq || eq.bl !== '詛咒的') return false;
      const def = getItemDef(this.gd, eq.n);
      if (!def || def.noEnh) return false;
      const safe = def.type === '飾品' ? 0 : (+def.safe || 0);
      return (eq.en || 0) <= safe + 3;
    });
    if (cursedSlot) {
      const cursedScroll = cursedSlot === 'wpn'
        ? '對武器施法的卷軸'
        : (/^(neck|belt|ring1|ring2)$/.test(cursedSlot) ? '對飾品施法的卷軸' : '對盔甲施法的卷軸');
      tryEnhance(cursedSlot, cursedScroll);
    } else {
      // Weapon: 100% check every tick (per personality)
      tryEnhance('wpn', '對武器施法的卷軸');
      // Armor: 100% draw 1 equipped slot every tick (per personality)
      const armSlots = ['armor', 'helm', 'cloak', 'shield', 'glove', 'boots', 'shirt'].filter(s => ch.eq[s]);
      if (armSlots.length) {
        const picked = armSlots[Math.floor(rng() * armSlots.length)];
        tryEnhance(picked, '對盔甲施法的卷軸');
      }
      // Accessory: 20% chance per tick to draw 1 equipped accessory slot (per personality)
      if (rng() < 0.20) {
        const enhAccSlots = ['neck', 'belt', 'ring1', 'ring2'].filter(s => ch.eq[s]);
        if (enhAccSlots.length) {
          const pickedAcc = enhAccSlots[Math.floor(rng() * enhAccSlots.length)];
          tryEnhance(pickedAcc, '對飾品施法的卷軸');
        }
      }
      // Accessory prefix-blessing scroll (Lv.53+ 賭徒目標 3 字首，其餘最多洗到 1 字首)
      const accIdx = ch.inv.findIndex(x => cleanItemName(x.n) === '賦予飾品祝福卷軸' && ((x.cnt || 1) - (x.sellCnt || 0)) > 0);
      if (accIdx >= 0 && rng() < 0.40) {
        const accPrefixCap = getDesiredPrefixCap(ch);
        const accSlots = ['neck', 'belt', 'ring1', 'ring2'].filter(s => {
          const eq = ch.eq[s];
          return eq && eq.bl !== '詛咒的' && (eq.en || 0) <= 2 && getPrefixCount(eq) < accPrefixCap;
        });
        if (accSlots.length) {
          const accSlot = accSlots[Math.floor(rng() * accSlots.length)];
          const eq = ch.eq[accSlot];
          removeItemFromInv(ch, accIdx, 1, false);
          const res = rollPrefix(eq);
          if (res && res.val === '詛咒的') {
            this._pushEvent(`【洗字首詛咒】${ch.name} 幫 ${eq.n} 使用「賦予飾品祝福卷軸」不幸變成「詛咒的」！`);
          } else if (res && res.val === '祝福的') {
            this._pushEvent(`【飾品洗字首】${ch.name} 幫 ${eq.n} 使用「賦予飾品祝福卷軸」洗出了「祝福的」字首！`);
          }
        }
      }
    }
    if (gearBroke) {
      equipBestFromInv();
    }

    // Sell all non-equipped bag equipment whose exact series exceeds 10 on Exchange (all bots including merchants & gamblers)
    this._liquidateOversuppliedBagEquip(ch);

    // 2a-bis. Upgrade superior-base spare weapon in inventory so bots transition off low-tier +9 bases (e.g. +9 黑暗十字弓 -> 十字弓/獵人之弓/幽暗/沙哈)
    this._tryUpgradeSuperiorSpareWpn(bot, rng);

    // 2b. Merchant / Gambler / Balanced gamble-enhance worthy spare +0 gear for Exchange resale
    this._tryGambleResellSpareGear(bot, rng);

    // Re-liquidate in case weapon swap returned an oversupplied old weapon into the bag
    this._liquidateOversuppliedBagEquip(ch);

    // 3. List eligible items on the Exchange (Lv.45+; Merchant 15 slots / others 10 slots; 1200 global cap w/ 10% skill books reserved & max 5 open listings per material)
    const { canUseMarket, canListKey, canAcceptMarketCat, markListedKey, hasShelfSpace, getListedNow } = marketCtx;
    const masteryNeedMap = this._buildMasteryNeedMap(ch);
    const getMastNeed = (c) => masteryNeedMap.get(c) || 0;

    // Pass 1: priority listing for enhanced/★ gear, Panaceas, and Enhance Scrolls so junk never crowds them out
    if (canUseMarket) {
      for (let i = ch.inv.length - 1; i >= 0; i--) {
        if (!hasShelfSpace()) break;
        const it = ch.inv[i];
        if (!it) continue;
        if (this._isEquipOversupplied(it)) continue;
        const def = getItemDef(this.gd, it.n);
        const clean = cleanItemName(it.n);
        if (clean === '藍鑽' || clean === '祝福粉末' || clean === '精靈粉末' || /無法交易|無法上架/.test((def?.desc || []).join(''))) continue;
        if (!canAcceptMarketCat(it.n)) continue;
        if (isPanaceaItem(clean)) {
          const allCapDone = totalPanaUsed >= panaCap && (clean !== '純白的萬能藥' || panaMasteryNeed === 0);
          const sellQuota = allCapDone ? (it.cnt || 1) : (it.sellCnt || 0);
          if (sellQuota > 0 && canListKey(it)) {
            const batchCnt = Math.min(sellQuota, clean === '純白的萬能藥' ? 3 : 1);
            markListedKey(it);
            this._createMarketListing(bot, i, batchCnt, rng, sellQuota > 0);
          }
          continue;
        }
        if (isEnhanceScroll(clean) || isBlessPrefixScroll(clean)) {
          const avail = it.sellCnt || 0;
          if (avail > 0 && canListKey(it)) {
            const maxBatch = isBlessPrefixScroll(clean) ? 3 : (/祝福的/.test(clean) ? 5 : 200);
            const batchCnt = Math.min(avail, maxBatch);
            markListedKey(it);
            this._createMarketListing(bot, i, batchCnt, rng, true);
          }
          continue;
        }
        if (/^高?品質(鑽石|紅寶石|藍寶石|綠寶石)$/.test(clean)) {
          const plan = this._getMaterialListingPlan(ch, clean, it.cnt || 1, getMastNeed(clean));
          if (plan.surplusMat >= plan.minBatch && canListKey(it) && rng() < (ch.basicMatFarmer ? 0.92 : 0.80)) {
            const batchCnt = Math.min(plan.surplusMat, plan.maxPack);
            markListedKey(it);
            this._createMarketListing(bot, i, batchCnt, rng);
          }
          continue;
        }
        const isGear = !!(def && ['武器', '防具', '飾品'].includes(def.type));
        const eqSafe = def?.type === '飾品' ? 0 : (+def?.safe || 0);
        const isHalfEnhanced = isGear && !def?.noEnh && eqSafe > 0 && (it.en || 0) > 0 && (it.en || 0) < eqSafe;
        const isUnfinishedCursed = isGear && !def?.noEnh && it.bl === '詛咒的' && !isCursedMiracleGear(this.gd, it);
        const clsZh = (this.gd.classes[ch.cls] || {}).n;
        const allowedCls = String(def?.cls || '全職業');
        const isWrongClassCraft = isGear && (def?.sell || 0) >= 2000 && allowedCls !== '全職業' && !allowedCls.split('／').includes(clsZh)
          && !(ch.cls === 'dark' && /^(黑暗十字弓|黑暗鋼爪|黑暗雙刀)$/.test(clean));
        if (!isHalfEnhanced && !isUnfinishedCursed && (hasEquipUpgrades(it) || String(it.n).startsWith('★') || isWrongClassCraft) && canListKey(it)) {
          const isBookP1 = !!extractSkillName(clean);
          const batchCnt = (isGear || isBookP1) ? 1 : Math.min(it.cnt || 1, 5);
          markListedKey(it);
          this._createMarketListing(bot, i, batchCnt, rng);
        }
      }
    }

    const seenBookCount = new Map();

    for (let i = ch.inv.length - 1; i >= 0; i--) {
      const it = ch.inv[i];
      if (!it) continue;

      const def = getItemDef(this.gd, it.n);
      const clean = cleanItemName(it.n);
      if (clean === '精靈粉末') {
        const sellGold = Math.max(1, (def && def.sell && def.sell < 1000000) ? def.sell : 1) * Math.max(1, it.cnt || 1);
        ch.gold += sellGold;
        ch.inv.splice(i, 1);
        continue;
      }
      if (clean === '藍鑽' || clean === '祝福粉末' || /無法交易|無法上架/.test((def?.desc || []).join(''))) continue;

      const canListThis = canAcceptMarketCat(it.n);

      // Keep usable consumables (potions/arrows) or trim overflow directly to NPC; never list NPC goods or junk on Exchange; never sell raw materials to NPC
      const isNpcUnmodified = isNpcShopBaseItem(this.gd, clean) && !hasEquipUpgrades(it);
      if (isNpcUnmodified || isNearlyFreeOrJunk(this.gd, it)) {
        if (isUsefulConsumable(clean)) {
          const reserve = /箭/.test(clean) ? 500 : clean === '紅色藥水' ? 100 : 12;
          if ((it.cnt || 1) > reserve * 2) {
            const trim = (it.cnt || 1) - reserve;
            ch.gold += Math.min(200, (def?.sell && def.sell < 100000) ? def.sell : 2) * trim;
            removeItemFromInv(ch, i, trim);
          }
        } else if (!isSellableMaterial(clean) && !def?.noSell && !isAnyScroll(clean) && (ch.inv.length > 36 || (it.cnt || 1) >= 20 || !isNpcShopBaseItem(this.gd, clean))) {
          const sellGold = Math.max(1, (def?.sell && def.sell < 1000000) ? def.sell : 5) * (it.cnt || 1);
          ch.gold += sellGold;
          ch.inv.splice(i, 1);
        }
        continue;
      }

      if (isPanaceaItem(clean) || isEnhanceScroll(clean) || isBlessPrefixScroll(clean)) {
        continue;
      }

      // Check if an unmodified gear piece or material is needed by bot's active Mastery (reserve before listing/NPC)
      const masteryNeedQty = (!hasEquipUpgrades(it)) ? getMastNeed(clean) : 0;

      // Materials / gems / scales / essences / trial drops -> reserve pending class trial/mastery items & small craft reserve, list surplus
      const isMat = isSellableMaterial(clean);
      if (isMat) {
        const plan = this._getMaterialListingPlan(ch, clean, it.cnt || 1, masteryNeedQty);
        if (plan.surplusMat >= plan.minBatch && canListThis && canListKey(it) && rng() < (ch.basicMatFarmer ? 0.92 : 0.70)) {
          const batchCnt = Math.min(plan.surplusMat, plan.maxPack);
          markListedKey(it);
          this._createMarketListing(bot, i, batchCnt, rng);
          continue;
        }
        continue;
      }

      // Skill books, special scrolls, and non-NPC/upgraded weapons, armors, accessories can be listed on Exchange (Lv.45+)
      const isBook = !!extractSkillName(clean);
      const isGear = !!(def && ['武器', '防具', '飾品'].includes(def.type));
      const isScrollOrProp = !!(def && ['scroll', '道具', '藥水'].includes(def.type)) || /卷軸/.test(clean);

      // Trim non-★ skill book stacks > 2 AND liquidate common excess non-★ skill books when bag > 56
      if (isBook && !String(it.n).startsWith('★') && !def?.noSell) {
        const unitSell = Math.max(10, (def && def.sell && def.sell < 1000000) ? def.sell : 200);
        const prevSeen = seenBookCount.get(clean) || 0;
        const curCnt = it.cnt || 1;
        seenBookCount.set(clean, prevSeen + curCnt);
        if (prevSeen >= 2) {
          ch.gold += unitSell * curCnt;
          ch.inv.splice(i, 1);
          continue;
        }
        const allowTotal = Math.max(0, 2 - prevSeen);
        if (curCnt > allowTotal) {
          const trimCnt = curCnt - allowTotal;
          ch.gold += unitSell * trimCnt;
          removeItemFromInv(ch, i, trimCnt);
        }
        if (ch.inv.length > 56 && !canListThis && (!def.sell || def.sell < 50000)) {
          const leftCnt = it.cnt || 1;
          ch.gold += unitSell * leftCnt;
          ch.inv.splice(i, 1);
          continue;
        }
      }

      // Cheap unmodified basic gear (<=200 sell value, not noSell event/set gear & not needed for mastery) goes straight to NPC instead of clogging Exchange/bag
      const upgradeTargetMap = { '精靈皮盔': '艾爾穆的祝福', '木盾': '精靈盾牌' };
      const upgradeTargetName = upgradeTargetMap[clean];
      const keepCraftUpgradeBase = !!(upgradeTargetName
        && (clean !== '精靈皮盔' || ch.cls === 'elf' || (ch.level || 1) >= 45)
        && !this._isEquipOversupplied({ n: upgradeTargetName, en: 0 })
        && !ch.inv.some((x, xi) => xi > i && cleanItemName(x?.n) === clean));
      if (isGear && !it.n.startsWith('★') && !hasEquipUpgrades(it) && masteryNeedQty === 0 && !keepCraftUpgradeBase && !def?.noSell && (def.sell || 0) <= 200) {
        ch.gold += Math.max(1, def.sell || 10);
        removeItemFromInv(ch, i, 1);
        continue;
      }

      // Protect a few high-value +0 white gears for gamble-resale & hold half-enhanced gears (< safe) until filled
      const eqSafe = def?.type === '飾品' ? 0 : (+def?.safe || 0);
      const isHalfEnhanced = isGear && !def?.noEnh && eqSafe > 0 && (it.en || 0) > 0 && (it.en || 0) < eqSafe;
      const curEqWpnBase = ch.eq?.wpn ? scoreItemForChar(this.gd, ch, { n: ch.eq.wpn.n, en: 0 }) : 0;
      const curEqWpnTotal = ch.eq?.wpn ? scoreItemForChar(this.gd, ch, ch.eq.wpn) : 0;
      const isSuperiorSpareWpn = isGear && def?.type === '武器' && !def?.noEnh && it.bl !== '詛咒的'
        && scoreItemForChar(this.gd, ch, { n: clean, en: 0 }) >= curEqWpnBase + 6
        && scoreItemForChar(this.gd, ch, it) <= curEqWpnTotal;
      const isDarkKupuBase = (ch.cls === 'dark' || ch.cls === 'elf') && !hasEquipUpgrades(it) && !String(it.n).startsWith('★')
        && (ch.cls === 'elf' ? clean === '黑暗十字弓' : /^(黑暗十字弓|黑暗鋼爪|黑暗雙刀)$/.test(clean))
        && (ch.level || 1) >= 35;
      const isGambleResalePers = ch.personality === 'merchant' || ch.personality === 'gambler' || ch.personality === 'balanced';
      const candGearTier = getGearTier(this.gd, clean);
      const keepForGamble = isSuperiorSpareWpn || isDarkKupuBase || (candGearTier !== 'low' && isGear && !hasEquipUpgrades(it) && !String(it.n).startsWith('★') && isGambleResalePers && (def.sell || 0) >= 1200 && !def.noEnh && def.type !== '飾品');

      const isPirateOrMambo = /^(藍海賊|曼波)/.test(clean);
      if (this._isEquipOversupplied(it)) continue;
      const isUnfinishedCursed = isGear && !def?.noEnh && it.bl === '詛咒的' && !isCursedMiracleGear(this.gd, it);
      const isHighTier = isBook || isBlessPrefixScroll(clean) || it.n.startsWith('★') || /^古代.+臂甲$/.test(clean) || clean === '德雷克的戒指' || /^曼波/.test(clean) || (isGear && (hasEquipUpgrades(it) || (def.sell || 0) >= 1500));
      const listProb = keepForGamble ? 0.35 : (isHighTier ? 1.0 : (isPirateOrMambo ? 0.85 : (isGear || isScrollOrProp ? 0.55 : 0.45)));

      if (!keepCraftUpgradeBase && !isHalfEnhanced && !isUnfinishedCursed && canListThis && canListKey(it) && rng() < listProb) {
        const batchCnt = (isGear || isBook) ? 1 : Math.min(it.cnt || 1, 5);
        markListedKey(it);
        this._createMarketListing(bot, i, batchCnt, rng);
        continue;
      }

      // Clean overflow junk to NPC when bag gets crowded (or drop surplus un-upgraded noSell pirate gear duplicates if bag overflows)
      const npcThreshold = canUseMarket ? 52 : 32;
      if (def?.noSell && isPirateOrMambo && !hasEquipUpgrades(it) && ch.inv.length > 54) {
        removeItemFromInv(ch, i, 1);
      } else if (!keepCraftUpgradeBase && !isHalfEnhanced && !isUnfinishedCursed && !keepForGamble && masteryNeedQty === 0 && !isHighTier && !def?.noSell && !isAnyScroll(clean) && (ch.inv.length > npcThreshold || (!canUseMarket && !isBook && !isGear && rng() < 0.35) || (isGear && ch.inv.length > (canUseMarket ? 44 : 28) && !it.n.startsWith('★') && !hasEquipUpgrades(it)))) {
        const sellGold = Math.max(1, (def && def.sell && def.sell < 1000000) ? def.sell : 10) * (isGear ? 1 : (it.cnt || 1));
        ch.gold += sellGold;
        if (isGear) removeItemFromInv(ch, i, 1);
        else ch.inv.splice(i, 1);
      }
    }
    const listedNow = getListedNow();
    if (listedNow > 0 && addTraceNote) {
      addTraceNote(ch.name, `上架${listedNow}筆`);
    }

    // Bag spare equipment overflow cleanup: protect up to 6 gamble targets (sell>=1200) & trim cheap/excess +0 spare gear > 16
    const spareIdxList = [];
    for (let i = 0; i < ch.inv.length; i++) {
      const it = ch.inv[i];
      if (!it) continue;
      const d = getItemDef(this.gd, it.n);
      if (d && ['武器', '防具', '飾品'].includes(d.type) && !isSellableMaterial(it.n)) {
        spareIdxList.push(i);
      }
    }
    const isGamblePers = ch.personality === 'merchant' || ch.personality === 'gambler' || ch.personality === 'balanced';
    const isProtectedGambleTarget = (clean, d) => {
      if (!isGamblePers || !d || d.noEnh || d.type === '飾品') return false;
      if (getGearTier(this.gd, clean) === 'low') return false;
      if ((d.sell || 0) < 1200) return false;
      if (ch.personality === 'gambler' && d.type === '防具' && (d.sell || 0) < 2500) return false;
      return true;
    };
    let gambleProtected = 0;
    const seenSpareGear = new Set();
    const dupSpareIdx = [];
    for (const idx of spareIdxList) {
      const it = ch.inv[idx];
      if (!it || String(it.n).startsWith('★') || hasEquipUpgrades(it)) continue;
      const clean = cleanItemName(it.n);
      if (getMastNeed(clean) > 0) continue;
      const d = getItemDef(this.gd, clean);
      if (d?.noSell) continue;
      if (isProtectedGambleTarget(clean, d) && gambleProtected < 6) {
        gambleProtected++;
        continue;
      }
      if (seenSpareGear.has(clean)) {
        dupSpareIdx.push(idx);
      } else {
        seenSpareGear.add(clean);
      }
    }
    for (let k = dupSpareIdx.length - 1; k >= 0; k--) {
      const idx = dupSpareIdx[k];
      const it = ch.inv[idx];
      const d = getItemDef(this.gd, cleanItemName(it.n));
      ch.gold += Math.max(1, (d && d.sell && d.sell < 1000000) ? d.sell : 10);
      ch.inv.splice(idx, 1);
    }

    const spareAfterDup = [];
    for (let i = 0; i < ch.inv.length; i++) {
      const it = ch.inv[i];
      if (!it) continue;
      const d = getItemDef(this.gd, it.n);
      if (d && ['武器', '防具', '飾品'].includes(d.type) && !isSellableMaterial(it.n)) {
        spareAfterDup.push(i);
      }
    }
    if (spareAfterDup.length > 16) {
      let protectedKeep = 0;
      const candidates = spareAfterDup
        .map(idx => {
          const it = ch.inv[idx];
          const clean = cleanItemName(it.n);
          const d = getItemDef(this.gd, clean);
          let removable = !String(it.n).startsWith('★') && !hasEquipUpgrades(it) && getMastNeed(clean) === 0 && !d?.noSell;
          if (removable && isProtectedGambleTarget(clean, d) && protectedKeep < 6) {
            protectedKeep++;
            removable = false;
          }
          return { idx, it, d, removable, sellVal: Math.max(1, (d && d.sell && d.sell < 1000000) ? d.sell : 10) };
        })
        .filter(x => x.removable)
        .sort((a, b) => a.sellVal - b.sellVal);
      const excess = spareAfterDup.length - 16;
      const toRemove = candidates.slice(0, excess).sort((a, b) => b.idx - a.idx);
      for (const r of toRemove) {
        ch.gold += r.sellVal;
        ch.inv.splice(r.idx, 1);
      }
    }

    // Hard safety cap: 80 bag slots, keep highest-value / ★ / sell-reserved / rare items FIRST
    if (ch.inv.length > 80) {
      const curWpnBaseKeep = ch.eq?.wpn ? scoreItemForChar(this.gd, ch, { n: ch.eq.wpn.n, en: 0 }) : 0;
      const keepScore = (x) => {
        if (!x) return -1;
        let sc = 0;
        if (String(x.n).startsWith('★')) sc += 10000;
        if ((x.sellCnt || 0) > 0 || isPanaceaItem(x.n) || isAnyScroll(x.n)) sc += 5000;
        if (cleanItemName(x.n) === '祝福粉末') sc += 1500;
        if (hasEquipUpgrades(x)) sc += 2000 + (x.en || 0) * 100;
        const d = getItemDef(this.gd, x.n);
        if (d?.type === '武器' && !d?.noEnh && scoreItemForChar(this.gd, ch, { n: cleanItemName(x.n), en: 0 }) >= curWpnBaseKeep + 6) sc += 4500;
        if (extractSkillName(x.n)) sc += 1500;
        if (d && (d.sell || 0) >= 1500 && d.sell < 1000000) sc += d.sell / 5;
        if (isSellableMaterial(x.n) && cleanItemName(x.n) !== '精靈粉末') sc += 6000;
        return sc;
      };
      ch.inv.sort((a, b) => keepScore(b) - keepScore(a));
      ch.inv.length = 80;
    }
  }

  _tryUpgradeSuperiorSpareWpn(bot, rng) {
    const ch = bot.char;
    if ((ch.level || 1) < 40 || !ch.inv?.length) return;
    const curWpn = ch.eq?.wpn;
    if (curWpn && curWpn.bl === '詛咒的') return;
    const curBase = curWpn ? scoreItemForChar(this.gd, ch, { n: curWpn.n, en: 0 }) : 0;
    const curTotal = curWpn ? scoreItemForChar(this.gd, ch, curWpn) : 0;

    let bestIdx = -1;
    let bestBase = curBase + 5.9;
    for (let i = 0; i < ch.inv.length; i++) {
      const it = ch.inv[i];
      if (!it || it.lock || it.bl === '詛咒的') continue;
      const cleanCand = cleanItemName(it.n);
      if (getGearTier(this.gd, cleanCand) === 'low') continue;
      const d = getItemDef(this.gd, cleanCand);
      if (!d || d.type !== '武器' || d.noEnh) continue;
      const bSc = scoreItemForChar(this.gd, ch, { n: cleanCand, en: 0 });
      const tSc = scoreItemForChar(this.gd, ch, it);
      if (bSc > bestBase && tSc <= curTotal) {
        bestBase = bSc;
        bestIdx = i;
      }
    }
    if (bestIdx < 0) return;

    const cand = ch.inv[bestIdx];
    const def = getItemDef(this.gd, cleanItemName(cand.n));
    const safe = +def?.safe || 0;
    const candTier = getGearTier(this.gd, cand.n);
    const maxTierExtra = candTier === 'high' ? 3 : 2;
    const targetEn = Math.min(safe + maxTierExtra, Math.max(safe + 2, (curWpn?.en || 0)));
    if ((cand.en || 0) >= targetEn) return;

    const normalScroll = '對武器施法的卷軸';
    const blessedScroll = '祝福的 對武器施法的卷軸';
    const enhMul = this.cfg.multipliers.enhance_mul ?? 1;
    const canBuyNpcWpnScroll = (ch.level || 1) < 45;

    const consumeScroll = (scrName, allowNpcBuy = false) => {
      const idx = ch.inv.findIndex(x => cleanItemName(x.n) === scrName && ((x.cnt || 1) - (x.sellCnt || 0)) > 0);
      if (idx >= 0) {
        removeItemFromInv(ch, idx, 1, false);
        return true;
      }
      if (allowNpcBuy && canBuyNpcWpnScroll && scrName === normalScroll && ch.gold >= 300000) {
        ch.gold -= 100000;
        return true;
      }
      return false;
    };

    let guard = 0;
    while ((cand.en || 0) < safe && guard++ < 12) {
      if (!consumeScroll(normalScroll, true)) break;
      cand.en = (cand.en || 0) + 1;
    }
    if ((cand.en || 0) >= safe && (cand.en || 0) < targetEn) {
      const hasBlessed = ch.inv.some(x => cleanItemName(x.n) === blessedScroll && ((x.cnt || 1) - (x.sellCnt || 0)) > 0);
      const useBlessed = hasBlessed && consumeScroll(blessedScroll, false);
      if (useBlessed || consumeScroll(normalScroll, true)) {
        const prob = calcEnhanceProb(this.gd, cand.n, cand.en || 0, useBlessed, enhMul);
        if (prob) {
          if (rng() < prob[0]) {
            const step = useBlessed ? ((cand.en || 0) <= 2 ? 1 + Math.floor(rng() * 3) : Math.min(3, 1 + Math.floor(rng() * 2))) : 1;
            cand.en = Math.min(100, (cand.en || 0) + step);
            this._pushEvent(`【養裝進階】${ch.name} 將高階胚子 ${cand.n} 衝到 +${cand.en} 準備換代！`);
          } else {
            ch.inv.splice(bestIdx, 1);
            return;
          }
        }
      }
    }
    if (scoreItemForChar(this.gd, ch, cand) > curTotal) {
      const equipped = Object.assign({}, cand);
      delete equipped.cnt;
      removeItemFromInv(ch, bestIdx, 1);
      if (curWpn) addItemToInv(this.gd, ch, curWpn.n, 1, extractItemExtras(curWpn));
      ch.eq.wpn = equipped;
    }
  }

  _tryGambleResellSpareGear(bot, rng) {
    const ch = bot.char;
    const pers = ch.personality || 'balanced';
    if ((ch.level || 1) < 45) return;

    const richOverSafe = (ch.gold || 0) >= 50000000;
    const spec = pers === 'merchant'
      ? { prob: 0.55, maxItems: 2, overProb: richOverSafe ? 0.25 : 0, minExtra: 0, maxExtra: 1, maxShelf: 15, useBagOnly: true }
      : pers === 'gambler'
        ? { prob: 0.50, maxItems: 2, overProb: 0.55, minExtra: 2, maxExtra: 3, maxShelf: 10, useBagOnly: false }
        : pers === 'balanced'
          ? { prob: 0.20, maxItems: 1, overProb: 0.35, minExtra: 0, maxExtra: 1, maxShelf: 10, useBagOnly: false }
          : null;
    if (!spec || rng() >= spec.prob) return;

    const openCnt = this.market.list.filter(l => l.status === 'open' && l.sellerName === ch.name).length;
    if (openCnt >= spec.maxShelf - 1) return;

    const enhMul = this.cfg.multipliers.enhance_mul ?? 1;
    const curWpnBase = ch.eq?.wpn ? scoreItemForChar(this.gd, ch, { n: ch.eq.wpn.n, en: 0 }) : 0;
    let processed = 0;
    for (let i = ch.inv.length - 1; i >= 0 && processed < spec.maxItems; i--) {
      const it = ch.inv[i];
      if (!it || it.lock) continue;
      if (this._isEquipOversupplied(it)) continue;
      const clean = cleanItemName(it.n);
      const def = getItemDef(this.gd, clean);
      if (!def || def.noEnh || (def.type !== '武器' && def.type !== '防具')) continue;
      const isCursed = it.bl === '詛咒的';
      const isAncientArm = /^古代.+臂甲$/.test(clean);
      const safe = isAncientArm ? 0 : (+def.safe || 0);
      if (isCursed && (it.en || 0) >= safe + 5) continue; // Already miracle +safe+5 cursed gear -> let Step 3 list it

      const gearTier = getGearTier(this.gd, clean);
      if (!isCursed && gearTier === 'low') continue; // Never over-enhance low/starter/transitional gear for resale
      if (!isCursed && !String(it.n).startsWith('★') && (def.sell || 0) < 1200) continue;
      if (!isCursed && def.type === '武器' && scoreItemForChar(this.gd, ch, { n: clean, en: 0 }) >= curWpnBase + 6) continue;
      if (!isCursed && pers === 'gambler' && def.type === '防具' && (def.sell || 0) < 2500) continue;
      if (!isCursed && !hasEquipUpgrades(it) && this._getMasteryNeedCount(ch, clean) > 0) continue;

      const curItemEn = it.en || 0;
      const isArm = def.type === '防具';
      const tierMaxEx = isAncientArm ? 5 : (gearTier === 'mid' ? 2 : 3);
      const minEx = (pers === 'gambler' && isArm) ? 0 : Math.min(tierMaxEx, spec.minExtra);
      const maxEx = isAncientArm ? 5 : ((pers === 'gambler' && isArm) ? 1 : Math.min(tierMaxEx, spec.maxExtra));
      const extra = rng() < spec.overProb ? maxEx : minEx;
      const targetEn = safe + extra;
      const canEnh = !isCursed && curItemEn < targetEn;
      const blessPrefixName = def.type === '武器' ? '賦予武器祝福卷軸' : '賦予盔甲祝福卷軸';
      const needsSelfBless = pers === 'gambler' && needsPrefixBlessing(this.gd, ch, blessPrefixName);
      const countBlessAvail = () => ch.inv.reduce((s, x) => {
        if (!x || cleanItemName(x.n) !== blessPrefixName) return s;
        return s + (needsSelfBless ? Math.max(0, (x.cnt || 1) - (x.sellCnt || 0)) : (x.cnt || 1));
      }, 0);
      const blessReserve = needsSelfBless ? 6 : 1;
      const canWashSparePre = !isCursed && pers === 'gambler' && curItemEn <= safe + 2 && getPrefixCount(it) < 3 && countBlessAvail() >= (blessReserve + 2);
      if (!isCursed && !canEnh && !canWashSparePre) continue;

      const normalScroll = isAncientArm ? '臂甲強化卷軸' : (def.type === '武器' ? '對武器施法的卷軸' : '對盔甲施法的卷軸');
      const needToSafe = (canEnh || isCursed) ? Math.max(0, safe - curItemEn) : 0;
      if (needToSafe > 0 && !isCursed) {
        const bagUsableScrolls = ch.inv.reduce((s, x) => cleanItemName(x?.n) === normalScroll ? s + Math.max(0, (x.cnt || 1) - (x.sellCnt || 0)) : s, 0);
        if (bagUsableScrolls < needToSafe && !canWashSparePre) continue;
      }
      const consumeBagScroll = () => {
        const sIdx = ch.inv.findIndex(x => cleanItemName(x.n) === normalScroll && ((x.cnt || 1) - (x.sellCnt || 0)) > 0);
        if (sIdx >= 0) {
          removeItemFromInv(ch, sIdx, 1, false);
          return true;
        }
        return false;
      };

      // Step 1: bring inside safe zone straight up to +safe
      let guard = 0;
      let broken = false;
      let didWork = false;
      if (canEnh) {
        while ((it.en || 0) < safe && guard++ < 12) {
          if (!consumeBagScroll()) break;
          it.en = (it.en || 0) + 1;
          didWork = true;
        }

        // Step 2: attempt over-safe upgrade towards targetEn (1 risky tap per tick above safe)
        if ((it.en || 0) >= safe && (it.en || 0) < targetEn) {
          if (consumeBagScroll()) {
            didWork = true;
            const curSpareEn = it.en || 0;
            const prob = calcEnhanceProb(this.gd, it.n, curSpareEn, false, enhMul);
            if (prob) {
              if (rng() < prob[0]) {
                it.en = curSpareEn + 1;
                if (it.en >= safe + 2) {
                  this._pushEvent(`【商賭衝裝】${ch.name} 將備品 ${it.n} 衝到 +${it.en} 準備上架！`);
                }
              } else if (isAncientArm && curSpareEn <= 3) {
                it.en = Math.max(0, curSpareEn - 1);
              } else {
                const curInvIdx = ch.inv.indexOf(it);
                if (curInvIdx >= 0) ch.inv.splice(curInvIdx, 1);
                broken = true;
              }
            }
          }
        }
      }

      // Step 3: Gamblers with abundant prefix-blessing scrolls also wash spare gear prefixes (up to 3) before listing
      if (!broken && pers === 'gambler' && it.bl !== '詛咒的' && (it.en || 0) <= safe + 2 && getPrefixCount(it) < 3) {
        let washTries = 0;
        while (washTries++ < 3 && it.bl !== '詛咒的' && getPrefixCount(it) < 3 && countBlessAvail() > blessReserve) {
          if (rng() >= 0.60) continue;
          const bIdx = ch.inv.findIndex(x => cleanItemName(x?.n) === blessPrefixName && (needsSelfBless ? ((x.cnt || 1) - (x.sellCnt || 0)) > 0 : (x.cnt || 1) > 0));
          if (bIdx < 0) break;
          removeItemFromInv(ch, bIdx, 1, !needsSelfBless);
          didWork = true;
          const res = rollEquipPrefix(it, rng);
          if (res && getPrefixCount(it) === 3) {
            this._pushEvent(`【賭徒備品三字首】${ch.name} 順手幫待售「${it.n}」洗滿了 3 個字首準備上架！`);
          }
        }
      }

      // Step 4: Cursed spare gear -> slam straight to safe + 5; if survives -> list on Exchange, else explodes
      if (!broken && it.bl === '詛咒的' && (it.en || 0) < safe + 5) {
        let cGuard = 0;
        while ((it.en || 0) < safe && cGuard++ < 12) {
          if (!consumeBagScroll()) break;
          it.en = (it.en || 0) + 1;
          didWork = true;
        }
        while (!broken && (it.en || 0) >= safe && (it.en || 0) < safe + 5 && cGuard++ < 22) {
          if (!consumeBagScroll()) break;
          didWork = true;
          const curCEn = it.en || 0;
          const prob = calcEnhanceProb(this.gd, it.n, curCEn, false, enhMul);
          if (!prob) break;
          if (rng() < prob[0]) {
            it.en = curCEn + 1;
            if (it.en >= safe + 5) {
              this._pushEvent(`【詛咒神裝誕生】${ch.name} 將詛咒的「${it.n}」硬點到 +${it.en} 準備丟上交易所！`);
            }
          } else if (isAncientArm && curCEn <= 3) {
            it.en = Math.max(0, curCEn - 1);
          } else {
            const curInvIdx = ch.inv.indexOf(it);
            if (curInvIdx >= 0) ch.inv.splice(curInvIdx, 1);
            broken = true;
          }
        }
      }
      if (!broken && didWork) processed++;
    }
  }

  _createMarketListing(bot, invIdx, cnt, rng, fromSell = false) {
    const it = bot.char.inv[invIdx];
    if (!it) return;
    if (this._isEquipOversupplied(it)) return;
    const clean = cleanItemName(it.n);
    if (clean === '精靈粉末') return;
    if ((isNpcShopBaseItem(this.gd, clean) && !hasEquipUpgrades(it)) || isNearlyFreeOrJunk(this.gd, it)) {
      return;
    }
    const itemCopy = Object.assign({}, it, { cnt });
    delete itemCopy.decidedCnt;
    delete itemCopy.sellCnt;
    removeItemFromInv(bot.char, invIdx, cnt, fromSell);

    const est = this._estimateMarketPrice(itemCopy);
    const persSpec = PERSONALITY_SPECS[bot.char.personality] || PERSONALITY_SPECS.balanced;
    const urgencyMul = Number(this.dailyEvent?.sellUrgency ?? 1.0);
    const factor = (persSpec.priceMin + rng() * (persSpec.priceMax - persSpec.priceMin)) * urgencyMul;
    const price = Math.max(100, Math.round((est * factor) / 100) * 100);
    const isAuc = false;

    const id = ++this.market.seq;
    this.market.list.unshift({
      id,
      seller: bot.account,
      sellerName: bot.char.name,
      item: itemCopy,
      view: Object.assign({
        n: itemCopy.n,
        en: itemCopy.en || 0,
        cnt: itemCopy.cnt || 1
      }, extractItemExtras(itemCopy) || {}),
      price: isAuc ? Math.max(100, Math.round((price * 0.7) / 100) * 100) : price,
      auc: isAuc,
      buyout: isAuc ? Math.round((price * 1.25) / 100) * 100 : null,
      bid: 0,
      bidderName: null,
      bidders: [],
      status: 'open',
      listedTick: this.tick,
      expireTick: this.tick + 12,
      relisted: false,
      discounted90: false
    });
    this._recordMarketEquipAdded(itemCopy);
  }

  _botShopMarket(bot, rng, tickTrades, openByClean = null, openListArg = null) {
    const ch = bot.char;
    // Strictly enforce Lv.45+ requirement to buy/bid on Exchange
    if ((ch.level || 1) < 45 || ch.gold < 200) return;

    const ALL_EQ_SLOTS = ['wpn', 'armor', 'helm', 'cloak', 'shield', 'glove', 'boots', 'shirt', 'neck', 'belt', 'ring1', 'ring2'];
    const emptySlots = new Set(ALL_EQ_SLOTS.filter(s => !ch.eq?.[s]));
    const needsMissingGear = emptySlots.size > 0;

    const pers = ch.personality || 'balanced';
    // Non-merchants browse Exchange 58% of ticks (100% if any gear slot is empty/broken)
    if (pers !== 'merchant' && !needsMissingGear && rng() >= 0.58) return;

    const budgetCap = 0.75;
    const panaCap = getPanaceaCap(ch);
    const totalPanaUsed = Object.values(ch.pana || {}).reduce((a, b) => a + b, 0);
    const needPanaceaMastery = (ch.level || 1) >= 45 && ((ch.mastery?.m_panacea?.lv) || 0) < 5;

    // Count self-use (non-sellCnt) & total per scroll type (< 6 buys, > 20 excess listed unless reserving 100 for Krista)
    const usableScrollMap = new Map();
    const totalScrollMap = new Map();
    const getUsableScroll = (n) => usableScrollMap.get(n) || 0;
    const getTotalScroll = (n) => totalScrollMap.get(n) || 0;
    let gambleSpareTargets = 0;
    for (const x of (ch.inv || [])) {
      if (!x) continue;
      const c = cleanItemName(x.n);
      const u = Math.max(0, (x.cnt || 1) - (x.sellCnt || 0));
      if (isEnhanceScroll(c) || isBlessPrefixScroll(c)) {
        if (u > 0) usableScrollMap.set(c, (usableScrollMap.get(c) || 0) + u);
        totalScrollMap.set(c, (totalScrollMap.get(c) || 0) + (x.cnt || 1));
      } else if (!hasEquipUpgrades(x) && !String(x.n).startsWith('★')) {
        const gdDef = getItemDef(this.gd, c);
        if (gdDef && (gdDef.type === '武器' || gdDef.type === '防具') && !gdDef.noEnh && getGearTier(this.gd, c) !== 'low' && (gdDef.sell || 0) >= 1200) {
          gambleSpareTargets++;
        }
      }
    }
    const usableWpnScrolls = getUsableScroll('對武器施法的卷軸');
    const usableArmScrolls = getUsableScroll('對盔甲施法的卷軸');
    const usableAccScrolls = getUsableScroll('對飾品施法的卷軸');
    const scrollBuyCap = 6;
    const myOpenShopCnt = pers === 'merchant'
      ? this.market.list.filter(l => l.status === 'open' && l.sellerName === ch.name).length
      : 0;
    const merchantBrake = pers === 'merchant' && ((ch.inv?.length || 0) >= 55 || myOpenShopCnt >= 12);

    let localIndex = openByClean;
    const standalone = !localIndex;
    if (!localIndex) {
      localIndex = new Map();
      for (const l of this.market.list) {
        if (l.status !== 'open' || !l.item) continue;
        const c = cleanItemName(l.item.n);
        let arr = localIndex.get(c);
        if (!arr) { arr = []; localIndex.set(c, arr); }
        arr.push(l);
      }
    }

    const candidates = [];
    const seenIds = new Set();
    const pushCandidate = (l) => {
      if (!l || l.status !== 'open' || l.sellerName === ch.name || seenIds.has(l.id)) return false;
      seenIds.add(l.id);
      candidates.push(l);
      return true;
    };

    // 1. Targeted O(1) category lookup for Trial/Mastery mats, Panaceas, and missing Enhance Scrolls
    const desiredNames = new Set();
    for (const t of TRIAL_QUESTS) {
      if (t.cls === ch.cls && (ch.level || 1) >= t.lv && !ch.trialsDone?.[t.id]) {
        for (const k of Object.keys(t.req || {})) desiredNames.add(k);
      }
    }
    const mstMap = ch.mastery || {};
    const chSkillsSet = new Set(ch.skills || []);
    for (const m of MASTERY_DEFS) {
      if (m.cls !== ch.cls && m.cls !== 'all') continue;
      if (m.minLv && (ch.level || 1) < m.minLv) continue;
      if (m.need) {
        const reqDef = MASTERY_DEFS.find(x => x.key === m.need);
        if (reqDef && (mstMap[m.need]?.lv || 0) < reqDef.cap) continue;
      }
      if (m.needSkill && !chSkillsSet.has(m.needSkill)) continue;
      const st = mstMap[m.key];
      const mLv = st?.lv || 0;
      if (mLv >= m.cap) continue;
      if (m.acc?.[mLv]) {
        for (const [mn, need] of m.acc[mLv]) {
          if ((st?.got?.[mn] || 0) < need) desiredNames.add(cleanItemName(mn));
        }
      }
      if (m.bkItems?.[mLv]) {
        for (const [mn] of m.bkItems[mLv]) desiredNames.add(cleanItemName(mn));
      }
    }
    const craftNeedSet = new Set();
    const craftNeedQty = new Map();
    const bagQtyMap = new Map();
    if (pers !== 'merchant' && (ch.level || 1) >= 28) {
      const lv = ch.level || 1;
      for (const x of (ch.inv || [])) {
        if (!x) continue;
        const cn = cleanItemName(x.n);
        bagQtyMap.set(cn, (bagQtyMap.get(cn) || 0) + (x.cnt || 1));
      }
      for (const r of CRAFT_RECIPES) {
        const isYumiCross = r.out === '尤米弓' && lv >= 45;
        if (lv < r.minLv || (r.maxLv && lv > r.maxLv) || (!r.cls.includes(ch.cls) && !isYumiCross)) continue;
        if (this._isEquipOversupplied({ n: r.out, en: 0 })) continue;
        const rTier = getGearTier(this.gd, r.out);
        if (rTier === 'low' && r.out !== '鎖子甲破壞者') continue;
        if ((bagQtyMap.get(r.out) || 0) > 0) continue;
        const outSlot = getEquipSlot(this.gd, r.out);
        if (outSlot && r.cls.includes(ch.cls)) {
          const curEq = outSlot === 'ring' ? ch.eq?.ring1 : ch.eq?.[outSlot];
          const curBase = curEq ? scoreItemForChar(this.gd, ch, { n: curEq.n, en: 0 }) : 0;
          const outBase = scoreItemForChar(this.gd, ch, { n: r.out, en: 0 });
          if (curEq && outBase <= curBase && rTier !== 'high') continue;
        }
        for (const [mn, reqCnt] of Object.entries(r.mats)) {
          if ((bagQtyMap.get(mn) || 0) < reqCnt) {
            if (this._isEquipOversupplied({ n: mn, en: 0 })) {
              const otherMatsReady = Object.entries(r.mats).every(([k, q]) => k === mn || (bagQtyMap.get(k) || 0) >= q);
              if (!otherMatsReady) continue;
            }
            craftNeedSet.add(mn);
            craftNeedQty.set(mn, Math.max(craftNeedQty.get(mn) || 0, reqCnt));
            desiredNames.add(mn);
            if (mn === '奧里哈魯根金屬板') { craftNeedSet.add('奧里哈魯根'); craftNeedQty.set('奧里哈魯根', Math.max(craftNeedQty.get('奧里哈魯根') || 0, 30)); desiredNames.add('奧里哈魯根'); craftNeedSet.add('芮克妮的蛻皮'); craftNeedQty.set('芮克妮的蛻皮', Math.max(craftNeedQty.get('芮克妮的蛻皮') || 0, 1)); desiredNames.add('芮克妮的蛻皮'); }
            else if (mn === '覆上奧里哈魯根的角') { craftNeedSet.add('奧里哈魯根'); craftNeedQty.set('奧里哈魯根', Math.max(craftNeedQty.get('奧里哈魯根') || 0, 80)); desiredNames.add('奧里哈魯根'); craftNeedSet.add('潘的角'); craftNeedQty.set('潘的角', Math.max(craftNeedQty.get('潘的角') || 0, 4)); desiredNames.add('潘的角'); craftNeedSet.add('紅寶石'); craftNeedQty.set('紅寶石', Math.max(craftNeedQty.get('紅寶石') || 0, 3)); desiredNames.add('紅寶石'); }
            else if (mn === '奧里哈魯根的劍身') { craftNeedSet.add('奧里哈魯根'); craftNeedQty.set('奧里哈魯根', Math.max(craftNeedQty.get('奧里哈魯根') || 0, 150)); desiredNames.add('奧里哈魯根'); craftNeedSet.add('精靈羽翼'); craftNeedQty.set('精靈羽翼', Math.max(craftNeedQty.get('精靈羽翼') || 0, 3)); desiredNames.add('精靈羽翼'); }
          }
        }
      }
    }
    if (totalPanaUsed < panaCap || needPanaceaMastery) {
      desiredNames.add('純白的萬能藥');
      if (totalPanaUsed < panaCap) {
        const prefs = PANACEA_PREF[ch.cls] || ['str', 'con', 'dex'];
        for (const st of prefs) desiredNames.add(`萬能藥(${st.toUpperCase()})`);
      }
    }
    const wantsKristaExchangeScroll = (cleanScroll) => {
      if (cleanScroll !== '對武器施法的卷軸' && cleanScroll !== '對盔甲施法的卷軸') return false;
      if ((ch.level || 1) < 45 || pers === 'merchant' || (ch.gold || 0) < 3500000) return false;
      const targetBless = cleanScroll === '對武器施法的卷軸' ? '賦予武器祝福卷軸' : '賦予盔甲祝福卷軸';
      if (!needsPrefixBlessing(this.gd, ch, targetBless) || getUsableScroll(targetBless) >= 5) return false;
      const mastNeed = getScrollMasteryNeed(ch, cleanScroll);
      return (getTotalScroll(cleanScroll) - mastNeed) < 100;
    };
    const ownsAncientArmguard = /^古代.+臂甲$/.test(cleanItemName(ch.eq?.shield?.n || ''))
      || (ch.inv || []).some(x => /^古代.+臂甲$/.test(cleanItemName(x?.n || '')));
    if (usableWpnScrolls < scrollBuyCap || wantsKristaExchangeScroll('對武器施法的卷軸')) desiredNames.add('對武器施法的卷軸');
    if (usableArmScrolls < scrollBuyCap || wantsKristaExchangeScroll('對盔甲施法的卷軸')) desiredNames.add('對盔甲施法的卷軸');
    if (usableAccScrolls < scrollBuyCap) desiredNames.add('對飾品施法的卷軸');
    if (ownsAncientArmguard && getUsableScroll('臂甲強化卷軸') < scrollBuyCap) desiredNames.add('臂甲強化卷軸');
    if (getUsableScroll('祝福的 對武器施法的卷軸') < scrollBuyCap) desiredNames.add('祝福的 對武器施法的卷軸');
    if (getUsableScroll('祝福的 對盔甲施法的卷軸') < scrollBuyCap) desiredNames.add('祝福的 對盔甲施法的卷軸');
    for (const bScr of ['賦予武器祝福卷軸', '賦予盔甲祝福卷軸', '賦予飾品祝福卷軸']) {
      if ((getUsableScroll(bScr) < scrollBuyCap && needsPrefixBlessing(this.gd, ch, bScr)) || (pers === 'merchant' && !merchantBrake && ch.gold >= 3000000)) {
        desiredNames.add(bScr);
      }
    }

    const curEqWpn = ch.eq?.wpn;
    const curWpnBaseSc = curEqWpn ? scoreItemForChar(this.gd, ch, { n: curEqWpn.n, en: 0 }) : 0;
    let hasSuperiorSpareWpn = (ch.inv || []).some(x => {
      if (!x || x.lock || x.bl === '詛咒的') return false;
      const cn = cleanItemName(x.n);
      if (getGearTier(this.gd, cn) === 'low') return false;
      const d = getItemDef(this.gd, cn);
      return d?.type === '武器' && !d?.noEnh && scoreItemForChar(this.gd, ch, { n: cn, en: 0 }) >= curWpnBaseSc + 6;
    });
    if (pers !== 'merchant' && !hasSuperiorSpareWpn && (ch.gold || 0) >= 3000000) {
      const upgTargets = {
        elf: ['沙哈之弓', '熾炎天使弓', '幽暗十字弓', '古老的弩槍', '尤米弓', '十字弓'],
        knight: ['惡魔王雙手劍', '雷雨之劍', '瑟魯基之劍', '血色巨劍'],
        dark: ['惡魔王雙刀', '幽暗鋼爪', '幽暗雙刀', '銀光鋼爪', '銀光雙刀'],
        mage: ['鋼鐵瑪那魔杖', '瑪那魔杖', '水晶魔杖']
      }[ch.cls] || [];
      for (const wn of upgTargets) {
        if (scoreItemForChar(this.gd, ch, { n: wn, en: 0 }) >= curWpnBaseSc + 6) desiredNames.add(wn);
      }
    }

    let targetAdded = 0;
    for (const name of desiredNames) {
      if (targetAdded >= 12) break;
      const bucket = localIndex.get(name);
      if (!bucket || !bucket.length) {
        if (this._tickUnmetDemand) this._tickUnmetDemand.add(`${cleanItemName(name)}#0`);
        continue;
      }
      const start = Math.floor(rng() * bucket.length);
      for (let k = 0; k < Math.min(2, bucket.length); k++) {
        const l = bucket[(start + k) % bucket.length];
        if (pushCandidate(l)) targetAdded++;
      }
    }

    const openAll = openListArg || this.market.list.filter(l => l.status === 'open');
    // 1b. Prioritize Exchange replacements for empty/broken equipment slots (Lv.45+ only)
    if (needsMissingGear && openAll.length) {
      const slotBest = new Map();
      for (const l of openAll) {
        if (!l || l.status !== 'open' || l.sellerName === ch.name || l.targetName || !l.item) continue;
        if (l.item.bl === '詛咒的' && !isCursedMiracleGear(this.gd, l.item)) continue;
        const sl = getEquipSlot(this.gd, l.item.n);
        if (!sl) continue;
        const matchedSlot = sl === 'ring'
          ? (emptySlots.has('ring1') ? 'ring1' : (emptySlots.has('ring2') ? 'ring2' : null))
          : (emptySlots.has(sl) ? sl : null);
        if (!matchedSlot) continue;
        const askP = l.auc ? (l.buyout || (l.bid ? Math.round(l.bid * 1.1) : l.price)) : l.price;
        if (askP > ch.gold * 0.85) continue;
        const sc = scoreItemForChar(this.gd, ch, l.item);
        if (sc <= 0) continue;
        let arr = slotBest.get(matchedSlot);
        if (!arr) { arr = []; slotBest.set(matchedSlot, arr); }
        arr.push({ l, sc, askP });
      }
      for (const arr of slotBest.values()) {
        arr.sort((a, b) => (b.sc - a.sc) || (a.askP - b.askP));
        for (let k = 0; k < Math.min(2, arr.length); k++) {
          pushCandidate(arr[k].l);
        }
      }
    }

    // 2. Random open listings (24 for Merchant, 10~14 for other personalities) without copying entire open list
    if (!openAll.length && !candidates.length) return;
    const randTarget = pers === 'merchant' ? 24 : (10 + Math.floor(rng() * 5));
    const nOpen = openAll.length;
    const maxTries = Math.min(randTarget * 2, nOpen);
    let randAdded = 0;
    for (let k = 0; k < maxTries && randAdded < randTarget; k++) {
      const l = openAll[Math.floor(rng() * nOpen)];
      if (pushCandidate(l)) randAdded++;
    }

    let boughtCount = 0;
    for (const listing of candidates) {
      if (!listing || listing.status !== 'open') continue;
      if (listing.targetName) continue;

      const askPrice = listing.auc ? (listing.buyout || (listing.bid ? Math.round(listing.bid * 1.1) : listing.price)) : listing.price;
      if (ch.gold < askPrice) continue;

      let want = false;
      let selfNeed = false;
      let isResaleFlip = false;
      let isUrgentEmptyBuy = false;
      let boughtTargetSlot = null;
      const clean = cleanItemName(listing.item.n);
      if (clean === '精靈粉末') continue;
      if ((isNpcShopBaseItem(this.gd, clean) && !hasEquipUpgrades(listing.item)) || isNearlyFreeOrJunk(this.gd, listing.item)) {
        continue;
      }
      const candDef = getItemDef(this.gd, clean);
      const isGearItem = !!(candDef && ['武器', '防具', '飾品'].includes(candDef.type));
      const flips = isGearItem ? Number(listing.item?._flips || 0) : 0;
      const fairPrice = this._estimateMarketPrice(listing.item);

      // Check weapon/armor/acc upgrade (empty/broken slot accepts any positive upgrade; else +4/+6 gain)
      const slot = getEquipSlot(this.gd, listing.item.n);
      if (slot) {
        let targetSlot = slot;
        if (slot === 'ring') {
          const s1 = ch.eq.ring1 ? scoreItemForChar(this.gd, ch, ch.eq.ring1) : -1;
          const s2 = ch.eq.ring2 ? scoreItemForChar(this.gd, ch, ch.eq.ring2) : -1;
          targetSlot = s1 <= s2 ? 'ring1' : 'ring2';
        }
        boughtTargetSlot = targetSlot;
        const curEq = ch.eq[targetSlot];
        const isEmptyTargetSlot = !curEq;
        const canBuyCursed = listing.item.bl !== '詛咒的' || isCursedMiracleGear(this.gd, listing.item);
        const curSlotLockedByCursed = !!(curEq && curEq.bl === '詛咒的');
        const curScore = curEq ? scoreItemForChar(this.gd, ch, curEq) : 0;
        const candScore = scoreItemForChar(this.gd, ch, listing.item);
        const minScoreGain = isEmptyTargetSlot ? 0 : ((pers !== 'merchant' && ch.gold >= 10000000) ? 4 : 6);
        const wpnBudget = isEmptyTargetSlot ? 0.85 : ((pers !== 'merchant' && slot === 'wpn' && ch.gold >= 20000000) ? 0.82 : budgetCap);
        const curBaseScore = (slot === 'wpn' && curEq) ? scoreItemForChar(this.gd, ch, { n: curEq.n, en: 0 }) : 0;
        const candBaseScore = (slot === 'wpn') ? scoreItemForChar(this.gd, ch, { n: clean, en: 0 }) : 0;
        const candDef = getItemDef(this.gd, clean);
        const candTier = getGearTier(this.gd, clean);
        const isSuperiorWpnEmbryo = slot === 'wpn' && pers !== 'merchant' && !hasSuperiorSpareWpn && (ch.gold || 0) >= 3000000
          && candTier !== 'low' && !candDef?.noEnh && listing.item.bl !== '詛咒的'
          && candBaseScore >= curBaseScore + 6 && askPrice <= ch.gold * 0.45;
        if ((canBuyCursed && !curSlotLockedByCursed && candScore > curScore + minScoreGain && askPrice <= ch.gold * wpnBudget) || (!curSlotLockedByCursed && isSuperiorWpnEmbryo)) {
          want = true;
          selfNeed = true;
          if (isEmptyTargetSlot) isUrgentEmptyBuy = true;
          if (isSuperiorWpnEmbryo) hasSuperiorSpareWpn = true;
        } else if (pers === 'merchant' && !merchantBrake && flips < 1 && !hasEquipUpgrades(listing.item) && !String(listing.item.n).startsWith('★') && !this._isEquipOversupplied(listing.item) && gambleSpareTargets < 3 && (usableWpnScrolls + usableArmScrolls) >= 4 && ch.gold >= Math.max(askPrice * 4, 500000)) {
          const eqDef = getItemDef(this.gd, clean);
          if (eqDef && (eqDef.type === '武器' || eqDef.type === '防具') && candTier !== 'low' && !eqDef.noEnh && (eqDef.sell || 0) >= 1200 && askPrice <= fairPrice * 0.70) {
            want = true;
            selfNeed = true;
            isResaleFlip = true;
            gambleSpareTargets++;
          }
        }
      }

      // Check unlearned class skill book
      if (!want) {
        const skName = extractSkillName(clean);
        if (skName) {
          const skDef = this.gd.skills.find(x => x.id === 'sk_' + skName || x.n === skName);
          if (skDef && skDef.req && skDef.req[ch.cls] != null && !ch.skills.includes(skDef.id) && askPrice <= ch.gold * 0.65) {
            want = true;
            selfNeed = true;
          }
        }
      }

      // Check Panacea (萬能藥) demand: buyers stop once maxed at getPanaceaCap(ch) (20 + 萬能藥精通 lv, or still need 純白的萬能藥 for lv < 5)
      if (!want && isPanaceaItem(clean) && askPrice <= ch.gold * 0.65) {
        if (clean === '純白的萬能藥' && (totalPanaUsed < panaCap || needPanaceaMastery)) {
          want = true;
          selfNeed = true;
        } else if (totalPanaUsed < panaCap) {
          const pm = /^萬能藥\((STR|DEX|CON|INT|WIS|CHA)\)$/.exec(clean);
          const st = pm?.[1]?.toLowerCase();
          const prefs = PANACEA_PREF[ch.cls] || ['str', 'con', 'dex'];
          const curTot = st ? ((ch.attr?.[st] || 8) + (ch.pana?.[st] || 0)) : 60;
          const underStatCap = (st === 'con' || st === 'dex') || curTot < 60;
          if (st && underStatCap && prefs.includes(st)) {
            want = true;
            selfNeed = true;
          }
        }
      }

      // Check enhance scroll demand (< 6 self-use per scroll type; unified with needsEnhanceScroll so buy/keep agree)
      if (!want && isEnhanceScroll(clean) && ch.gold >= askPrice * 2) {
        const wantProb = pers === 'gambler' ? 0.45 : (ch.gold >= 10000000 ? 0.45 : 0.4);
        const curScrollHeld = getUsableScroll(clean);
        if (curScrollHeld < scrollBuyCap && rng() < wantProb && needsEnhanceScroll(this.gd, ch, clean)) {
          want = true;
          selfNeed = true;
        } else if (wantsKristaExchangeScroll(clean) && askPrice <= fairPrice * 1.15 && rng() < 0.65) {
          want = true;
          selfNeed = true;
        }
      }

      // Check prefix-blessing scroll demand (賦予武器/盔甲/飾品祝福卷軸: only if < 6 held AND still has <= safe+2 gear missing 3 prefixes)
      if (!want && isBlessPrefixScroll(clean) && ch.gold >= askPrice * 2 && getUsableScroll(clean) < scrollBuyCap && needsPrefixBlessing(this.gd, ch, clean)) {
        const wantProb = pers === 'gambler' ? 0.20 : (ch.gold >= 10000000 ? 0.15 : 0.12);
        if (rng() < wantProb) { want = true; selfNeed = true; }
      }

      // Check missing class trial materials
      if (!want && askPrice <= ch.gold * 0.45) {
        const needsTrialMat = TRIAL_QUESTS.some(t => {
          if (t.cls !== ch.cls || (ch.level || 1) < t.lv || ch.trialsDone?.[t.id]) return false;
          const need = t.req[clean] || 0;
          if (!need) return false;
          const have = ch.inv.reduce((sum, x) => cleanItemName(x.n) === clean ? sum + (x.cnt || 1) : sum, 0);
          return have < need;
        });
        if (needsTrialMat) { want = true; selfNeed = true; }
      }

      // Check active Mastery material demand
      if (!want && !hasEquipUpgrades(listing.item) && askPrice <= ch.gold * 0.4) {
        const needLeft = this._getMasteryNeedCount(ch, clean);
        if (needLeft > 0) { want = true; selfNeed = true; }
      }

      // Check targeted mid/high CRAFT_RECIPES material demand (Lv.28+ players actively collect mats for upgrades!)
      if (!want && craftNeedSet.size > 0 && !hasEquipUpgrades(listing.item) && askPrice <= ch.gold * 0.35) {
        if (craftNeedSet.has(clean) && (bagQtyMap.get(clean) || 0) < (craftNeedQty.get(clean) || 1) && rng() < 0.72) { want = true; selfNeed = true; }
      }

      // High-turnover merchant arbitrage filter (stop buying slow low-demand clutter; obey >=55 bag / >=12 shelf brake)
      const isMerchantHotArbitrage = pers !== 'merchant' || (!merchantBrake && (
        (listing.item.en || 0) >= 4
        || String(listing.item.n).startsWith('★')
        || isPanaceaItem(clean)
        || /^祝福的 對(武器|盔甲)施法的卷軸$/.test(clean)
        || isBlessPrefixScroll(clean)
        || /^(粗糙的米索莉塊|金屬塊|銀礦石|純粹的米索莉塊|力量魔法頭盔|敏捷魔法頭盔|光明的鱗片|火龍鱗|水龍鱗|地龍鱗|風龍鱗|BOSS結晶|古代鑰匙|黑色血痕|惡魔之氣息|對飾品施法的卷軸)$/.test(clean)
        || ((getItemDef(this.gd, clean)?.sell || 0) >= 2000 && !!extractSkillName(clean))
      ));

      // Check crafting/alchemy material demand (non-merchants skip scrolls here; trials/mastery/enhance already handle scroll needs)
      if (!want && isMerchantHotArbitrage && !(pers !== 'merchant' && isAnyScroll(clean)) && isMaterialMarketDemand(clean) && askPrice <= ch.gold * 0.25) {
        const matProb = pers === 'merchant' ? 0.55 : 0.22;
        if (rng() < matProb) want = true;
      }

      // General non-NPC trade / arbitrage demand (non-merchants do not blindly sweep scrolls here)
      if (!want && isMerchantHotArbitrage && !(pers !== 'merchant' && isAnyScroll(clean)) && askPrice <= ch.gold * 0.22) {
        const genProb = pers === 'merchant' ? 0.32 : 0.08;
        if (rng() < genProb) want = true;
      }

      // Flip-limit protection (all equipment tiers, non-selfNeed arbitrage only; human listings never stamped)
      if (want && !selfNeed && isGearItem && this._isEquipOversupplied(listing.item)) {
        want = false;
      }
      if (want && !selfNeed && isGearItem && !listing.isHumanOrder) {
        if ((pers === 'merchant' || pers === 'gambler') && flips >= 1) {
          want = false;
        }
        if (flips >= 2) {
          want = false;
        }
      }

      // Strict price protection: merchant resale <= scalperBuyMax (default 0.80x) fairPrice; rare >= +8/★ up to 1.35x; normal <= 1.20x fairPrice
      if (want) {
        if (!selfNeed && pers === 'merchant') {
          const scalperBuyMax = Number(this.dailyEvent?.scalperBuyMax ?? 0.80);
          if (askPrice > fairPrice * scalperBuyMax) want = false;
        } else {
          const isRareHighEnh = String(listing.item.n).startsWith('★') || (listing.item.en || 0) >= 8;
          const maxFairMul = (isRareHighEnh || isUrgentEmptyBuy) ? 1.35 : 1.20;
          if (askPrice > fairPrice * maxFairMul) want = false;
        }
      }

      if (!want) continue;

      // Execute trade or place auction bid
      if (listing.auc && (!listing.buyout || ch.gold < listing.buyout) && rng() < 0.7) {
        const bidAmt = listing.bid ? Math.round(listing.bid * 1.1) : listing.price;
        if (bidAmt <= ch.gold && listing.bidderName !== ch.name) {
          // Refund previous bidder if any
          if (listing.bidderName && listing.bid > 0) {
            const prev = this._findBotByName(listing.bidderName);
            if (prev) prev.char.gold += listing.bid;
          }
          ch.gold -= bidAmt;
          listing.bid = bidAmt;
          listing.bidderName = ch.name;
          if (listing.isHumanOrder) listing._bidDirty = true;
          if (!listing.bidders.includes(ch.name)) listing.bidders.push(ch.name);
        }
        continue;
      }

      const finalPrice = listing.auc ? (listing.buyout || listing.price) : listing.price;
      if (ch.gold < finalPrice) continue;

      // Refund any pending auction bidder before buyout
      if (listing.auc && listing.bidderName && listing.bid > 0) {
        const prev = this._findBotByName(listing.bidderName);
        if (prev) prev.char.gold += listing.bid;
      }

      ch.gold -= finalPrice;
      const seller = this._findBotByName(listing.sellerName);
      const tax = Math.floor(finalPrice * this._getActiveTaxRate());
      const net = finalPrice - tax;
      if (seller) seller.char.gold += net;

      const buyCnt = Math.max(1, listing.item.cnt || 1);
      if (selfNeed && boughtTargetSlot && !ch.eq[boughtTargetSlot] && (listing.item.bl !== '詛咒的' || isCursedMiracleGear(this.gd, listing.item)) && scoreItemForChar(this.gd, ch, listing.item) > 0) {
        const equipped = Object.assign({}, listing.item);
        delete equipped.cnt;
        delete equipped._flips;
        ch.eq[boughtTargetSlot] = equipped;
        emptySlots.delete(boughtTargetSlot);
        if (buyCnt > 1) {
          addItemToInv(this.gd, ch, listing.item.n, buyCnt - 1, extractItemExtras(listing.item, true));
        }
      } else {
        const extras = extractItemExtras(listing.item, true) || {};
        if (isGearItem && (!selfNeed || isResaleFlip)) {
          extras._flips = flips + 1;
        }
        addItemToInv(this.gd, ch, listing.item.n, buyCnt, Object.keys(extras).length ? extras : null);
      }
      // Self-use Panaceas/Scrolls stay marked for self-use; Merchant arbitrage buys get marked sellCnt for resale!
      if (isPanaceaItem(clean) || isEnhanceScroll(clean) || isBlessPrefixScroll(clean)) {
        const invIt = ch.inv.find(x => cleanItemName(x.n) === clean);
        if (invIt) {
          const addedCnt = listing.item.cnt || 1;
          invIt.decidedCnt = Math.max(invIt.decidedCnt || 0, invIt.cnt || 1);
          if (!selfNeed && pers === 'merchant') {
            invIt.sellCnt = Math.min(invIt.cnt || 1, (invIt.sellCnt || 0) + addedCnt);
          } else if (isEnhanceScroll(clean) || isBlessPrefixScroll(clean)) {
            const maxKeep = getScrollMaxKeep(this.gd, ch, clean);
            const curUsable = (invIt.cnt || 1) - (invIt.sellCnt || 0);
            if (curUsable > maxKeep) {
              invIt.sellCnt = Math.max(0, (invIt.cnt || 1) - maxKeep);
            }
          }
          if (isEnhanceScroll(clean) || isBlessPrefixScroll(clean)) {
            usableScrollMap.set(clean, Math.max(0, (invIt.cnt || 1) - (invIt.sellCnt || 0)));
            totalScrollMap.set(clean, invIt.cnt || 1);
          }
        }
      }
      bagQtyMap.set(clean, (bagQtyMap.get(clean) || 0) + buyCnt);
      if (craftNeedSet.has(clean) && (bagQtyMap.get(clean) || 0) >= (craftNeedQty.get(clean) || 1)) {
        craftNeedSet.delete(clean);
      }
      listing.status = 'sold';
      this._recordTrade(listing, ch.name, finalPrice, tax, net);
      tickTrades.push({ buyer: ch.name, seller: listing.sellerName, item: listing.item.n, price: finalPrice });
      boughtCount++;
      if (boughtCount >= 3) break;
    }

    if (standalone) {
      this.market.list = this.market.list.filter(l => l.status === 'open');
    }
  }

  _syncBestEquippedDoll(ch) {
    if (!Array.isArray(ch.dollBag)) ch.dollBag = ch.doll ? [ch.doll] : [];
    if (ch.doll && ch.dollBag.length === 0) ch.dollBag.push(ch.doll);
    if (!ch.dollBag.length) return;
    let best = ch.dollBag[0];
    for (const d of ch.dollBag) {
      if ((d.g || 1) > (best.g || 1)) best = d;
    }
    ch.doll = best;
  }

  _botDrawDoll(ch, rng) {
    const tierW = this.gd.dollCfg.tierW;
    const total = Object.values(tierW).reduce((a, b) => a + b, 0);
    let r = rng() * total;
    let tier = 1;
    for (const [g, w] of Object.entries(tierW)) {
      r -= w;
      if (r <= 0) { tier = +g; break; }
    }
    const pool = this.gd.dolls.filter(d => d.g === tier);
    if (!pool.length) return;
    const picked = pool[Math.floor(rng() * pool.length)];
    ch.gold -= 2000000;
    if (!Array.isArray(ch.dollBag)) ch.dollBag = ch.doll ? [ch.doll] : [];
    ch.dollBag.push({ id: picked.id, n: picked.n, g: picked.g });
    this._syncBestEquippedDoll(ch);
    this._pushEvent(`【魔法娃娃】${ch.name} 抽到了 ${picked.n}（${picked.g}階）！`);
  }

  _trySynthDolls(ch, rng) {
    if (!Array.isArray(ch.dollBag) || ch.dollBag.length < 4) return;
    const cfg = this.gd.dollCfg || {};
    const need = cfg.synthNeed || 4;
    const refund = cfg.synthRefund || 1;
    for (let tier = 1; tier <= 4; tier++) {
      let guard = 0;
      while (guard++ < 4) {
        const fee = tier * 1000000;
        if (ch.gold < fee) break;
        const idxs = [];
        for (let i = 0; i < ch.dollBag.length; i++) {
          if ((ch.dollBag[i]?.g || 1) === tier) {
            idxs.push(i);
            if (idxs.length >= need) break;
          }
        }
        if (idxs.length < need) break;
        const nextPool = (this.gd.dolls || []).filter(d => d.g === tier + 1);
        if (!nextPool.length) break;

        ch.gold -= fee;
        let sampleRefund = null;
        for (let k = idxs.length - 1; k >= 0; k--) {
          const rem = ch.dollBag.splice(idxs[k], 1)[0];
          if (!sampleRefund && rem) sampleRefund = rem;
        }
        const rate = cfg.synthRate?.[String(tier)] ?? 0.25;
        if (rng() < rate) {
          const up = nextPool[Math.floor(rng() * nextPool.length)];
          ch.dollBag.push({ id: up.id, n: up.n, g: up.g });
          if (up.g >= 4) {
            this._pushEvent(`【娃娃合成】${ch.name} 4合1成功合成「${up.n}」（${up.g}階）！`);
          }
        } else {
          for (let f = 0; f < refund && sampleRefund; f++) {
            ch.dollBag.push(Object.assign({}, sampleRefund));
          }
        }
      }
    }
    this._syncBestEquippedDoll(ch);
  }

  _distributeRebirthSpoils(donors, rng) {
    let totalGold = 0;
    const scrollTotals = new Map();
    const isRebirthScroll = (clean) => isEnhanceScroll(clean)
      || isBlessPrefixScroll(clean)
      || /^(解除詛咒的卷軸|精煉的 對(武器|盔甲|飾品)施法的卷軸)$/.test(clean);

    for (const b of donors) {
      const ch = b.char;
      totalGold += Math.max(0, Math.round(ch.gold || 0));
      for (const it of (ch.inv || [])) {
        if (!it) continue;
        const clean = cleanItemName(it.n);
        if (!isRebirthScroll(clean)) continue;
        const cnt = Math.max(1, it.cnt || 1);
        scrollTotals.set(clean, (scrollTotals.get(clean) || 0) + cnt);
      }
    }

    const gamblers = this.bots.filter(b => b.char.personality === 'gambler');
    const nG = gamblers.length;
    let totalScrolls = 0;
    for (const q of scrollTotals.values()) totalScrolls += q;
    if (nG === 0) return { totalGold, totalScrolls, perGold: 0, gamblerCount: 0 };

    const perGold = Math.round(totalGold / nG);
    if (perGold > 0) {
      for (const g of gamblers) g.char.gold = (g.char.gold || 0) + perGold;
    }

    for (const [scrollName, qty] of scrollTotals) {
      const perCnt = Math.round(qty / nG);
      if (perCnt > 0) {
        for (const g of gamblers) {
          addItemToInv(this.gd, g.char, scrollName, perCnt);
          const invIt = g.char.inv.find(x => cleanItemName(x.n) === scrollName);
          if (invIt) invIt.decidedCnt = Math.max(invIt.decidedCnt || 0, (invIt.decidedCnt || 0) + perCnt);
        }
      } else if (qty > 0) {
        const idxPool = gamblers.map((_, idx) => idx);
        for (let i = idxPool.length - 1; i > 0; i--) {
          const j = Math.floor(rng() * (i + 1));
          [idxPool[i], idxPool[j]] = [idxPool[j], idxPool[i]];
        }
        for (let k = 0; k < Math.min(qty, nG); k++) {
          const g = gamblers[idxPool[k]];
          addItemToInv(this.gd, g.char, scrollName, 1);
          const invIt = g.char.inv.find(x => cleanItemName(x.n) === scrollName);
          if (invIt) invIt.decidedCnt = Math.max(invIt.decidedCnt || 0, (invIt.decidedCnt || 0) + 1);
        }
      }
    }
    return { totalGold, totalScrolls, perGold, gamblerCount: nG };
  }

  _rebirthBotChar(bot, rng, traceLabel, addTraceNote) {
    const ch = bot.char;
    const nextRebirth = (ch.rebirths || 0) + 1;
    const fresh = createBotChar(this.gd, {
      name: ch.name,
      cls: ch.cls,
      rawCls: ch.rawCls || ('m_' + ch.cls),
      alloc: ch.alloc || CLASS_STARTER_ALLOC[ch.cls],
      personality: ch.personality || 'balanced',
      rng
    });
    fresh.rebirths = nextRebirth;
    if (ch.basicMatFarmer) fresh.basicMatFarmer = true;
    if (ch.pledgeId) {
      fresh.pledgeId = ch.pledgeId;
      fresh.pledgeName = ch.pledgeName || '';
    }
    fresh.gold = 50000;
    fresh.tickLogs = ch.tickLogs || [];
    fresh.levelLogs = ch.levelLogs || [];
    bot.char = fresh;
    recalcCharStats(this.gd, fresh);
    if (addTraceNote) addTraceNote(fresh.name, traceLabel || `第${nextRebirth}次轉生`);
    return fresh;
  }

  _tryGraduateAt80(bot, rng, addTraceNote) {
    const ch = bot.char;
    if ((ch.level || 1) < 80 || rng() >= 0.08) return false;
    const spoils = this._distributeRebirthSpoils([bot], rng);
    const fresh = this._rebirthBotChar(bot, rng, `第${(ch.rebirths || 0) + 1}次轉生`, addTraceNote);
    this._pushEvent(`【滿級轉生】${fresh.name} 達成 Lv.80 光榮引退（第 ${fresh.rebirths} 次轉生），將 ${spoils.totalGold.toLocaleString()} 金幣與 ${spoils.totalScrolls} 張卷軸轉交衝裝賭徒，以 Lv.1 重新出發！`);
    return true;
  }

  _runMerchantGamblerTax(rng, addTraceNote) {
    const gamblers = this.bots.filter(b => b.char.personality === 'gambler');
    if (!gamblers.length) return;
    const payers = this.bots.filter(b => b.char.personality === 'merchant' && (b.char.gold || 0) > 80000000);
    if (!payers.length) return;
    let totalSponsor = 0;
    for (const p of payers) {
      p.char.gold -= 3000000;
      totalSponsor += 3000000;
      if (addTraceNote) addTraceNote(p.char.name, '贊助賭徒300萬');
    }
    const perGold = Math.round(totalSponsor / gamblers.length);
    for (const g of gamblers) {
      g.char.gold = (g.char.gold || 0) + perGold;
    }
    this._pushEvent(`【商人贊助】第 ${this.tick} Tick 有 ${payers.length} 位奇岩商人金幣超過 8,000 萬，各捐出 300 萬（共 ${(totalSponsor / 10000).toLocaleString()} 萬）均分給 ${gamblers.length} 位衝裝賭徒（每人 +${perGold.toLocaleString()}）！`);
  }

  _runPeriodicRebirth(rng, addTraceNote, excludeAccounts = null) {
    const pickSample = (pers, count) => {
      const allInPers = this.bots
        .filter(b => b.char.personality === pers)
        .map(b => ({ b, pow: calcPower(this.gd, b.char) }))
        .sort((a, b) => (b.pow - a.pow) || a.b.account.localeCompare(b.b.account));
      const exemptCnt = Math.ceil(allInPers.length * 0.2);
      const pool = allInPers
        .slice(exemptCnt)
        .map(x => x.b)
        .filter(b => !excludeAccounts || !excludeAccounts.has(b.account));
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
      }
      return pool.slice(0, count);
    };
    const picked = [
      ...pickSample('balanced', 4),
      ...pickSample('conservative', 4),
      ...pickSample('grinder', 1)
    ];
    if (!picked.length) return;
    const names = picked.map(b => b.char.name);
    const spoils = this._distributeRebirthSpoils(picked, rng);
    for (const b of picked) {
      this._rebirthBotChar(b, rng, `週期重生(第${(b.char.rebirths || 0) + 1}次)`, addTraceNote);
    }
    this._pushEvent(`【週期重生】第 ${this.tick} Tick 抽出冒險者4、農夫4、肝帝1（${names.join('、')}）清空重生，將 ${spoils.totalGold.toLocaleString()} 金幣（賭徒均分 +${spoils.perGold.toLocaleString()}）與 ${spoils.totalScrolls} 張卷軸轉交衝裝賭徒！`);
  }

  _getPandoraPool() {
    if (this._pandoraPool) return this._pandoraPool;
    const resolveKey = name => {
      const clean = cleanItemName(name);
      if (this.gd.items[name]) return name;
      if (this.gd.items[clean]) return clean;
      if (this.gd.items['★' + clean]) return '★' + clean;
      return null;
    };
    const rawTiers = [
      { label: '普通', pct: 80.79, items: ['大盾牌', '小盾牌', '小藤甲', '手套', '木甲', '木盾', '木製的夾克', '皮夾克', '皮長靴', '皮盾牌', '皮背心', '皮涼鞋', '皮盔甲', '皮帽子', '皮頭盔', '抗魔法斗篷', '抗魔法頭盔', '侏儒斗篷', '侏儒圓盾', '侏儒鐵盔', '長靴', '阿克海盾牌', '短統靴', '硬皮背心', '精靈斗篷', '精靈皮盔', '精靈盾牌', '綿質長袍', '銀釘皮甲', '銀釘皮盾', '銀釘皮背心', '銀釘皮涼鞋', '銀釘皮帽', '歐西斯斗篷', '歐西斯頭盔', '歐西斯環甲', '歐西斯鏈甲', '骷髏盾牌', '骷髏盔甲', '骷髏頭盔', '頭盔', '環甲', '騎士面甲', '鏈甲', '鱗甲', '鬥犬之牙', '獵犬之牙', '元素石', '白色布料', '皮革', '皮帶', '安特的樹皮', '安特的樹枝', '米索莉金屬板', '米索莉線', '芮克妮的蛻皮', '芮克妮的網', '金屬塊', '紅色布料', '紅寶石', '純粹的米索莉塊', '骨頭碎片', '高級皮革', '粗糙的米索莉塊', '奧里哈魯根', '奧里哈魯根金屬板', '對盔甲施法的卷軸', '精靈水晶(地面障礙)', '精靈水晶(釋放元素)', '精靈玉', '精靈羽翼', '精靈粉末', '綠寶石', '潘的鬃毛', '線', '藍色布料', '藍寶石', '蘑菇汁', '魔法書(木乃伊的詛咒)', '魔法書(加速術)', '魔法書(弱化術)', '魔法書(迷魅術)', '魔法書(高級治癒術)', '魔法書(造屍術)', '魔法書(黑闇之影)', '魔法書(緩速術)', '魔法書(壞物術)', '魔法書(魔力奪取)', '魔法笛子', '鑽石', '匕首', '三叉戟', '小侏儒短劍', '弓', '巴迪須', '木棒', '弗萊爾', '矛', '吉薩', '亞連', '侏儒鐵斧', '帕提森', '斧', '長劍的劍身', '侵略者之劍', '美基魔法杖', '柴刀', '釘錘', '短弓', '短劍', '短劍的劍身', '奧里哈魯根的劍身', '槍', '精靈匕首', '精靈弓', '精靈之矛', '精靈短劍', '銀劍', '歐西斯匕首', '歐西斯弓', '歐西斯之矛', '歐西斯短劍', '潘的角', '戰斧', '戰錘', '橡木魔法杖', '闊劍', '覆上米索莉的角', '覆上奧里哈魯根的角', '彎刀'] },
      { label: '優良', pct: 10.67, items: ['T恤', '皮甲', '抗魔法鏈甲', '法師之帽', '法師長袍', '金屬盔甲', '青銅盔甲', '保護者斗篷', '塔盾', '精靈鏈甲', '精靈護胸金屬板', '藤甲', '阿西塔基奧的灰燼', '品質紅寶石', '品質綠寶石', '品質藍寶石', '品質鑽石', '對武器施法的卷軸', '精靈水晶(魔法消除)', '魔法書(全部治癒術)', '魔法書(沉睡之霧)', '魔法書(狂暴術)', '魔法書(疾病術)', '魔法書(強力加速術)', '魔法書(通暢氣脈術)', '魔法書(聖潔之光)', '魔法書(魔法封印)', '魔法書(體力回復術)', '巨斧', '巫術魔法杖', '法丘', '長劍', '流星錘', '戟', '銀長劍', '露西錘'] },
      { label: '精良', pct: 4.22, items: ['保護者手套', '紅騎士盾牌', '紅騎士頭巾', '腕甲', '精靈T恤', '精靈敏捷頭盔', '精靈體質頭盔', '銀騎士之盾', '鋼鐵手套', '鋼鐵金屬盔甲', '鋼鐵長靴', '鋼鐵盾牌', '鋼鐵頭盔', '魔法能量之書', '老舊的身體腰帶', '老舊的精神腰帶', '老舊的靈魂腰帶', '妖魔戰士項鍊', '勝利之牙', '光明的鱗片', '精靈水晶(召喚屬性精靈)', '精靈水晶(風之疾走)', '精靈水晶(暴風神射)', '魔法書(冰矛圍籬)', '魔法書(地裂術)', '魔法書(冥想術)', '魔法書(魔法屏障)', '大馬士革刀', '水晶魔杖', '紅騎士之劍', '細劍', '銀斧', '獵人之弓', '高品質紅寶石', '高品質綠寶石', '高品質藍寶石', '高品質鑽石', '力量魔法杖', '十字弓', '尤米弓', '狂戰士斧', '貝卡合金', '武士刀', '瑟魯基之劍', '瑪那魔杖', '骰子匕首', '鎖子甲破壞者'] },
      { label: '稀有', pct: 3.9, items: ['力量手套', '力量魔法頭盔', '水晶手套', '水晶盔甲', '艾爾穆的祝福', '治癒魔法頭盔', '敏捷魔法頭盔', '瑪那斗篷', '精靈金屬盔甲', '多羅皮帶', '身體腰帶', '勇敢皮帶', '黃金之牙', '精神腰帶', '靈魂腰帶', '人魚之鱗', '水龍鱗', '火龍鱗', '地龍鱗', '技術書(堅固防護)', '技術書(增幅防禦)', '技術書(衝擊之暈)', '風龍鱗', '食人巨魔的血', '純白的萬能藥', '黑暗精靈水晶(迴避提升)', '黑暗精靈水晶(暗影之牙)', '黑暗精靈水晶(暗影閃避)', '黑暗精靈水晶(會心一擊)', '黑暗精靈水晶(燃燒鬥志)', '對飾品施法的卷軸', '精靈水晶(三重矢)', '精靈水晶(大地的祝福)', '精靈水晶(大地屏障)', '精靈水晶(生命之泉)', '精靈水晶(生命的祝福)', '精靈水晶(封印禁地)', '精靈水晶(舞躍之火)', '精靈水晶(魂體轉換)', '精靈水晶(暴風之眼)', '賦予武器祝福卷軸', '賦予盔甲祝福卷軸', '賦予飾品祝福卷軸', '魔法書(神聖疾走)', '魔法書(雷霆風暴)', '魔法書(震裂術)', '魔法書(魔法相消術)', '魔法書(體魄強健術)', '雙手劍', '技術書(尖刺盔甲)', '黑暗精靈水晶(雙重破壞)', '精靈水晶(召喚強力屬性精靈)', '精靈水晶(烈炎武器)', '精靈水晶(烈焰之魂)', '精靈水晶(鋼鐵防護)', '精靈水晶(屬性之火)', '魔法書(火風暴)', '魔法書(召喚術)', '魔法書(冰雪暴)', '魔法書(聖結界)', '魔法書(龍捲風)', '武官雙手劍', '武官護鎧', '武官長靴', '武官手套', '神官法袍', '神官頭飾', '神官斗篷', '神官長靴', '神官手套'] },
      { label: '★傳說', pct: 0.43, items: ['反射之盾', '巴土瑟之帽', '水龍鱗盔甲', '火龍鱗盔甲', '卡士柏之帽', '伊娃之盾', '地龍鱗盔甲', '死亡騎士手套', '死亡騎士長靴', '死亡騎士盔甲', '死亡騎士頭盔', '西瑪之帽', '克特手套', '克特長靴', '克特盔甲', '克特頭盔', '風龍鱗盔甲', '馬庫爾之帽', '惡魔手套', '惡魔長靴', '惡魔盔甲', '惡魔頭盔', '黑長者長袍', '黑長者涼鞋', '隱身斗篷', '力量項鍊', '光明身體腰帶', '光明精神腰帶', '光明靈魂腰帶', '守護皮帶', '守護戒指', '守護項鍊', '抗魔皮帶', '抗魔戒指', '抗魔項鍊', '長老項鍊', '長者戒指', '敏捷項鍊', '智力項鍊', '傳送控制戒指', '滅魔戒指', '精神項鍊', '歐吉皮帶', '鋼鐵之牙', '變形控制戒指', '體質項鍊', '古代的卷軸', '技術書(反擊屏障)', '祝福的 對武器施法的卷軸', '祝福的 對盔甲施法的卷軸', '魔法書(究極光裂術)', '魔法書(返生術)', '魔法書(流星雨)', '魔法書(隱身術)', '魔法書(靈魂昇華)', '熾炎天使弓', '召喚控制戒指'] }
    ];
    this._pandoraPool = rawTiers.map(t => ({
      label: t.label,
      pct: t.pct,
      items: t.items.map(resolveKey).filter(Boolean)
    }));
    return this._pandoraPool;
  }

  _botDrawPandora10(ch, rng, addTraceNote) {
    const tiers = this._getPandoraPool();
    const totalPct = tiers.reduce((s, t) => s + t.pct, 0);
    ch.gold -= 3000000;
    ch.gachaCount = (ch.gachaCount || 0) + 10;

    const highlights = [];
    for (let draw = 0; draw < 10; draw++) {
      let r = rng() * totalPct;
      let ti = 0;
      for (; ti < tiers.length - 1; ti++) {
        r -= tiers[ti].pct;
        if (r <= 0) break;
      }
      const bucket = tiers[ti];
      if (!bucket.items.length) continue;
      const picked = bucket.items[Math.floor(rng() * bucket.items.length)];
      addItemToInv(this.gd, ch, picked, 1);
      if (ti >= 3) highlights.push(picked);
    }

    if (highlights.length) {
      this._pushEvent(`【潘朵拉十連】${ch.name} 花費 300 萬進行十連抽，獲得「${highlights.join('、')}」！`);
    } else if (addTraceNote) {
      addTraceNote(ch.name, '潘朵拉十連');
    }
  }

  _runWorldBossRaid(rng) {
    const WORLD_BOSSES_MID = [
      { n: '西瑪', lv: 42, hp: 400000, req: 50, drops: [['保護者斗篷', 0], ['長靴', 0], ['西瑪之帽', 1], ['力量項鍊', 1], ['對武器施法的卷軸', 0], ['對盔甲施法的卷軸', 0], ['對飾品施法的卷軸', 0], ['魔法寶石', 0], ['鑽石', 0], ['品質鑽石', 0], ['高品質鑽石', 0], ['魔法書(通暢氣脈術)', 0], ['魔法書(加速術)', 0], ['藍色藥水', 0], ['魔法書(強力加速術)', 0], ['精靈水晶(暴風之眼)', 0], ['魔法書(弱化術)', 0], ['祝福的 對武器施法的卷軸', 1], ['祝福的 對盔甲施法的卷軸', 1], ['BOSS結晶', 0]] },
      { n: '巴土瑟', lv: 43, hp: 400000, req: 50, drops: [['保護者斗篷', 0], ['長靴', 0], ['巴土瑟之帽', 1], ['變形控制戒指', 1], ['智力項鍊', 1], ['對武器施法的卷軸', 0], ['對盔甲施法的卷軸', 0], ['對飾品施法的卷軸', 0], ['魔法寶石', 0], ['綠寶石', 0], ['品質綠寶石', 0], ['高品質綠寶石', 0], ['魔法書(魔法相消術)', 0], ['藍色藥水', 0], ['魔法書(震裂術)', 0], ['精靈水晶(地面障礙)', 0], ['精靈水晶(大地的祝福)', 0], ['祝福的 對武器施法的卷軸', 1], ['祝福的 對盔甲施法的卷軸', 1], ['BOSS結晶', 0]] },
      { n: '卡士柏', lv: 44, hp: 400000, req: 50, drops: [['保護者斗篷', 0], ['長靴', 0], ['卡士柏之帽', 1], ['變形控制戒指', 1], ['力量項鍊', 1], ['對武器施法的卷軸', 0], ['對盔甲施法的卷軸', 0], ['對飾品施法的卷軸', 0], ['魔法寶石', 0], ['紅寶石', 0], ['品質紅寶石', 0], ['高品質紅寶石', 0], ['魔法書(燃燒的火球)', 0], ['藍色藥水', 0], ['精靈水晶(舞躍之火)', 0], ['精靈水晶(大地屏障)', 0], ['魔法書(烈炎術)', 0], ['祝福的 對武器施法的卷軸', 1], ['祝福的 對盔甲施法的卷軸', 1], ['BOSS結晶', 0]] },
      { n: '馬庫爾', lv: 45, hp: 400000, req: 50, drops: [['保護者斗篷', 0], ['長靴', 0], ['馬庫爾之帽', 1], ['傳送控制戒指', 1], ['力量項鍊', 1], ['對武器施法的卷軸', 0], ['對盔甲施法的卷軸', 0], ['對飾品施法的卷軸', 0], ['魔法寶石', 0], ['藍寶石', 0], ['品質藍寶石', 0], ['高品質藍寶石', 0], ['藍色藥水', 0], ['精靈水晶(魂體轉換)', 0], ['精靈水晶(生命之泉)', 0], ['祝福的 對武器施法的卷軸', 1], ['祝福的 對盔甲施法的卷軸', 1], ['BOSS結晶', 0]] },
      { n: '伊弗利特', lv: 45, hp: 400000, req: 50, drops: [['抗魔法鏈甲', 0], ['武士刀', 0], ['金屬盔甲', 0], ['鏈甲', 0], ['對武器施法的卷軸', 0], ['對盔甲施法的卷軸', 0], ['對飾品施法的卷軸', 0], ['品質鑽石', 0], ['高品質鑽石', 0], ['品質綠寶石', 0], ['高品質綠寶石', 0], ['品質紅寶石', 0], ['高品質紅寶石', 0], ['品質藍寶石', 0], ['高品質藍寶石', 0], ['魔法書(燃燒的火球)', 0], ['魔法書(通暢氣脈術)', 0], ['魔法書(體魄強健術)', 0], ['魔法書(魔法相消術)', 0], ['藍色藥水', 0], ['魔法書(火風暴)', 1], ['精靈水晶(魔法消除)', 0], ['精靈水晶(三重矢)', 0], ['魔法書(烈炎術)', 0], ['精靈水晶(屬性之火)', 1], ['祝福的 對武器施法的卷軸', 1], ['祝福的 對盔甲施法的卷軸', 1], ['BOSS結晶', 0]] },
      { n: '歐林你這個背叛者', lv: 45, hp: 1600000, req: 45, drops: [['保護者斗篷', 0], ['長靴', 0], ['西瑪之帽', 1], ['力量項鍊', 1], ['對武器施法的卷軸', 0], ['對盔甲施法的卷軸', 0], ['對飾品施法的卷軸', 0], ['魔法寶石', 0], ['鑽石', 0], ['品質鑽石', 0], ['高品質鑽石', 0], ['魔法書(通暢氣脈術)', 0], ['魔法書(加速術)', 0], ['藍色藥水', 0], ['魔法書(強力加速術)', 0], ['精靈水晶(暴風之眼)', 0], ['魔法書(弱化術)', 0], ['祝福的 對武器施法的卷軸', 1], ['祝福的 對盔甲施法的卷軸', 1], ['BOSS結晶', 0], ['巴土瑟之帽', 1], ['變形控制戒指', 1], ['智力項鍊', 1], ['綠寶石', 0], ['品質綠寶石', 0], ['高品質綠寶石', 0], ['魔法書(魔法相消術)', 0], ['魔法書(震裂術)', 0], ['精靈水晶(地面障礙)', 0], ['精靈水晶(大地的祝福)', 0], ['卡士柏之帽', 1], ['紅寶石', 0], ['品質紅寶石', 0], ['高品質紅寶石', 0], ['魔法書(燃燒的火球)', 0], ['精靈水晶(舞躍之火)', 0], ['精靈水晶(大地屏障)', 0], ['魔法書(烈炎術)', 0], ['馬庫爾之帽', 1], ['傳送控制戒指', 1], ['藍寶石', 0], ['品質藍寶石', 0], ['高品質藍寶石', 0], ['精靈水晶(魂體轉換)', 0], ['精靈水晶(生命之泉)', 0]] },
      { n: '飛龍', lv: 48, hp: 400000, req: 45, drops: [['飛龍的爪子', 0], ['自我加速藥水', 0], ['對武器施法的卷軸', 0], ['對盔甲施法的卷軸', 0], ['對飾品施法的卷軸', 0], ['魔法寶石', 0], ['鑽石', 0], ['品質鑽石', 0], ['高品質鑽石', 0], ['綠寶石', 0], ['品質綠寶石', 0], ['高品質綠寶石', 0], ['紅寶石', 0], ['品質紅寶石', 0], ['高品質紅寶石', 0], ['藍寶石', 0], ['品質藍寶石', 0], ['高品質藍寶石', 0], ['魔法書(神聖疾走)', 0], ['藍色藥水', 0], ['魔法書(震裂術)', 0], ['精靈水晶(魔法消除)', 0], ['精靈水晶(暴風之眼)', 0], ['精靈水晶(三重矢)', 0], ['精靈水晶(屬性之火)', 1], ['祝福的 對武器施法的卷軸', 1], ['祝福的 對盔甲施法的卷軸', 1], ['BOSS結晶', 0]] },
      { n: '龍之谷雙龍', lv: 48, hp: 600000, req: 45, drops: [['飛龍的爪子', 0], ['自我加速藥水', 0], ['對武器施法的卷軸', 0], ['對盔甲施法的卷軸', 0], ['對飾品施法的卷軸', 0], ['魔法寶石', 0], ['鑽石', 0], ['品質鑽石', 0], ['高品質鑽石', 0], ['綠寶石', 0], ['品質綠寶石', 0], ['高品質綠寶石', 0], ['紅寶石', 0], ['品質紅寶石', 0], ['高品質紅寶石', 0], ['藍寶石', 0], ['品質藍寶石', 0], ['高品質藍寶石', 0], ['魔法書(神聖疾走)', 0], ['藍色藥水', 0], ['魔法書(震裂術)', 0], ['精靈水晶(魔法消除)', 0], ['精靈水晶(暴風之眼)', 0], ['精靈水晶(三重矢)', 0], ['精靈水晶(屬性之火)', 1], ['祝福的 對武器施法的卷軸', 1], ['祝福的 對盔甲施法的卷軸', 1], ['BOSS結晶', 0]] },
      { n: '黑長者', lv: 50, hp: 500000, req: 50, drops: [['抗魔法斗篷', 0], ['手套', 0], ['黑長者長袍', 1], ['黑長者涼鞋', 1], ['精神腰帶', 0], ['對武器施法的卷軸', 0], ['對盔甲施法的卷軸', 0], ['對飾品施法的卷軸', 0], ['魔法寶石', 0], ['魔法書(極道落雷)', 0], ['魔法書(迷魅術)', 0], ['魔法書(體魄強健術)', 0], ['藍色藥水', 0], ['魔法書(冰錐)', 0], ['精靈玉', 0], ['精靈水晶(魂體轉換)', 0], ['精靈水晶(生命之泉)', 0], ['祝福的 對武器施法的卷軸', 1], ['祝福的 對盔甲施法的卷軸', 1], ['BOSS結晶', 0]] },
      { n: '變形怪首領', lv: 50, hp: 500000, req: 50, drops: [['雙手劍', 0], ['力量魔法杖', 0], ['青銅盔甲', 0], ['對武器施法的卷軸', 0], ['對盔甲施法的卷軸', 0], ['對飾品施法的卷軸', 0], ['魔法書(召喚術)', 1], ['精靈水晶(魔法消除)', 0], ['技術書(衝擊之暈)', 0], ['技術書(增幅防禦)', 0], ['技術書(尖刺盔甲)', 1], ['技術書(堅固防護)', 0], ['變形怪的血', 0], ['祝福的 對武器施法的卷軸', 1], ['祝福的 對盔甲施法的卷軸', 1], ['BOSS結晶', 0]] },
      { n: '巴風特', lv: 50, hp: 500000, req: 50, drops: [['武士刀', 0], ['雙手劍', 0], ['金屬盔甲', 0], ['隱身斗篷', 1], ['手套', 0], ['傳送控制戒指', 1], ['老舊的身體腰帶', 0], ['老舊的靈魂腰帶', 0], ['身體腰帶', 0], ['靈魂腰帶', 0], ['自我加速藥水', 0], ['對武器施法的卷軸', 0], ['對盔甲施法的卷軸', 0], ['對飾品施法的卷軸', 0], ['魔法寶石', 0], ['鑽石', 0], ['品質鑽石', 0], ['高品質鑽石', 0], ['綠寶石', 0], ['品質綠寶石', 0], ['高品質綠寶石', 0], ['品質藍寶石', 0], ['高品質藍寶石', 0], ['魔法書(迷魅術)', 0], ['魔法書(地裂術)', 0], ['魔法書(召喚術)', 1], ['魔法書(岩牢)', 0], ['魔法書(震裂術)', 0], ['精靈玉', 0], ['精靈水晶(舞躍之火)', 0], ['魔法書(魔法屏障)', 0], ['魔法書(弱化術)', 0], ['魔法書(祝福魔法武器)', 0], ['祝福的 對盔甲施法的卷軸', 1], ['祝福的 對武器施法的卷軸', 1], ['BOSS結晶', 0]] },
      { n: '克特', lv: 51, hp: 500000, req: 50, drops: [['貝卡合金', 0], ['武士刀', 0], ['長劍', 0], ['雙手劍', 0], ['青銅盔甲', 0], ['T恤', 0], ['保護者斗篷', 0], ['大盾牌', 0], ['反射之盾', 1], ['長靴', 0], ['手套', 0], ['銀騎士之盾', 0], ['克特手套', 1], ['克特盔甲', 1], ['克特長靴', 1], ['克特頭盔', 1], ['對武器施法的卷軸', 0], ['對盔甲施法的卷軸', 0], ['對飾品施法的卷軸', 0], ['藍色藥水', 0], ['魔法書(狂暴術)', 0], ['技術書(衝擊之暈)', 0], ['技術書(增幅防禦)', 0], ['技術書(尖刺盔甲)', 1], ['技術書(堅固防護)', 0], ['祝福的 對盔甲施法的卷軸', 1], ['祝福的 對武器施法的卷軸', 1], ['BOSS結晶', 0]] },
      { n: '死亡騎士', lv: 52, hp: 500000, req: 50, drops: [['武士刀', 0], ['雙手劍', 0], ['骰子匕首', 0], ['金屬盔甲', 0], ['隱身斗篷', 1], ['手套', 0], ['死亡騎士手套', 1], ['死亡騎士盔甲', 1], ['死亡騎士長靴', 1], ['死亡騎士頭盔', 1], ['變形控制戒指', 1], ['力量項鍊', 1], ['老舊的精神腰帶', 0], ['老舊的靈魂腰帶', 0], ['精神腰帶', 0], ['靈魂腰帶', 0], ['對武器施法的卷軸', 0], ['對盔甲施法的卷軸', 0], ['對飾品施法的卷軸', 0], ['品質鑽石', 0], ['高品質鑽石', 0], ['魔法書(造屍術)', 0], ['魔法書(龍捲風)', 1], ['魔法書(返生術)', 1], ['魔法書(疾病術)', 0], ['技術書(堅固防護)', 0], ['魔法書(烈炎術)', 0], ['精靈水晶(烈焰之魂)', 1], ['祝福的 對盔甲施法的卷軸', 1], ['祝福的 對武器施法的卷軸', 1], ['黑暗精靈水晶(雙重破壞)', 1], ['BOSS結晶', 0]] }
    ];
    const WORLD_BOSSES_HIGH = [
      { n: '冰之女王', lv: 56, hp: 500000, req: 50, drops: [['隱身斗篷', 1], ['鏈甲', 0], ['水晶手套', 0], ['傳送控制戒指', 1], ['智力項鍊', 1], ['精神項鍊', 1], ['老舊的精神腰帶', 0], ['老舊的靈魂腰帶', 0], ['精神腰帶', 0], ['靈魂腰帶', 0], ['自我加速藥水', 0], ['對武器施法的卷軸', 0], ['對盔甲施法的卷軸', 0], ['復活卷軸', 0], ['魔法寶石', 0], ['鑽石', 0], ['品質鑽石', 0], ['魔法書(召喚術)', 1], ['魔法書(隱身術)', 1], ['慎重藥水', 0], ['藍色藥水', 0], ['魔法書(火風暴)', 1], ['精靈玉', 0], ['精靈水晶(風之疾走)', 0], ['精靈水晶(生命之泉)', 0], ['精靈水晶(生命的祝福)', 0], ['精靈水晶(鋼鐵防護)', 1], ['魔法書(魔法屏障)', 0], ['魔法書(黑闇之影)', 0], ['魔法書(魔法封印)', 0], ['祝福的 對武器施法的卷軸', 1], ['祝福的 對盔甲施法的卷軸', 1], ['幽暗鋼爪', 0], ['幽暗雙刀', 0], ['幽暗十字弓', 0], ['BOSS結晶', 0]] },
      { n: '巨蟻女皇', lv: 57, hp: 500000, req: 50, drops: [['抗魔法鏈甲', 0], ['武士刀', 0], ['金屬盔甲', 0], ['鏈甲', 0], ['力量魔法頭盔', 0], ['體質項鍊', 1], ['老舊的身體腰帶', 0], ['身體腰帶', 0], ['自我加速藥水', 0], ['對武器施法的卷軸', 0], ['對盔甲施法的卷軸', 0], ['對飾品施法的卷軸', 0], ['魔法寶石', 0], ['綠寶石', 0], ['品質綠寶石', 0], ['高品質綠寶石', 0], ['紅寶石', 0], ['品質紅寶石', 0], ['高品質紅寶石', 0], ['魔法書(高級治癒術)', 0], ['魔法書(迷魅術)', 0], ['魔法書(地裂術)', 0], ['魔法書(體力回復術)', 0], ['藍色藥水', 0], ['魔法書(岩牢)', 0], ['魔法書(強力加速術)', 0], ['精靈玉', 0], ['精靈水晶(魔法消除)', 0], ['魔法書(黑闇之影)', 0], ['祝福的 對武器施法的卷軸', 1], ['祝福的 對盔甲施法的卷軸', 1], ['BOSS結晶', 0]] },
      { n: '不死鳥', lv: 59, hp: 500000, req: 50, drops: [['抗魔法鏈甲', 0], ['武士刀', 0], ['瑟魯基之劍', 0], ['金屬盔甲', 0], ['隱身斗篷', 1], ['鏈甲', 0], ['變形控制戒指', 1], ['力量項鍊', 1], ['敏捷項鍊', 1], ['老舊的精神腰帶', 0], ['老舊的靈魂腰帶', 0], ['精神腰帶', 0], ['靈魂腰帶', 0], ['自我加速藥水', 0], ['對武器施法的卷軸', 0], ['對盔甲施法的卷軸', 0], ['對飾品施法的卷軸', 0], ['高品質紅寶石', 0], ['魔法書(沉睡之霧)', 0], ['魔法書(聖結界)', 1], ['魔法書(流星雨)', 1], ['藍色藥水', 0], ['魔法書(火風暴)', 1], ['精靈水晶(舞躍之火)', 0], ['魔法書(烈炎術)', 0], ['祝福的 對武器施法的卷軸', 1], ['祝福的 對盔甲施法的卷軸', 1], ['BOSS結晶', 0]] },
      { n: '扭曲的潔尼斯女王', lv: 70, hp: 100000, req: 55, drops: [['守護皮帶', 1], ['水晶短劍', 0], ['武士刀', 0], ['雙手劍', 0], ['瑟魯基之劍', 0], ['隱身斗篷', 1], ['抗魔法鏈甲', 0], ['水晶盔甲', 0], ['金屬盔甲', 0], ['力量手套', 0], ['潔尼斯戒指', 0], ['老舊的精神腰帶', 0], ['精神腰帶', 0], ['對武器施法的卷軸', 0], ['對盔甲施法的卷軸', 0], ['祝福的 對武器施法的卷軸', 1], ['祝福的 對盔甲施法的卷軸', 1], ['黑暗精靈水晶(燃燒鬥志)', 0], ['BOSS結晶', 0]] }
    ];

    this.bossState = this.bossState || { nextMidTick: 8, nextHighTick: 18, totalKills: 0 };
    const resolveDropKey = (name) => {
      if (this.gd.items[name]) return name;
      if (this.gd.items['★' + name]) return '★' + name;
      return null;
    };

    const runSpawn = (pool, isHigh) => {
      const boss = pool[Math.floor(rng() * pool.length)];
      const minLv = Math.max(40, boss.req || 45);
      const eligible = this.bots.filter(b => b.char && (b.char.level || 1) >= minLv && b.char.personality !== 'merchant');
      if (eligible.length < 8) return false;

      // Sort strongest raiders to front and sample 8-15 raiders from top eligible tier
      eligible.sort((a, b) => (b.char.level - a.char.level) || (calcPower(this.gd, b.char) - calcPower(this.gd, a.char)));
      const cohort = eligible.slice(0, Math.min(eligible.length, 32));
      for (let i = cohort.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [cohort[i], cohort[j]] = [cohort[j], cohort[i]];
      }
      const targetRaiders = Math.min(cohort.length, 8 + Math.floor(rng() * 8));
      const raiders = cohort.slice(0, targetRaiders);

      const bossMon = { n: boss.n, lv: boss.lv, hp: boss.hp, ac: -Math.floor(boss.lv / 2), atk: boss.lv * 2 };
      const raidDps = raiders.reduce((sum, b) => sum + expectedMonsterDPS(this.gd, b.char, bossMon), 0);
      if (raidDps * 2400 < boss.hp) {
        this._pushEvent(`【世界王逃脫】${raiders.map(b => b.char.name).slice(0, 3).join('、')} 等 ${raiders.length} 位玩家挑戰「${boss.n}」，因戰力不足遺憾撤退！`);
        return true;
      }

      const goldMul = this.cfg.multipliers.gold_mul ?? 1;
      const expMul = this.cfg.multipliers.exp_mul ?? 1;
      const wbDropMul = this.cfg.multipliers.wb_drop_mul ?? 1;
      const goldEach = Math.max(1000, Math.round(Math.min(600000, boss.hp * 0.08 * goldMul) / raiders.length));
      const expEach = Math.round((boss.lv * boss.lv * 160 * expMul) / raiders.length);
      for (const b of raiders) {
        b.char.gold = (b.char.gold || 0) + goldEach;
        b.char.exp = (b.char.exp || 0) + expEach;
      }

      const lootSummary = [];
      const crystals = boss.hp >= 1000000 ? 2 : 1;
      for (let ci = 0; ci < crystals; ci++) {
        const winner = raiders[Math.floor(rng() * raiders.length)];
        addItemToInv(this.gd, winner.char, 'BOSS結晶', 1);
        lootSummary.push('BOSS結晶');
      }

      const normalPool = boss.drops.filter(d => d[1] === 0 && d[0] !== 'BOSS結晶').map(d => resolveDropKey(d[0])).filter(Boolean);
      const rarePool = boss.drops.filter(d => d[1] === 1).map(d => resolveDropKey(d[0])).filter(Boolean);
      const pickWeighted = (pool) => {
        const weights = pool.map(it => Math.max(0.05, getItemDropMul(this.gd, this.cfg, it, true)));
        const sum = weights.reduce((a, b) => a + b, 0);
        let r = rng() * sum;
        for (let i = 0; i < pool.length; i++) {
          r -= weights[i];
          if (r <= 0) return pool[i];
        }
        return pool[pool.length - 1];
      };
      const normalRolls = Math.max(1, Math.round((2 + Math.floor(rng() * 3)) * Math.min(4, Math.sqrt(Math.max(1, wbDropMul)))));
      for (let ri = 0; ri < normalRolls && normalPool.length; ri++) {
        const item = pickWeighted(normalPool);
        const winner = raiders[Math.floor(rng() * raiders.length)];
        addItemToInv(this.gd, winner.char, item, 1);
        lootSummary.push(item);
      }
      const rareChance = Math.min(0.85, (isHigh ? 0.35 : 0.22) * Math.min(2.5, Math.sqrt(Math.max(1, wbDropMul))));
      if (rarePool.length && rng() < rareChance) {
        const rareItem = pickWeighted(rarePool);
        const winner = raiders[Math.floor(rng() * raiders.length)];
        addItemToInv(this.gd, winner.char, rareItem, 1);
        lootSummary.push(rareItem);
      }

      this.bossState.totalKills = (this.bossState.totalKills || 0) + 1;
      const leaders = raiders.slice(0, 3).map(b => b.char.name).join('、');
      this._pushEvent(`【世界王討伐】${leaders} 等 ${raiders.length} 位玩家聯手擊敗 Lv.${boss.lv}「${boss.n}」，獲得：${lootSummary.slice(0, 5).join('、')}！`);
      return true;
    };

    if (this.tick >= this.bossState.nextMidTick) {
      const okMid = runSpawn(WORLD_BOSSES_MID, false);
      this.bossState.nextMidTick = this.tick + (okMid ? (6 + Math.floor(rng() * 7)) : 4);
    }
    if (this.tick >= this.bossState.nextHighTick) {
      const okHigh = runSpawn(WORLD_BOSSES_HIGH, true);
      this.bossState.nextHighTick = this.tick + (okHigh ? (12 + Math.floor(rng() * 13)) : 6);
    }
  }

  getLeaderboard(kind = 'power') {
    const entries = this.bots.map(b => {
      const ch = b.char;
      const power = calcPower(this.gd, ch);
      const clsName = (this.gd.classes[ch.cls] || {}).n || ch.cls;
      const expPct = ch.expToNext ? +((ch.exp / ch.expToNext) * 100).toFixed(2) : 0;
      return {
        account: b.account,
        name: ch.name,
        cls: ch.cls,
        clsName,
        level: ch.level,
        gold: ch.gold,
        power,
        expPct,
        kills: ch.kills || 0,
        zone: ch.zone || 'zone_training'
      };
    });

    entries.sort((a, b) => {
      if (kind === 'level') return (b.level - a.level) || (b.expPct - a.expPct) || (b.power - a.power);
      if (kind === 'gold') return (b.gold - a.gold) || (b.power - a.power);
      return (b.power - a.power) || (b.level - a.level);
    });

    return entries.map((e, idx) => Object.assign({ rank: idx + 1 }, e));
  }

  _syncPledgeAurasToBots() {
    const pledgeById = new Map((this.pledges || []).map(p => [p.id, p]));
    for (const b of this.bots) {
      const ch = b.char;
      const p = ch.pledgeId ? pledgeById.get(ch.pledgeId) : null;
      if (!p) {
        delete ch._pledgeAuras;
        if (ch.pledgeId) {
          delete ch.pledgeId;
          delete ch.pledgeName;
        }
        continue;
      }
      ch.pledgeName = p.name;
      const bless = p.bless || {};
      ch._pledgeAuras = {
        precise: (bless.precise || 0) > this.tick,
        blaze: (bless.blaze || 0) > this.tick,
        brave: (bless.brave || 0) > this.tick,
        support: (bless.support || 0) > this.tick,
        dragonLv: (bless.dragon || 0) > this.tick ? (p.level || 1) : 0
      };
    }
  }

  _processPledgeEcosystem(rng) {
    this.pledges = Array.isArray(this.pledges) ? this.pledges : [];
    const botByName = new Map(this.bots.map(b => [b.char.name, b]));

    // 1. Establish up to 10 Major Pledges (cost 200,000g from eligible founders)
    if (this.pledges.length < MAJOR_PLEDGE_NAMES.length) {
      const existingNames = new Set(this.pledges.map(p => p.name));
      const candidates = this.bots
        .filter(b => !b.char.pledgeId && (b.char.gold || 0) >= PLEDGE_CREATE_COST + 30000)
        .sort((a, b) => ((b.char.level || 1) - (a.char.level || 1)) || ((b.char.gold || 0) - (a.char.gold || 0)));

      for (const pName of MAJOR_PLEDGE_NAMES) {
        if (this.pledges.length >= MAJOR_PLEDGE_NAMES.length) break;
        if (existingNames.has(pName)) continue;
        const founder = candidates.shift();
        if (!founder) break;
        founder.char.gold -= PLEDGE_CREATE_COST;
        const pid = `pledge_${String(this.pledges.length + 1).padStart(2, '0')}`;
        const p = {
          id: pid,
          name: pName,
          level: 1,
          exp: 0,
          master: founder.char.name,
          deputy: '',
          notice: `${pName} 歡迎冒險者加入，共同出資升級並開啟血盟光環！`,
          members: [{ name: founder.char.name, contrib: 20 }],
          bless: {},
          autoBless: ['dragon', 'brave', 'precise', 'support', 'blaze'],
          totalSpentGold: PLEDGE_CREATE_COST,
          createdTick: this.tick
        };
        founder.char.pledgeId = pid;
        founder.char.pledgeName = pName;
        this.pledges.push(p);
        existingNames.add(pName);
        this._pushEvent(`【十大血盟】${founder.char.name} 花費 200,000 金幣創立「${pName}」！`);
      }
    }

    // 2. Unpledged bots join one of the 10 Pledges that has open slots (cap = 8 + level)
    if (this.pledges.length > 0) {
      const openPledges = this.pledges.filter(p => (p.members?.length || 0) < (8 + (p.level || 1)));
      if (openPledges.length > 0) {
        for (const b of this.bots) {
          const ch = b.char;
          if (ch.pledgeId) continue;
          if ((ch.level || 1) < 10 && (ch.gold || 0) < 20000) continue;
          const avail = openPledges.filter(p => (p.members?.length || 0) < (8 + (p.level || 1)));
          if (!avail.length) break;
          // Slight personality affinity while keeping spread balanced
          const preferred = avail.slice().sort((a, b2) => (a.members.length - b2.members.length));
          const pool = preferred.slice(0, Math.min(3, preferred.length));
          const chosen = pool[Math.floor(rng() * pool.length)];
          chosen.members.push({ name: ch.name, contrib: 0 });
          ch.pledgeId = chosen.id;
          ch.pledgeName = chosen.name;
        }
      }
    }

    // 3. Upgrade Pledges by deducting bot surplus gold (10,000g = +1 exp) & activate gold-only auras
    for (const p of this.pledges) {
      p.bless = p.bless || {};
      for (const k of Object.keys(p.bless)) {
        if ((p.bless[k] || 0) <= this.tick) delete p.bless[k];
      }

      const memberBots = (p.members || [])
        .map(m => ({ meta: m, bot: botByName.get(m.name) }))
        .filter(x => x.bot);
      if (!memberBots.length) continue;

      if (!botByName.has(p.master)) {
        p.master = memberBots[0].bot.char.name;
      }

      // Invest surplus gold into Pledge EXP and level up
      if ((p.level || 1) < 5) {
        for (const { meta, bot } of memberBots) {
          if ((p.level || 1) >= 5) break;
          const ch = bot.char;
          const reserve = (ch.personality === 'merchant' || ch.personality === 'gambler') ? 1500000 : 350000;
          const spare = (ch.gold || 0) - reserve;
          if (spare < PLEDGE_EXP_UNIT_GOLD * 2 || rng() >= 0.40) continue;
          const maxUnits = Math.min(12, Math.floor((spare * 0.12) / PLEDGE_EXP_UNIT_GOLD));
          if (maxUnits < 1) continue;
          const spendUnits = 1 + Math.floor(rng() * maxUnits);
          const goldCost = spendUnits * PLEDGE_EXP_UNIT_GOLD;
          ch.gold -= goldCost;
          p.exp = (p.exp || 0) + spendUnits;
          meta.contrib = (meta.contrib || 0) + spendUnits;
          p.totalSpentGold = (p.totalSpentGold || 0) + goldCost;

          while ((p.level || 1) < 5 && p.exp >= (PLEDGE_LEVEL_REQ[p.level] || 999999)) {
            p.exp -= PLEDGE_LEVEL_REQ[p.level];
            p.level += 1;
            this._pushEvent(`【血盟升級】「${p.name}」在成員出資捐獻下升至 Lv.${p.level}（人數上限 ${8 + p.level}）！`);
          }
        }
      }

      // Gold-only Pledge Auras: dragon (Lv1+) and up to (level - 1) combat auras (Lv2+)
      const sortedPayers = memberBots
        .slice()
        .sort((a, b) => (b.bot.char.gold || 0) - (a.bot.char.gold || 0));
      const payAuraGold = (cost) => {
        const payer = sortedPayers.find(x => (x.bot.char.gold || 0) >= cost + 50000);
        if (!payer) return false;
        payer.bot.char.gold -= cost;
        p.totalSpentGold = (p.totalSpentGold || 0) + cost;
        return true;
      };

      const maxCombatAuras = Math.max(0, (p.level || 1) - 1);
      let activeCombatCount = PLEDGE_AURA_DEFS.filter(a => a.key !== 'dragon' && (p.bless[a.key] || 0) > this.tick).length;
      const newlyActivated = [];

      for (const aura of PLEDGE_AURA_DEFS) {
        if ((p.level || 1) < aura.minLv) continue;
        if ((p.bless[aura.key] || 0) > this.tick) continue;
        if (aura.key !== 'dragon' && activeCombatCount >= maxCombatAuras) continue;
        if (!payAuraGold(aura.cost)) continue;
        p.bless[aura.key] = this.tick + aura.duration;
        if (aura.key !== 'dragon') activeCombatCount++;
        newlyActivated.push(aura.name);
      }

      if (newlyActivated.length && this.tick <= 120) {
        this._pushEvent(`【血盟光環】「${p.name}」(Lv.${p.level}) 花費金幣開啟：${newlyActivated.join('、')}！`);
      }
    }

    this._syncPledgeAurasToBots();
  }

  _processPartiesForTick() {
    const botByName = new Map(this.bots.map(b => [b.char.name, b]));
    const zoneNameMap = new Map((this.gd.zones || []).map(z => [z.id, z.name]));
    const prevParties = Array.isArray(this.parties) ? this.parties : [];
    const surviving = [];
    const partiedNames = new Set();

    // Clear partyId first; restore only for intact parties
    for (const b of this.bots) {
      delete b.char.partyId;
    }

    // 1. Disband any party whose bot members dispersed (left the party's map or returned to town)
    for (const p of prevParties) {
      if (!p || !Array.isArray(p.members) || !p.zone) continue;
      const allStillTogether = p.members.length >= 2 && p.members.every(name => {
        const b = botByName.get(name);
        return b && b.char.zone === p.zone && !String(b.char.zone).startsWith('town_');
      });
      if (!allStillTogether) continue;
      surviving.push(p);
      for (const name of p.members) {
        partiedNames.add(name);
        const b = botByName.get(name);
        if (b) b.char.partyId = p.id;
      }
    }

    // 2. Group unpartied bots on the same non-town hunting map: every 3 bots -> open a 2/3 auto-join party (1 free slot for player)
    const byZone = new Map();
    for (const b of this.bots) {
      const z = b.char.zone;
      if (!z || String(z).startsWith('town_') || partiedNames.has(b.char.name)) continue;
      const arr = byZone.get(z);
      if (arr) arr.push(b);
      else byZone.set(z, [b]);
    }

    let seq = 0;
    for (const [zoneId, list] of byZone) {
      if (list.length < 3) continue;
      const openCount = Math.floor(list.length / 3);
      const zName = zoneNameMap.get(zoneId) || zoneId;
      for (let i = 0; i < openCount; i++) {
        const b1 = list[i * 3];
        const b2 = list[i * 3 + 1];
        if (!b1 || !b2) break;
        seq++;
        const pid = `bot_pt_${this.tick}_${seq}`;
        const party = {
          id: pid,
          name: `${b1.char.name.slice(0, 6)}的組隊`,
          zone: zoneId,
          zoneName: zName,
          lock: [],
          auto: true,
          max: 3,
          leader: b1.char.name,
          members: [b1.char.name, b2.char.name],
          createdTick: this.tick
        };
        surviving.push(party);
        b1.char.partyId = pid;
        b2.char.partyId = pid;
      }
    }

    this.parties = surviving;
  }

  getStatsSummary() {
    const lb = this.getLeaderboard('level');
    let sumLv = 0;
    let sumGold = 0;
    for (const b of this.bots) {
      sumLv += b.char.level;
      sumGold += b.char.gold;
    }
    const top = lb[0] || {};
    return {
      tick: this.tick,
      inGameDays: +(this.tick / 24).toFixed(2),
      botCount: this.bots.length,
      avgLevel: +(sumLv / Math.max(1, this.bots.length)).toFixed(2),
      maxLevel: top.level || 1,
      topPlayer: top.name || '',
      topClass: top.clsName || '',
      totalGold: sumGold,
      totalTrades: this.market.totalTrades || 0,
      totalVolume: this.market.totalVolume || 0,
      totalTax: this.market.totalTax || 0,
      openListings: (this.market.list || []).length,
      worldBossKills: this.bossState?.totalKills || 0,
      dailyEvent: this.dailyEvent || null,
      pledgeCount: (this.pledges || []).length,
      pledges: (this.pledges || []).map(p => ({
        id: p.id,
        name: p.name,
        level: p.level,
        exp: p.exp,
        expNeed: PLEDGE_LEVEL_REQ[p.level] || null,
        master: p.master,
        count: (p.members || []).length,
        cap: 8 + (p.level || 1),
        members: (p.members || []).map(m => ({ name: m.name, contrib: m.contrib || 0 })),
        totalSpentGold: p.totalSpentGold || 0,
        activeAuras: PLEDGE_AURA_DEFS
          .filter(a => (p.bless?.[a.key] || 0) > this.tick)
          .map(a => ({ key: a.key, name: a.name, untilTick: p.bless[a.key] }))
      })),
      partyCount: (this.parties || []).length,
      parties: (this.parties || []).map(p => ({
        id: p.id,
        name: p.name,
        zone: p.zone,
        zoneName: p.zoneName,
        autoJoin: !!p.auto,
        max: p.max || 3,
        leader: p.leader,
        members: p.members || []
      })),
      recentTrades: (this.market.log || []).slice(0, 20),
      recentEvents: (this.events || []).slice(0, 600),
      recentLevelUps: this._computeRecentLevelUps(15)
    };
  }
}
