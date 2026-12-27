import { cleanItemName, getItemDef } from './core-rules.mjs';

export const EVENT_CATS = ['wpn', 'arm', 'acc', 'gem', 'scroll', 'book', 'material', 'potion'];

export const EVENT_CAT_LABELS = {
  wpn: '武器',
  arm: '防具',
  acc: '飾品',
  gem: '寶石',
  scroll: '卷軸',
  book: '技能書',
  material: '材料',
  potion: '藥水/雜項'
};

export const DAILY_EVENT_POOL = [
  { id: 'crash_panic', title: '📉【黑市恐慌拋售潮】', desc: '黑市傳出走私查緝謠言，全服冒險者偏保守讓利變現！', mults: { all: 0.94 }, sellUrgency: 0.95 },
  { id: 'blackmarket_raid', title: '🚨【警衛隊查緝倉庫】', desc: '奇岩衛兵臨檢走私倉庫，武器、防具與材料小幅回檔！', mults: { wpn: 0.94, arm: 0.94, material: 0.95 } },
  { id: 'dungeon_flood', title: '🌊【地監產能大過剩】', desc: '遠征隊戰利品大豐收，武器防具供給寬鬆走低！', mults: { wpn: 0.95, arm: 0.95, gem: 0.98 } },
  { id: 'chill_selloff', title: '❄️【冷清縮手出清日】', desc: '市場買氣觀望，各類物資微幅折價出清！', mults: { all: 0.96 }, sellUrgency: 0.96 },
  { id: 'chest_harvest', title: '🎁【寶箱探險大豐收】', desc: '大批寶箱材料與寶石出爐，素材與寶石報價壓低！', mults: { material: 0.94, gem: 0.94, scroll: 0.97 } },

  { id: 'aden_bull', title: '📈【亞丁繁榮看漲日】', desc: '奇岩經濟活絡買氣穩健走強，全品項溫和上揚！', mults: { all: 1.05 } },
  { id: 'siege_supply', title: '🔥【皇室攻城大採購】', desc: '王城備戰急徵武防卷軸與藥水，消耗補給走強！', mults: { scroll: 1.06, potion: 1.06, arm: 1.04 } },
  { id: 'dragon_carnival', title: '🐉【屠龍慶典備戰週】', desc: '屠龍風潮帶動戰備需求，武器防具與寶石走揚！', mults: { wpn: 1.05, arm: 1.05, gem: 1.06 } },
  { id: 'guild_hype', title: '📚【商會稀有囤貨潮】', desc: '大公會收購稀有材料與古法書，稀缺品項走高！', mults: { book: 1.06, material: 1.06, potion: 0.97 } },

  { id: 'gem_boom', title: '💎【奇岩寶石拍賣盛會】', desc: '宮廷工匠高價徵收寶石，一般裝備小幅回檔！', mults: { gem: 1.06, material: 1.03, wpn: 0.95, arm: 0.95 } },
  { id: 'smith_week', title: '⚒️【鐵匠衝裝競賽週】', desc: '武防卷軸需求搶手，原料價格微幅讓利！', mults: { scroll: 1.06, arm: 1.03, material: 0.95 } },
  { id: 'novice_relief', title: '🧪【新手補給救濟日】', desc: '藥水與補給微漲，武器防具略為讓利方便新手換裝！', mults: { potion: 1.06, wpn: 0.95, arm: 0.95 } },
  { id: 'mage_symposium', title: '🔮【象牙塔法師研討會】', desc: '技能書與寶石系看漲，近戰武器微幅回檔！', mults: { book: 1.06, gem: 1.05, wpn: 0.95 } },
  { id: 'armor_repair', title: '🛡️【前線防具整補潮】', desc: '防具與卷軸看俏，武器報價溫和修正！', mults: { arm: 1.06, scroll: 1.04, wpn: 0.95 } },
  { id: 'alchemy_boom', title: '⚗️【鍊金工坊搶料大戰】', desc: '製作材料走俏，成品裝反而略微回檔！', mults: { material: 1.06, gem: 1.03, wpn: 0.95, arm: 0.95 } },
  { id: 'acc_festival', title: '💍【象牙塔飾品鑑賞會】', desc: '高階飾品與鑲嵌寶石熱度升溫，常規防具微回！', mults: { acc: 1.06, gem: 1.05, arm: 0.97 } },

  { id: 'berserk_enchant', title: '✨【狂戰衝裝祭典】', desc: '全服衝裝氣氛高漲，強化卷軸與高階裝更受青睞！', mults: { scroll: 1.06, wpn: 1.03, arm: 1.03 } },
  { id: 'merchant_monopoly', title: '💰【奇岩大盤掃貨潮】', desc: '奇岩商人提高收購線至 0.85×，市場換手加速！', mults: { all: 1.02 }, scalperBuyMax: 0.85 },
  { id: 'tax_holiday', title: '⚖️【奇岩商會減稅日】', desc: '今日交易所手續費由 10% 降至 3%，全服買賣更活絡！', mults: { all: 1.01 }, taxRate: 0.03 },
  { id: 'steady_calm', title: '🌤️【亞丁休整微震日】', desc: '市場回歸平穩微震，主要反映現實台美股與台北氣候。', mults: { all: 0.99 } }
];

export function getEventItemCategory(gd, itemName) {
  const clean = cleanItemName(itemName);
  if (!clean) return 'potion';
  if (/卷軸/.test(clean)) return 'scroll';
  if (/^(?:魔法書|精靈水晶|技術書|黑暗精靈水晶)\(.+\)$/.test(clean)) return 'book';
  if (/(鑽石|紅寶石|藍寶石|綠寶石)$/.test(clean)) return 'gem';
  const def = getItemDef(gd, clean);
  if (def?.type === '武器') return 'wpn';
  if (def?.type === '防具') return 'arm';
  if (def?.type === '飾品') return 'acc';
  if (def?.type === 'scroll') return 'scroll';
  if (def?.type === '技能書') return 'book';
  if (def?.type === '材料' || /^(皮革|高級皮革|金屬塊|純粹的米索莉塊|粗糙的米索莉塊|黑色米索莉|米索莉金屬板|米索莉線|奧里哈魯根|奧里哈魯根金屬板|線|銀|精靈羽翼|精靈粉末|銀礦石|元素石|精靈玉|魔法寶石|火龍鱗|水龍鱗|風龍鱗|地龍鱗|光明的鱗片|人魚之鱗|蛇女之鱗|火之氣息|水之氣息|風之氣息|地之氣息|惡魔之氣息|黑色血痕|BOSS結晶|古代鑰匙|海賊藏寶圖碎片)$/.test(clean)) {
    return 'material';
  }
  return 'potion';
}

export function weightedStockReturn(twRet, usRet) {
  const hasTw = typeof twRet === 'number' && Number.isFinite(twRet);
  const hasUs = typeof usRet === 'number' && Number.isFinite(usRet);
  if (hasTw && hasUs) {
    return Math.abs(twRet) >= Math.abs(usRet)
      ? (twRet * 0.70 + usRet * 0.30)
      : (usRet * 0.70 + twRet * 0.30);
  }
  if (hasTw) return twRet;
  if (hasUs) return usRet;
  return 0;
}

// 0.96x ~ 1.04x (±4% cap): 0~1% x2.0 -> 1~3% x0.75 -> 3%+ x0.25
export function calcStockMultiplier(avgRet) {
  const a = Math.abs(Number(avgRet) || 0);
  let delta = 0;
  if (a <= 0.01) {
    delta = a * 2.0;
  } else if (a <= 0.03) {
    delta = 0.02 + (a - 0.01) * 0.75;
  } else {
    delta = Math.min(0.04, 0.035 + (a - 0.03) * 0.25);
  }
  return Number((avgRet >= 0 ? 1 + delta : 1 - delta).toFixed(4));
}

export function calcWeatherTheme(tempC, precip, wcode) {
  const t = Number.isFinite(Number(tempC)) ? Number(tempC) : 22.0;
  const p = Number.isFinite(Number(precip)) ? Number(precip) : 0.0;
  const wc = Number.isFinite(Number(wcode)) ? Number(wcode) : 3;
  if (p >= 3.0 || wc >= 80) {
    return { label: `⛈️ 台北豪雨 (${t.toFixed(1)}°C)`, mults: { gem: 1.02, arm: 1.015, potion: 1.01 } };
  }
  if (p > 0.1 || (wc >= 51 && wc <= 77)) {
    return { label: `🌧️ 台北降雨 (${t.toFixed(1)}°C)`, mults: { arm: 1.015, scroll: 1.015 } };
  }
  if (t >= 29.0) {
    return { label: `☀️ 台北高溫 (${t.toFixed(1)}°C)`, mults: { potion: 1.02 } };
  }
  if (t <= 16.0) {
    return { label: `❄️ 台北低溫 (${t.toFixed(1)}°C)`, mults: { wpn: 1.015, scroll: 1.015, material: 1.015 } };
  }
  return { label: `🌤️ 台北晴陰 (${t.toFixed(1)}°C)`, mults: {} };
}

function parseYahooChart(resItem) {
  const meta = resItem?.meta || {};
  const gmtOffset = Number(meta.gmtoffset) || 0;
  const timestamps = resItem?.timestamp || [];
  const closesRaw = resItem?.indicators?.quote?.[0]?.close || [];
  const dailyCloses = new Map();

  for (let i = 0; i < timestamps.length && i < closesRaw.length; i++) {
    const ts = timestamps[i];
    const c = closesRaw[i];
    if (ts == null || c == null) continue;
    const cVal = Number(c);
    if (!Number.isFinite(cVal) || cVal <= 0) continue;
    const d = new Date((Number(ts) + gmtOffset) * 1000).toISOString().slice(0, 10);
    dailyCloses.set(d, cVal);
  }

  const mktTs = Number(meta.regularMarketTime) || 0;
  const mktPrice = Number(meta.regularMarketPrice) || 0;
  if (mktTs > 0 && mktPrice > 0) {
    const mktDate = new Date((mktTs + gmtOffset) * 1000).toISOString().slice(0, 10);
    dailyCloses.set(mktDate, mktPrice);
  }

  const dates = Array.from(dailyCloses.keys()).sort();
  if (dates.length < 2) return null;
  const prevC = dailyCloses.get(dates[dates.length - 2]);
  const curD = dates[dates.length - 1];
  const curC = dailyCloses.get(curD);
  if (!prevC || !curC) return null;
  const ret = (curC - prevC) / prevC;
  return { ret, curDate: curD, curClose: curC, mktTs };
}

async function fetchYahooDailyReturn(symbol, timeoutMs = 4500) {
  let best = null;
  for (const host of ['query1', 'query2']) {
    try {
      const url = `https://${host}.finance.yahoo.com/v8/finance/chart/${symbol}?range=1mo&interval=1d`;
      const res = await fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0', 'Cache-Control': 'no-cache' },
        signal: AbortSignal.timeout(timeoutMs)
      });
      if (!res.ok) continue;
      const data = await res.json();
      const first = data?.chart?.result?.[0];
      if (!first) continue;
      const parsed = parseYahooChart(first);
      if (parsed && (!best || parsed.curDate > best.curDate || (parsed.curDate === best.curDate && parsed.mktTs > best.mktTs))) {
        best = parsed;
      }
    } catch {
      // ignore timeout/network failure and try next host
    }
  }
  if (!best) return { ret: null, price: null, label: '無資料' };
  const [, m, d] = best.curDate.split('-');
  const pctStr = `${best.ret * 100 >= 0 ? '+' : ''}${(best.ret * 100).toFixed(2)}%`;
  const priceStr = Math.round(best.curClose * 100) / 100;
  return {
    ret: best.ret,
    price: priceStr,
    label: `${priceStr.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (${pctStr} · ${Number(m)}/${Number(d)})`
  };
}

export async function fetchLiveWorldSignals(timeoutMs = 4500) {
  const weatherPromise = (async () => {
    try {
      const url = 'https://api.open-meteo.com/v1/forecast?latitude=25.033&longitude=121.5654&current=temperature_2m,precipitation,weather_code&timezone=Asia%2FTaipei';
      const res = await fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(timeoutMs)
      });
      if (!res.ok) return { ok: false, tempC: 22.0, precip: 0.0, wcode: 3 };
      const data = await res.json();
      const cur = data?.current;
      if (cur && cur.temperature_2m != null) {
        return {
          ok: true,
          tempC: Number(cur.temperature_2m),
          precip: Number(cur.precipitation || 0),
          wcode: Number(cur.weather_code || 0)
        };
      }
    } catch {}
    return { ok: false, tempC: 22.0, precip: 0.0, wcode: 3 };
  })();

  const [weather, tw, us] = await Promise.all([
    weatherPromise,
    fetchYahooDailyReturn('%5ETWII', timeoutMs),
    fetchYahooDailyReturn('%5EGSPC', timeoutMs)
  ]);

  const liveStocks = tw.ret != null || us.ret != null;
  const avgRet = weightedStockReturn(tw.ret, us.ret);
  return {
    liveWeather: weather.ok,
    tempC: weather.tempC,
    precip: weather.precip,
    wcode: weather.wcode,
    liveStocks,
    twRet: tw.ret,
    usRet: us.ret,
    twPrice: tw.price,
    usPrice: us.price,
    twLabel: tw.label,
    usLabel: us.label,
    avgRet
  };
}

function generateMockSignals(rng) {
  const rw = rng();
  let tempC, precip, wcode;
  if (rw < 0.10) { tempC = 20 + rng() * 7; precip = 3.5 + rng() * 8.5; wcode = 95; }
  else if (rw < 0.25) { tempC = 18 + rng() * 7; precip = 0.3 + rng() * 2.2; wcode = 61; }
  else if (rw < 0.45) { tempC = 29.2 + rng() * 5.0; precip = 0; wcode = 1; }
  else if (rw < 0.60) { tempC = 11.0 + rng() * 4.8; precip = 0; wcode = 2; }
  else { tempC = 18.0 + rng() * 9.5; precip = 0; wcode = 3; }

  let twRet = 0, usRet = 0, twLabel = '平盤', usLabel = '平盤';
  if (rng() >= 0.28) {
    // Approximate centered stock distribution in [-3.5%, +3.5%]
    const g1 = (rng() + rng() + rng() - 1.5) * 0.018;
    const g2 = (rng() + rng() + rng() - 1.5) * 0.018;
    twRet = Math.max(-0.035, Math.min(0.035, g1));
    usRet = Math.max(-0.035, Math.min(0.035, g2));
    twLabel = `${twRet >= 0 ? '+' : ''}${(twRet * 100).toFixed(2)}%`;
    usLabel = `${usRet >= 0 ? '+' : ''}${(usRet * 100).toFixed(2)}%`;
  }
  return {
    liveWeather: false,
    liveStocks: false,
    tempC,
    precip,
    wcode,
    twRet,
    usRet,
    twPrice: null,
    usPrice: null,
    twLabel,
    usLabel,
    avgRet: weightedStockReturn(twRet, usRet)
  };
}

export function applySignalsToDailyEvent(ev, signals) {
  if (!ev || !signals) return ev;
  const cardMults = ev.cardMults || {};
  const stockMult = calcStockMultiplier(signals.avgRet);
  const weather = calcWeatherTheme(signals.tempC, signals.precip, signals.wcode);
  const resolved = {};
  for (const cat of EVENT_CATS) {
    const mc = Number(cardMults[cat] ?? 1.0);
    const mw = Number(weather.mults[cat] ?? 1.0);
    const finalM = Math.max(0.90, Math.min(1.10, mc * stockMult * mw));
    resolved[cat] = Number(finalM.toFixed(4));
  }

  const stockPct = (stockMult - 1) * 100;
  const stockSign = stockPct >= 0 ? '+' : '';
  ev.stockMult = stockMult;
  ev.weatherLabel = weather.label;
  ev.weatherMults = weather.mults;
  ev.mults = resolved;
  ev.twLabel = signals.twLabel;
  ev.usLabel = signals.usLabel;
  if (signals.twPrice != null) ev.twIndex = signals.twPrice;
  if (signals.usPrice != null) ev.usIndex = signals.usPrice;
  ev.source = `台股 ${signals.twLabel} · 美股 ${signals.usLabel} (大盤輔 ${stockSign}${stockPct.toFixed(1)}%) ｜ ${weather.label}`;
  return ev;
}

export function refreshDailyEventWithLiveSignals(ev, liveSignals) {
  if (!ev || !liveSignals) return ev;
  if (!liveSignals.liveStocks && !liveSignals.liveWeather) return ev;

  let avgRet = 0;
  let twLabel = ev.twLabel || '平盤';
  let usLabel = ev.usLabel || '平盤';
  let twPrice = ev.twIndex ?? null;
  let usPrice = ev.usIndex ?? null;

  if (liveSignals.liveStocks) {
    avgRet = liveSignals.avgRet;
    twLabel = liveSignals.twLabel;
    usLabel = liveSignals.usLabel;
    twPrice = liveSignals.twPrice;
    usPrice = liveSignals.usPrice;
  } else if (ev.stockMult != null && ev.stockMult !== 1) {
    const d = Math.abs(ev.stockMult - 1);
    avgRet = d <= 0.02 ? d / 2.0 : (d <= 0.035 ? 0.01 + (d - 0.02) / 0.75 : 0.03 + (d - 0.035) / 0.25);
    if (ev.stockMult < 1) avgRet = -avgRet;
  }

  const tempC = liveSignals.liveWeather ? liveSignals.tempC : (ev._tempC ?? 22.0);
  const precip = liveSignals.liveWeather ? liveSignals.precip : (ev._precip ?? 0.0);
  const wcode = liveSignals.liveWeather ? liveSignals.wcode : (ev._wcode ?? 3);

  ev._tempC = tempC;
  ev._precip = precip;
  ev._wcode = wcode;

  return applySignalsToDailyEvent(ev, {
    avgRet,
    twLabel,
    usLabel,
    twPrice,
    usPrice,
    tempC,
    precip,
    wcode
  });
}

export function rollDailyEvent(recentIds, rng, tickId, liveSignals = null) {
  const recentSet = new Set((recentIds || []).slice(-5));
  const cands = DAILY_EVENT_POOL.filter(c => !recentSet.has(c.id));
  const pool = cands.length ? cands : DAILY_EVENT_POOL;
  const card = pool[Math.floor(rng() * pool.length)];

  const jitter = 0.99 + rng() * 0.02;
  const baseMap = card.mults || {};
  const defaultM = Number(baseMap.all ?? 1.0);
  const cardMults = {};
  for (const cat of EVENT_CATS) {
    const raw = Number(baseMap[cat] ?? defaultM) * jitter;
    cardMults[cat] = Number(Math.max(0.94, Math.min(1.06, raw)).toFixed(4));
  }

  const fallbackSig = generateMockSignals(rng);
  const sig = liveSignals
    ? {
        liveWeather: !!liveSignals.liveWeather,
        liveStocks: !!liveSignals.liveStocks,
        tempC: liveSignals.liveWeather ? liveSignals.tempC : fallbackSig.tempC,
        precip: liveSignals.liveWeather ? liveSignals.precip : fallbackSig.precip,
        wcode: liveSignals.liveWeather ? liveSignals.wcode : fallbackSig.wcode,
        twRet: liveSignals.liveStocks ? liveSignals.twRet : fallbackSig.twRet,
        usRet: liveSignals.liveStocks ? liveSignals.usRet : fallbackSig.usRet,
        twPrice: liveSignals.liveStocks ? liveSignals.twPrice : null,
        usPrice: liveSignals.liveStocks ? liveSignals.usPrice : null,
        twLabel: liveSignals.liveStocks ? liveSignals.twLabel : fallbackSig.twLabel,
        usLabel: liveSignals.liveStocks ? liveSignals.usLabel : fallbackSig.usLabel,
        avgRet: liveSignals.liveStocks ? liveSignals.avgRet : fallbackSig.avgRet
      }
    : fallbackSig;

  const ev = {
    id: card.id,
    title: card.title,
    desc: card.desc,
    sellUrgency: Number(card.sellUrgency ?? 1.0),
    taxRate: card.taxRate != null ? Number(card.taxRate) : null,
    scalperBuyMax: card.scalperBuyMax != null ? Number(card.scalperBuyMax) : null,
    startTick: tickId,
    untilTick: tickId + 23,
    cardMults,
    _tempC: sig.tempC,
    _precip: sig.precip,
    _wcode: sig.wcode
  };

  return applySignalsToDailyEvent(ev, sig);
}

export function getDailyEventItemMult(gd, dailyEvent, itemName) {
  if (!dailyEvent?.mults) return 1.0;
  const cat = getEventItemCategory(gd, itemName);
  const m = Number(dailyEvent.mults[cat] ?? 1.0);
  return Number.isFinite(m) ? Math.max(0.90, Math.min(1.10, m)) : 1.0;
}
