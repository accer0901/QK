import { WorldSimulator } from './sim/engine.mjs';
import { calcPower, getVillageForZone, expectedMonsterDPS, recalcCharStats } from './sim/core-rules.mjs';

const nativeFetch = window.__simNativeFetch || window.fetch.bind(window);
const nativeSetItem = Storage.prototype.setItem;
const nativeRemoveItem = Storage.prototype.removeItem;

if (typeof window !== 'undefined') {
  window.__simServerLevel = window.__simServerLevel ?? 1;
  window.__simInspectingBot = false;
  window.__simWorldTax = window.__simWorldTax ?? 0;
}

const simState = {
  mode: 'unknown', // 'server' | 'static'
  viewingTick: 0,
  latestTick: 0,
  updatedAt: null,
  snapshots: [],
  autoEnabled: false,
  ticksPerHour: 1,
  snapshotInterval: 100,
  summary: null,
  leaderboard: { power: [], level: [], gold: [] },
  market: { list: [], log: [], totalTrades: 0, totalVolume: 0 },
  botsBrief: [],
  botsFull: null, // cached array of full bot saves
  pledges: [],
  parties: [],
  joinedBotPartyId: null,
  joinedBotPledgeId: null,
  zoneNames: {},
  // Static browser-side replay fallback cache
  gd: null,
  cfg: null,
  staticSnapshots: new Map(),

  // Strict human-save isolation state
  inspectingBotAccount: null,
  humanMirrorBackup: null, // { db, slotIdx }
  activeSocket: null,
  boughtSimIds: new Set(),
  lastSyncAt: 0,
  syncInFlight: null
};

// Protect human localStorage keys (mockSave_v4* & mockMarket) whenever inspecting a bot
Storage.prototype.setItem = function (key, value) {
  if (simState.inspectingBotAccount && (/^mockSave_v4/.test(key) || key === 'mockMarket')) {
    return;
  }
  nativeSetItem.call(this, key, value);
  if (!simState.inspectingBotAccount && /^mockSave_v4_/.test(key)) {
    window.__qkCloud?.onHumanSaveMutated?.(key, value);
  }
  if (!simState.inspectingBotAccount && key === 'mockMarket') {
    window.__qkCloud?.onLocalMarketMutated?.(value);
  }
};
Storage.prototype.removeItem = function (key) {
  if (simState.inspectingBotAccount && (/^mockSave_v4/.test(key) || key === 'mockMarket')) {
    return;
  }
  return nativeRemoveItem.call(this, key);
};

async function apiJson(url, opts) {
  const fetchOpts = (typeof url === 'string' && (url.includes('./world/') || url.includes('./sim/config.json')))
    ? Object.assign({ cache: 'no-store' }, opts || {})
    : opts;
  const res = await nativeFetch(url, fetchOpts);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function ensureStaticAssets() {
  if (!simState.gd) {
    const [gd, cfg] = await Promise.all([
      apiJson('./sim/gamedata.json'),
      apiJson('./sim/config.json')
    ]);
    simState.gd = gd;
    simState.cfg = cfg;
    for (const z of gd.zones) simState.zoneNames[z.id] = z.name;
  }
}

async function loadStaticTick(targetTick) {
  await ensureStaticAssets();
  const idx = await apiJson('./world/index.json');
  const t = targetTick == null ? idx.latestTick : Math.max(1, Math.floor(Number(targetTick) || 1));
  const snapTicks = Array.isArray(idx.snapshots) ? idx.snapshots.slice().sort((a, b) => a - b) : [];

  let baseTick = 0;
  for (const st of snapTicks) {
    if (st <= t && st >= baseTick) baseTick = st;
  }

  let snapData = baseTick > 0 ? simState.staticSnapshots.get(baseTick) : null;
  if (!snapData) {
    // Load snapshot boundary when available; otherwise fall back cleanly to latest.json (GitHub Pages omits snapshots/)
    if (baseTick > 0 && t !== idx.latestTick) {
      try {
        snapData = await apiJson(`./world/snapshots/tick_${baseTick}.json`);
        simState.staticSnapshots.set(baseTick, snapData);
      } catch {
        snapData = await apiJson('./world/latest.json');
      }
    } else {
      snapData = await apiJson('./world/latest.json');
    }
  }

  const sim = WorldSimulator.fromSnapshot(simState.gd, simState.cfg, JSON.parse(JSON.stringify(snapData)));
  while (sim.tick < t) {
    sim.stepOneTick();
  }

  simState.mode = 'static';
  simState.viewingTick = sim.tick;
  simState.latestTick = idx.latestTick;
  simState.updatedAt = snapData.updatedAt || idx.updatedAt || null;
  const activeMult = idx.multipliers || snapData.configSummary?.multipliers || simState.cfg?.multipliers;
  if (activeMult && typeof window !== 'undefined') {
    window.__simMultipliers = Object.assign({
      exp_mul: 1,
      gold_mul: 1,
      drop_mul: 1,
      wb_drop_mul: 1,
      equip_drop_mul: 1,
      scroll_drop_mul: 1,
      scroll_item_muls: {}
    }, activeMult);
  }
  simState.snapshots = snapTicks;
  simState.ticksPerHour = idx.ticksPerHour || 1;
  simState.snapshotInterval = idx.snapshotInterval || 100;
  simState.summary = sim.getStatsSummary();
  simState.pledges = simState.summary?.pledges || sim.pledges || [];
  simState.parties = simState.summary?.parties || sim.parties || [];
  simState.leaderboard = {
    power: sim.getLeaderboard('power'),
    level: sim.getLeaderboard('level'),
    gold: sim.getLeaderboard('gold')
  };
  simState.market = sim.market;
  simState.botsFull = sim.bots;
  const botByName = new Map(sim.bots.map(b => [b.char.name, b.char]));
  simState.botsBrief = simState.leaderboard.power.map(x => {
    const ch = botByName.get(x.name);
    const home = ch?.home || getVillageForZone(x.zone);
    const huntZone = ch?.huntZone || (x.zone && !String(x.zone).startsWith('town_') ? x.zone : home);
    return {
      account: x.account,
      name: x.name,
      cls: x.cls,
      clsName: x.clsName,
      level: x.level,
      power: x.power,
      gold: x.gold,
      zone: x.zone,
      zoneName: simState.zoneNames[x.zone] || x.zone || '',
      home,
      homeName: simState.zoneNames[home] || home,
      huntZone,
      huntZoneName: simState.zoneNames[huntZone] || huntZone || '',
      huntMode: ch?.huntMode || 'level',
      personality: ch?.personality || 'balanced',
      inVillage: x.zone === home
    };
  });
}

async function loadWorldState(targetTick = null) {
  try {
    const q = targetTick == null ? '/sim-api/status' : `/sim-api/jump?tick=${Math.max(0, Math.floor(Number(targetTick)))}`;
    const [, data] = await Promise.all([
      ensureStaticAssets().catch(() => {}),
      apiJson(q)
    ]);
    if (!data.ok) throw new Error(data.error || 'bad payload');
    simState.mode = 'server';
    simState.viewingTick = data.viewingTick;
    simState.latestTick = data.latestTick;
    simState.updatedAt = data.updatedAt || null;
    simState.snapshots = data.snapshots || [];
    simState.autoEnabled = !!data.autoEnabled;
    simState.ticksPerHour = data.ticksPerHour || 1;
    simState.snapshotInterval = data.snapshotInterval || 100;
    simState.summary = data.summary;
    simState.pledges = data.pledges || data.summary?.pledges || [];
    simState.parties = data.parties || data.summary?.parties || [];
    simState.leaderboard = data.leaderboard;
    simState.market = data.market;
    simState.botsBrief = data.botsBrief || [];
    simState.botsFull = null; // fetched on demand per bot from /sim-api/bot
    if (data.summary?.multipliers && typeof window !== 'undefined') {
      window.__simMultipliers = Object.assign({
        exp_mul: 1,
        gold_mul: 1,
        drop_mul: 1,
        wb_drop_mul: 1,
        equip_drop_mul: 1,
        scroll_drop_mul: 1,
        scroll_item_muls: {}
      }, data.summary.multipliers);
    }
  } catch {
    await loadStaticTick(targetTick);
  }
  simState.lastSyncAt = Date.now();
  const srvLv = getSimServerLevel();
  if (srvLv != null && typeof window !== 'undefined') window.__simServerLevel = srvLv;
  syncSimWorldTaxEl();
  if (simState.activeSocket && simState.botsBrief.length) {
    pushWorldMeta(simState.activeSocket);
  }
  renderHud();
  refreshOpenGameViews();
}

async function syncIfNewTick(minAgeMs = 0) {
  if (simState.syncInFlight) return simState.syncInFlight;
  if (simState.viewingTick !== simState.latestTick) return false;
  if (minAgeMs > 0 && Date.now() - simState.lastSyncAt < minAgeMs) return false;

  const task = (async () => {
    try {
      if (simState.mode === 'server') {
        let info;
        try {
          info = await apiJson('/sim-api/tick');
        } catch {
          info = await apiJson('/sim-api/status');
        }
        if (info.latestTick !== simState.latestTick || !!info.autoEnabled !== simState.autoEnabled) {
          await loadWorldState(null);
          return true;
        }
        simState.lastSyncAt = Date.now();
        return false;
      }
      if (simState.mode === 'static') {
        const idx = await apiJson('./world/index.json');
        if (idx.latestTick !== simState.latestTick) {
          await loadWorldState(null);
          return true;
        }
        simState.lastSyncAt = Date.now();
        return false;
      }
    } catch {
      return false;
    }
    return false;
  })();

  simState.syncInFlight = task;
  try {
    return await task;
  } finally {
    if (simState.syncInFlight === task) simState.syncInFlight = null;
  }
}

function getCleanItemIcon(gd, itemName) {
  const clean = String(itemName || '').replace(/^★/, '');
  const def = gd?.items?.[itemName] || gd?.items?.[clean];
  if (def && def.icon && !String(def.icon).startsWith('data:')) return def.icon;
  if (typeof window.__mockItemIcon === 'function') {
    const ic = window.__mockItemIcon(itemName);
    if (ic) return ic;
  }
  const m = /^(?:魔法書|精靈水晶|技術書|黑暗精靈水晶)\((.+)\)$/.exec(clean);
  if (m) return `assets/icons/skills/${m[1]}.png`;
  if (def && def.type === '武器') return `assets/icons/weapons/${clean}.png`;
  if (def && (def.type === '防具' || def.type === '飾品')) return `assets/icons/armors/${clean}.png`;
  return `assets/icons/items/${clean}.png`;
}

function buildSimulatedMarketRows() {
  const db = window.__mockDB?.get?.();
  const sel = window.__mockSel?.();
  const curChar = db && sel >= 0 ? db.chars?.[sel] : null;
  const selfName = curChar?.name || '';
  const gd = simState.gd;

  // 1. Keep any player-created local mockMarket listings
  const combined = [];
  const seenCloudIds = new Set();
  const seenMks = new Set();
  try {
    const mm = JSON.parse(localStorage.getItem('mockMarket') || '{}');
    for (const r of (mm.list || [])) {
      if (r && r.status === 'open') {
        if (r._cloudId) seenCloudIds.add(Number(r._cloudId));
        if (r.item?.mk) seenMks.add(String(r.item.mk));
        const mine = r.seller_name === selfName;
        const rName = r.view?.n || r.item?.n || '';
        combined.push(Object.assign({}, r.view, {
          itemId: r.view?.id || r.item?.n,
          id: r.id,
          icon: r.view?.icon || getCleanItemIcon(gd, rName),
          price: +r.price,
          cur: 'gold',
          mine,
          seller: r.seller_name,
          auc: !!r.auc,
          bid: +r.bid || 0,
          buyout: +r.buyout || 0,
          endAt: r.exp || (Date.now() + 3600000),
          myBid: false,
          myPart: false,
          targetSn: 0,
          nameHtml: r.view?.nameHtml || rName
        }));
      }
    }
  } catch {}

  // 1b. Live open real-player orders synced from Supabase market_orders
  const cloudOrders = window.__qkCloud?.getOpenOrders?.() || [];
  const myUserId = window.__qkCloud?.getState?.()?.user?.id || null;
  for (const o of cloudOrders) {
    const cid = Number(o.id);
    const oMk = o.item?.mk ? String(o.item.mk) : '';
    if (seenCloudIds.has(cid) || (oMk && seenMks.has(oMk))) continue;
    if (o.target_name && o.seller_name !== selfName && o.target_name !== selfName) continue;
    seenCloudIds.add(cid);
    if (oMk) seenMks.add(oMk);
    const oName = o.view?.n || o.item?.n || '';
    const mine = (myUserId && o.seller_user_id === myUserId) || o.seller_name === selfName;
    combined.push(Object.assign({}, o.view, {
      itemId: o.view?.id || o.item?.n,
      id: cid,
      icon: o.view?.icon || getCleanItemIcon(gd, oName),
      price: +o.price,
      cur: 'gold',
      mine,
      seller: o.seller_name,
      target_name: o.target_name || null,
      auc: !!o.auc,
      bid: +o.bid || 0,
      bidder_name: o.bidder_name || null,
      buyout: o.buyout != null ? +o.buyout : 0,
      endAt: Date.now() + 12 * 3600000,
      myBid: !!o.auc && o.bidder_name === selfName,
      myPart: false,
      targetSn: 0,
      nameHtml: o.view?.nameHtml || oName
    }));
  }

  // 2. Append all 100-bot simulation open listings
  const cloudState = window.__qkCloud?.getState?.();
  const cloudAuthoritative = !!(cloudState?.ordersTableAvailable && cloudState?.marketSyncedOnce);
  for (const l of (simState.market?.list || [])) {
    if (!l || l.status !== 'open' || simState.boughtSimIds.has(l.id)) continue;
    const lMk = l.item?.mk ? String(l.item.mk) : '';
    if (l.isHumanOrder && (cloudAuthoritative || seenCloudIds.has(Number(l.cloudOrderId)) || (lMk && seenMks.has(lMk)) || cloudOrders.length > 0)) continue;
    const itemName = l.item?.n || l.view?.n || '';
    const clean = itemName.replace(/^★/, '');
    const def = gd?.items?.[itemName] || gd?.items?.[clean] || {};
    const en = l.item?.en || l.view?.en || 0;
    const cnt = l.item?.cnt || l.view?.cnt || 1;
    let nativeView = null;
    if (curChar && typeof window.__mockItemView === 'function') {
      try {
        nativeView = window.__mockItemView(Object.assign({ n: itemName, cnt, en }, l.item || {}));
      } catch {
        nativeView = null;
      }
    }
    const cat = nativeView?.cat || (def.type === '武器' ? 'wpn'
      : def.type === '防具' ? 'arm'
      : def.type === '飾品' ? 'equip'
      : 'item');
    const isMat = cat === 'item' && /^(皮革|高級皮革|骨頭碎片|不死族的骨頭|金屬塊|純粹的米索莉塊|粗糙的米索莉塊|黑色米索莉|米索莉金屬板|米索莉線|奧里哈魯根|奧里哈魯根金屬板|火龍鱗|水龍鱗|風龍鱗|地龍鱗|人魚之鱗|光明的鱗片|蛇女之鱗|邪惡蜥蜴之鱗|蜥蜴的角|奇美拉之皮|火之氣息|水之氣息|風之氣息|地之氣息|惡魔之氣息|黑色血痕|祝福粉末|元素石|精靈玉|精靈粉末|精靈羽翼|魔法寶石|鑽石|綠寶石|紅寶石|藍寶石|品質鑽石|品質綠寶石|品質紅寶石|品質藍寶石|高品質鑽石|高品質綠寶石|高品質紅寶石|高品質藍寶石|一級黑魔石|二級黑魔石|三級黑魔石|四級黑魔石|五級黑魔石|白色布料|紅色布料|藍色布料|安特的樹皮|安特的樹枝|潘的鬃毛|食屍鬼的指甲|食屍鬼的牙齒|骷髏頭|線|銀|銀礦石|BOSS結晶|月光碎片)/.test(clean);
    const simId = 1000000 + Number(l.id);

    combined.push(Object.assign({}, nativeView || {}, {
      id: simId,
      itemId: nativeView?.id || clean,
      n: itemName,
      cnt,
      en,
      icon: getCleanItemIcon(gd, itemName),
      nameHtml: nativeView?.nameHtml || ((en ? `+${en} ` : '') + itemName),
      desc: nativeView?.desc || [`模擬世界拍賣場（Tick ${l.listedTick ?? simState.viewingTick} 上架）`],
      affixHtml: nativeView?.affixHtml || '',
      cat,
      mat: isMat,
      safe: nativeView?.safe ?? (+def.safe || 0),
      sell: nativeView?.sell ?? (def.sell || 0),
      tradable: true,
      price: +l.price,
      cur: 'gold',
      mine: l.sellerName === selfName,
      seller: l.sellerName,
      auc: !!l.auc,
      bid: +l.bid || 0,
      buyout: +l.buyout || 0,
      endAt: Date.now() + Math.max(1, (l.expireTick || (simState.viewingTick + 12)) - simState.viewingTick) * 3600000,
      myBid: !!l.auc && l.bidderName === selfName,
      myPart: !!l.auc && l.bidderName !== selfName && Array.isArray(l.bidders) && l.bidders.includes(selfName),
      targetSn: 0
    }));
  }

  return combined;
}

function handleBidSimulatedMarket(sock, rawId, amount) {
  const simRawId = Number(rawId) - 1000000;
  const listing = (simState.market?.list || []).find(l => l.id === simRawId && l.status === 'open');
  if (!listing || !listing.auc || simState.boughtSimIds.has(listing.id)) return false;

  const db = window.__mockDB?.get?.();
  const sel = window.__mockSel?.();
  const ch = db && sel >= 0 ? db.chars?.[sel] : null;
  if (!ch) return true;

  if ((ch.level || 1) < 45) {
    sock.fire('toast', '交易所買賣需達 45 級');
    return true;
  }
  const bidAmt = Math.floor(Number(amount) || 0);
  const curBid = +listing.bid || 0;
  const minBid = curBid > 0 ? curBid + Math.min(Math.max(1, Math.floor(curBid * 0.05)), 500000) : +listing.price;
  if (bidAmt < minBid) {
    sock.fire('toast', `出價太低，最少需要 ${minBid.toLocaleString()} 金幣`);
    return true;
  }
  if (+listing.buyout > 0 && bidAmt >= +listing.buyout) {
    return handleBuySimulatedMarket(sock, rawId);
  }
  if ((ch.gold || 0) < bidAmt) {
    sock.fire('toast', '金幣不足');
    return true;
  }

  ch.gold -= bidAmt;
  listing.bid = bidAmt;
  listing.bidderName = ch.name;
  listing.bidders = Array.isArray(listing.bidders) ? listing.bidders : [];
  if (!listing.bidders.includes(ch.name)) listing.bidders.push(ch.name);

  if (!simState.inspectingBotAccount) {
    try {
      const accKey = window.__mockUser ? ('mockSave_v4_' + String(window.__mockUser).toLowerCase()) : 'mockSave_v4';
      localStorage.setItem(accKey, JSON.stringify(db));
    } catch {}
  }
  sock.fire('toast', `已對「${listing.item.n}」出價 ${bidAmt.toLocaleString()} 金幣`);
  setTimeout(() => sock.fire('market', buildSimulatedMarketRows()), 25);
  return true;
}

function handleBuySimulatedMarket(sock, rawId) {
  const simRawId = Number(rawId) - 1000000;
  const listing = (simState.market?.list || []).find(l => l.id === simRawId && l.status === 'open');
  if (!listing || simState.boughtSimIds.has(listing.id)) return false;

  const db = window.__mockDB?.get?.();
  const sel = window.__mockSel?.();
  const ch = db && sel >= 0 ? db.chars?.[sel] : null;
  if (!ch) return true;

  if ((ch.level || 1) < 45) {
    sock.fire('toast', '交易所買賣需達 45 級');
    return true;
  }
  const price = listing.auc ? (+listing.buyout || +listing.price) : +listing.price;
  if ((ch.gold || 0) < price) {
    sock.fire('toast', '金幣不足');
    return true;
  }

  ch.gold -= price;
  simState.boughtSimIds.add(listing.id);
  setTimeout(() => rebuildAndFireChatHistory(), 30);

  // Deposit purchased item into local mockMarket mail so user claims it in「領取」tab identically to real game
  if (!simState.inspectingBotAccount) {
    try {
      const mm = JSON.parse(localStorage.getItem('mockMarket') || 'null') || { seq: 100, list: [], mail: [], log: [] };
      const clean = String(listing.item.n || '').replace(/^★/, '');
      const en = listing.item.en || 0;
      const itemObj = Object.assign({ n: listing.item.n, cnt: listing.item.cnt || 1 }, en ? { en } : {});
      mm.mail.push({
        id: ++mm.seq,
        kind: 'item',
        item: itemObj,
        view: {
          id: clean,
          n: listing.item.n,
          cnt: itemObj.cnt,
          en,
          icon: getCleanItemIcon(simState.gd, listing.item.n),
          nameHtml: (en ? `+${en} ` : '') + listing.item.n
        },
        note: `向 ${listing.sellerName} 購買`,
        char_name: ch.name
      });
      localStorage.setItem('mockMarket', JSON.stringify(mm));
      const accKey = window.__mockUser ? ('mockSave_v4_' + String(window.__mockUser).toLowerCase()) : 'mockSave_v4';
      localStorage.setItem(accKey, JSON.stringify(db));
    } catch {}
  }

  sock.fire('toast', `購買「${listing.item.n}」成功！請到「領取」頁收下`);
  setTimeout(() => {
    sock.fire('market', buildSimulatedMarketRows());
    sock.emit('mailList');
  }, 30);
  return true;
}

async function fetchSingleBot(account) {
  if (simState.mode === 'server') {
    const data = await apiJson(`/sim-api/bot?id=${encodeURIComponent(account)}&tick=${simState.viewingTick}`);
    return data.bot;
  }
  if (!simState.botsFull) await loadStaticTick(simState.viewingTick);
  return simState.botsFull.find(b => b.account === account || b.char.name === account);
}

function computeSimZoneCounts(extraZoneId = '') {
  const counts = {};
  for (const b of (simState.botsBrief || [])) {
    if (b.zone) counts[b.zone] = (counts[b.zone] || 0) + 1;
  }
  if (extraZoneId && extraZoneId !== 'lobby') {
    counts[extraZoneId] = (counts[extraZoneId] || 0) + 1;
  }
  return counts;
}

function getSimServerLevel() {
  let avg = simState.summary?.avgLevel;
  if (avg == null && simState.botsBrief?.length) {
    avg = simState.botsBrief.reduce((s, b) => s + (b.level || 1), 0) / simState.botsBrief.length;
  }
  return avg != null ? Number(avg.toFixed(1)) : null;
}

function buildSimPartyListItems() {
  return (simState.parties || [])
    .filter(p => (p.members?.length || 0) < (p.max || 3))
    .map(p => ({
      id: p.id,
      name: p.name,
      leaderName: p.leader,
      count: p.members?.length || 0,
      max: p.max || 3,
      autoJoin: p.autoJoin !== false,
      lockClasses: p.lock || [],
      reqClsName: '',
      zoneName: p.zoneName || simState.zoneNames[p.zone] || p.zone || '—'
    }));
}

function buildJoinedBotPartyPayload() {
  if (!simState.joinedBotPartyId) return null;
  const p = (simState.parties || []).find(x => x.id === simState.joinedBotPartyId);
  if (!p) {
    simState.joinedBotPartyId = null;
    return null;
  }
  const briefByName = new Map((simState.botsBrief || []).map(b => [b.name, b]));
  const humanName = window.lastState?.char?.name || '我';
  const memNames = [...(p.members || []), humanName];
  const members = memNames.map(name => {
    if (name === humanName && window.lastState?.char) {
      const ch = window.lastState.char;
      return {
        name: ch.name,
        level: ch.level || 1,
        clsName: ch.cls || '',
        portrait: ch.portrait || '',
        status: 'online',
        place: p.zoneName || '練功中',
        combat: true
      };
    }
    const b = briefByName.get(name);
    return {
      name,
      level: b?.level || 1,
      clsName: b?.clsName || '',
      portrait: '',
      status: 'online',
      place: b?.zoneName || p.zoneName || '—',
      combat: !b?.inVillage
    };
  });
  return {
    id: p.id,
    name: p.name,
    isLeader: false,
    autoJoin: true,
    lockClasses: [],
    reqClsName: '',
    zoneName: p.zoneName || simState.zoneNames[p.zone] || '—',
    max: p.max || 3,
    members,
    pending: [],
    auras: []
  };
}

const BOT_PLEDGE_STORAGE_KEY = 'qk_sim_bot_pledges_v1';

function readBotPledgeStore() {
  try {
    return JSON.parse(localStorage.getItem(BOT_PLEDGE_STORAGE_KEY) || '{}') || {};
  } catch {
    return {};
  }
}

function getActiveHumanCharName(explicitName) {
  if (explicitName) return String(explicitName);
  if (!simState.inspectingBotAccount && window.lastState?.char?.name) {
    return String(window.lastState.char.name);
  }
  const db = window.__mockDB?.get?.();
  const sel = window.__mockSel?.();
  const c = db && sel >= 0 ? db.chars?.[sel] : null;
  return c?.name ? String(c.name) : '';
}

function getJoinedBotPledgeId(explicitName) {
  if (simState.inspectingBotAccount) return null;
  const charName = getActiveHumanCharName(explicitName);
  const store = readBotPledgeStore();
  const pid = (charName && store[charName]) || simState.joinedBotPledgeId || null;
  if (pid) simState.joinedBotPledgeId = pid;
  return pid;
}

function setJoinedBotPledgeId(pid, explicitName) {
  if (simState.inspectingBotAccount) return;
  simState.joinedBotPledgeId = pid || null;
  const charName = getActiveHumanCharName(explicitName);
  if (!charName) return;
  try {
    const store = readBotPledgeStore();
    if (pid) store[charName] = pid;
    else delete store[charName];
    nativeSetItem.call(localStorage, BOT_PLEDGE_STORAGE_KEY, JSON.stringify(store));
  } catch {}
}

function getBotPledgeAuraTimestamps(p) {
  const until = Date.now() + 3600000;
  const bless = {};
  for (const a of (p?.activeAuras || [])) {
    if (a && a.key) bless[a.key] = until;
  }
  return bless;
}

if (typeof window !== 'undefined') {
  window.__simGetBotPledge = function (charName) {
    if (simState.inspectingBotAccount) return null;
    const pid = getJoinedBotPledgeId(charName);
    if (!pid) return null;
    const p = (simState.pledges || []).find(x => x.id === pid);
    if (!p) return null;
    return {
      id: p.id,
      name: p.name,
      level: p.level || 1,
      bless: getBotPledgeAuraTimestamps(p),
      _isSimBot: true
    };
  };
}

function buildSimPledgeListItems() {
  return (simState.pledges || []).map(p => {
    const count = p.count ?? (p.members?.length || 0);
    const baseCap = p.cap || (8 + (p.level || 1));
    return {
      id: p.id,
      name: p.name,
      level: p.level || 1,
      count,
      cap: Math.max(baseCap + 1, count + 1),
      autoJoin: true,
      applied: false
    };
  });
}

function buildJoinedBotPledgeState() {
  const pid = getJoinedBotPledgeId();
  if (!pid) return null;
  const p = (simState.pledges || []).find(x => x.id === pid);
  if (!p) {
    return null;
  }
  const briefByName = new Map((simState.botsBrief || []).map(b => [b.name, b]));
  const srcMembers = (p.members && p.members.length)
    ? p.members
    : [{ name: p.master, contrib: 20 }];
  const memberList = srcMembers.map(m => {
    const nm = typeof m === 'string' ? m : m.name;
    const b = briefByName.get(nm);
    return {
      name: nm,
      u: nm,
      ci: 0,
      clsName: b?.clsName || '',
      level: b?.level || 1,
      status: 'online',
      contrib: typeof m === 'object' ? (m.contrib || 0) : 0,
      pts: 0,
      searchContrib: 0,
      questContrib: 0,
      isMaster: nm === p.master,
      isDeputy: !!p.deputy && nm === p.deputy
    };
  });
  const human = window.lastState?.char;
  if (human && !memberList.some(m => m.name === human.name)) {
    memberList.push({
      name: human.name,
      u: human.name,
      ci: 0,
      clsName: human.cls || '',
      level: human.level || 1,
      status: 'online',
      contrib: 0,
      pts: 0,
      searchContrib: 0,
      questContrib: 0,
      isMaster: false,
      isDeputy: false
    });
  }
  const baseCap = p.cap || (8 + (p.level || 1));
  const auraKeys = (p.activeAuras || []).map(a => a.key).filter(Boolean);
  const auraTxt = (p.activeAuras || []).map(a => a.name).join('、');
  return {
    inPledge: true,
    mine: {
      name: p.name,
      level: p.level || 1,
      exp: p.exp || 0,
      expNeed: p.expNeed ?? null,
      count: memberList.length,
      cap: Math.max(baseCap + 1, memberList.length),
      notice: auraTxt ? `啟用光環：${auraTxt}` : (p.notice || '十大血盟成員互助練功中（免審核直接加入）'),
      isMaster: false,
      isDeputy: false,
      hasDeputy: !!p.deputy,
      members: memberList,
      applicants: [],
      autoBless: auraKeys,
      searchStock: p.searchStock ?? 0,
      stockCap: Math.max(300, ((p.level || 1) + 2) * 100),
      dragonRate: 2,
      quest: { points: 0, questsDone: 0, maxQuests: 3, openCost: 10000, quest: null },
      blessings: p.activeAuras || []
    }
  };
}

function getSimOnlineCount() {
  const botCount = simState.botsBrief?.length || simState.summary?.botCount || 0;
  return botCount ? botCount + (simState.inspectingBotAccount ? 0 : 1) : 1;
}

function getSimTaxPool() {
  if (simState.market?.totalTax != null && Number.isFinite(Number(simState.market.totalTax))) {
    return Math.max(0, Math.round(Number(simState.market.totalTax)));
  }
  if (simState.summary?.totalTax != null && Number.isFinite(Number(simState.summary.totalTax))) {
    return Math.max(0, Math.round(Number(simState.summary.totalTax)));
  }
  const vol = Number(simState.market?.totalVolume || simState.summary?.totalVolume || 0);
  if (vol <= 0) return 0;
  const taxRate = Number(window.__simMultipliers?.market_tax ?? simState.cfg?.multipliers?.market_tax ?? 0.1);
  return Math.max(0, Math.round(vol * taxRate));
}

function syncSimWorldTaxEl() {
  const tax = getSimTaxPool();
  if (typeof window !== 'undefined') {
    window.__simWorldTax = tax;
  }
  if (typeof document === 'undefined') return;
  const el = document.getElementById('tax-pool');
  if (!el) return;
  if (tax > 0) {
    el.textContent = `城堡稅收：💰 ${tax.toLocaleString()} 金幣`;
    el.style.display = '';
  } else {
    el.style.display = 'none';
  }
}

const ALL_CHAT_ALLOWED_TAGS = new Set([
  '試煉完成',
  '潘朵拉十連', '海賊寶箱', '魔法娃娃', '娃娃合成',
  '強化成功', '祝武防強化', '古代臂甲強化', '衝裝爆裂',
  '祝武防洗字首', '飾品洗字首', '洗字首詛咒', '解除詛咒',
  '詛咒神裝保留', '詛咒爆裂', '養裝進階', '商賭衝裝',
  '賭徒備品三字首'
]);

const NOTICE_ALLOWED_TAGS = new Set([
  '滿級轉生',
  '週期重生',
  '商人贊助',
  '阿肥提煉',
  '詛咒神裝誕生',
  '世界王討伐',
  '世界王逃脫'
]);

function extractEventTag(text) {
  const m = /^【(.+?)】/.exec(String(text || ''));
  return m ? m[1] : '';
}

function getTickWindowMs(tick) {
  const parsedAnchor = Date.parse(simState.updatedAt || '');
  const anchorMs = Number.isFinite(parsedAnchor) ? parsedAnchor : Date.now();
  const refTick = Math.max(1, Number(simState.latestTick) || Number(simState.viewingTick) || 1);
  const ticksPerHour = Math.max(1, Number(simState.ticksPerHour) || 1);
  const tickStepMs = Math.round(3600000 / ticksPerHour);
  const end = anchorMs - (refTick - Number(tick || refTick)) * tickStepMs;
  return { start: end - tickStepMs, end, step: tickStepMs, refTick };
}

function getSimChatMessages() {
  const picked = [];
  for (const e of (simState.summary?.recentEvents || [])) {
    if (!e || !ALL_CHAT_ALLOWED_TAGS.has(extractEventTag(e.text))) continue;
    picked.push(e);
    if (picked.length >= 30) break;
  }
  picked.reverse();
  const byTick = new Map();
  for (const e of picked) {
    const t = Number(e.tick) || 1;
    if (!byTick.has(t)) byTick.set(t, []);
    byTick.get(t).push(e);
  }
  const msgs = [];
  for (const [t, list] of byTick) {
    const win = getTickWindowMs(t);
    const count = list.length;
    for (let i = 0; i < count; i++) {
      const e = list[i];
      const baseFrac = count === 1 ? 0.45 : (0.08 + (i / Math.max(1, count - 1)) * 0.78);
      const jitter = ((fnv1a32(`evts|${t}|${i}|${e.text}`) % 11) - 5) * 0.008;
      const frac = Math.max(0.03, Math.min(0.92, baseFrac + jitter));
      const ts = Math.round(win.start + frac * win.step);
      msgs.push({
        time: formatChatTimestamp(ts),
        ts,
        tick: t,
        user: '📢 世界動態',
        name: '世界動態',
        text: e.text,
        cls: 'sys'
      });
    }
  }
  return msgs.sort((a, b) => a.ts - b.ts);
}

function formatNoticeTimestamp(ts) {
  const d = new Date(Number(ts) || Date.now());
  return `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function getSimNoticeMessages() {
  const picked = [];
  for (const e of (simState.summary?.recentEvents || [])) {
    if (!e || !NOTICE_ALLOWED_TAGS.has(extractEventTag(e.text))) continue;
    picked.push(e);
    if (picked.length >= 40) break;
  }
  picked.reverse();
  const byTick = new Map();
  for (const e of picked) {
    const t = Number(e.tick) || 1;
    if (!byTick.has(t)) byTick.set(t, []);
    byTick.get(t).push(e);
  }
  const msgs = [];
  for (const [t, list] of byTick) {
    const win = getTickWindowMs(t);
    const count = list.length;
    for (let i = 0; i < count; i++) {
      const e = list[i];
      const baseFrac = count === 1 ? 0.5 : (0.12 + (i / Math.max(1, count - 1)) * 0.74);
      const ts = Math.round(win.start + baseFrac * win.step);
      msgs.push({
        chan: 'notice',
        time: formatNoticeTimestamp(ts),
        ts,
        tick: t,
        user: '📢 全服通知',
        name: '全服通知',
        text: e.text,
        cls: 'sys'
      });
    }
  }
  return msgs.sort((a, b) => a.ts - b.ts);
}

const PLEDGE_CHAT_ALLOWED_TAGS = new Set([
  '十大血盟',
  '血盟升級',
  '血盟光環'
]);

function getSimPledgeChatMessages() {
  const pid = getJoinedBotPledgeId();
  if (!pid) return [];
  const p = (simState.pledges || []).find(x => x.id === pid);
  if (!p || !p.name) return [];
  const marker = `「${p.name}」`;
  const msgs = [];
  for (const e of (simState.summary?.recentEvents || [])) {
    if (!e || !PLEDGE_CHAT_ALLOWED_TAGS.has(extractEventTag(e.text))) continue;
    if (!String(e.text).includes(marker)) continue;
    msgs.push({ chan: 'pledge', time: `T${e.tick}`, user: '📢 血盟動態', name: '血盟動態', text: e.text, cls: 'sys' });
    if (msgs.length >= 60) break;
  }
  return msgs.reverse();
}

let cachedHumanChatMsgs = [];
let cachedHumanNoticeMsgs = [];
let cachedHumanPledgeMsgs = [];

function startOfTodayMs() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function getTodayMMDD() {
  const d = new Date();
  return `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`;
}

function stripHtmlText(s) {
  return String(s || '')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .trim();
}

function formatHHMM(ts) {
  const d = new Date(Number(ts) || Date.now());
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function formatChatTimestamp(ts) {
  const n = Number(ts) || Date.now();
  const d = new Date(n);
  const hhmm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (n >= startOfTodayMs()) return hhmm;
  return `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')} ${hhmm}`;
}

function isTodayHumanNotice(m) {
  if (!m || m.name === '全服通知') return false;
  if (Number.isFinite(Number(m.ts)) && Number(m.ts) > 0) {
    return Number(m.ts) >= startOfTodayMs();
  }
  const t = String(m.time || '').trim();
  return t.startsWith(getTodayMMDD());
}

function fnv1a32(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function getStableBotReactionPool() {
  const humanName = getActiveHumanCharName();
  return (simState.botsBrief || [])
    .filter(b => b && b.name && b.name !== humanName)
    .slice()
    .sort((a, b) => String(a.account || a.name).localeCompare(String(b.account || b.name)));
}

function shortenPlayerName(rawName, hash = 0) {
  const orig = String(rawName || '').trim();
  if (!orig) return '大老';
  const stripped = orig.replace(/^[xXoO_\.\s]+|[xXoO_\.\s]+$/g, '');
  const base = stripped.length >= 2 ? stripped : orig;
  if (base.length <= 2) return base;
  const mode = hash % 3;
  if (mode === 0) return base;
  if (mode === 1) return base.slice(0, 2);
  return base.length >= 4 ? base.slice(-2) : base.slice(0, 2);
}

function classifyNoticeReaction(cleanText) {
  if (/失敗|爆裂|碎|沒有變化|詛咒/.test(cleanText)) return 'fail';
  if (/羅馬競技場|擊敗了/.test(cleanText)) return 'duel';
  if (/紫娃|金娃|紅娃|娃娃合成/.test(cleanText)) return 'doll';
  return 'win';
}

const NOTICE_REACT_TEMPLATES = {
  doll: [
    'CCCC 快吸',
    '太歐了吧 笑死',
    '超好笑 這運氣根本偷改機率',
    '我合好幾次都槓龜 哭啊',
    '太猛了 根本歐皇',
    '別人的合成永遠比較香 超好笑',
    '這隻超強 恭喜',
    '懂玩 可以去買樂透了',
    '{who} 是真的扯'
  ],
  win: [
    'ccc',
    '太扯了吧 根本天選',
    '笑死 運氣全被你吸光',
    '{who} 好猛',
    '真的假的 打啥出的啊',
    '羨慕死 可以分一點歐氣嗎',
    '66666 有夠有料',
    '超好笑 這什麼神仙運氣',
    '怕爆 大家都在出裝',
    '要上架了嗎 多少'
  ],
  fail: [
    '笑死 又爆',
    '超好笑 真的日常',
    '幫QQ',
    '開始懷疑人生了...',
    '又一個詛咒聖體',
    '{who} 是真的勇',
    '沒破就好 再點啊',
    '剛我也點爆兩把 超哭',
    '有夠扯 連我也跟著心痛',
    '這機率真的看開就好'
  ],
  duel: [
    '好兇 吃瓜吃起來',
    '笑死 奇岩門口見',
    '這實力差好多 有夠狠',
    '超好笑 火藥味好重',
    '下場我也想排排看',
    '圍觀群眾路過'
  ]
};

const PERSONALITY_REACT_TEMPLATES = {
  fail: {
    merchant: ['祝武防我有補架 要的自拉', '缺卷可以看一下交易所 剛上'],
    gambler: ['衝就對了 再一下就過', '沒碎就是贏 繼續點'],
    conservative: ['還好我都直接拉現成的 不敢點', '所以我說直購最穩...'],
    grinder: ['沒事 掛回水錢明天再戰', '去打兩輪龍洞補個卷再來'],
    balanced: ['先停手冷靜一下 真的太黑', '換個時間再點看看']
  },
  win: {
    merchant: ['要出掉嗎 有興趣收', '這件剛剛好缺貨 便宜出嗎'],
    gambler: ['為什麼都你過 我狂爆是怎樣', '哭啊 我也想過一次'],
    conservative: ['太狠了 我乖乖農材料就好', '羨慕 但我還是存錢買穩的'],
    grinder: ['掛一整天都沒看到 原來在你那', '我還在蹲怪 你已經卒業了'],
    balanced: ['恭喜 要不要順便洗字首', '這波賺爛了吧']
  },
  doll: {
    merchant: ['合到這隻省超多錢', '省了一波大的 恭喜'],
    gambler: ['可惡 害我手又癢想去合了', '剛爆裝看到這個更想拼一把'],
    conservative: ['好猛...但我不敢合 怕全滅', '看你們合就好 我心臟不夠'],
    grinder: ['帶這隻掛機一定爽死', '這隻練功效率直接起飛'],
    balanced: ['今天出好多娃 感覺有玄學', '這波不虧 恭喜啦']
  },
  duel: {
    merchant: ['打架記得多帶紅水 我架上都有', '打完記得補水 我便宜上'],
    gambler: ['押誰贏 有沒有盤口', '下次算我一個 看誰比較硬'],
    conservative: ['和平玩家旁邊看戲就好', '太刺激了 我繼續安全區發呆'],
    grinder: ['打完繼續回去練等比較實際', '看戲完回去掛網了'],
    balanced: ['兩邊裝備都很頂欸', '切磋一下氣氛不錯']
  }
};

function getPersonalityFlavoredLine(bot, kind, hash, rawWho) {
  const shortWho = shortenPlayerName(rawWho, hash);
  const pers = bot?.personality;
  const persPool = pers && PERSONALITY_REACT_TEMPLATES[kind]?.[pers];
  if (persPool && persPool.length && (hash % 2 === 0)) {
    return persPool[(hash >>> 1) % persPool.length].replace(/\{who\}/g, shortWho);
  }
  const pool = NOTICE_REACT_TEMPLATES[kind] || NOTICE_REACT_TEMPLATES.win;
  return pool[hash % pool.length].replace(/\{who\}/g, shortWho);
}

function buildBotReactionsForNotice(noticeObj, stablePool) {
  if (!noticeObj || !stablePool.length) return [];
  const cleanText = stripHtmlText(noticeObj.html || noticeObj.text || '');
  if (!cleanText) return [];

  const kind = classifyNoticeReaction(cleanText);
  const ts = Number(noticeObj.ts) || Date.now();
  const timeStr = formatHHMM(ts);
  const mWho = /^(?:恭喜\s+)?(\S+?)\s+(?:打倒|把|在羅馬競技場)/.exec(cleanText);
  const who = (mWho && mWho[1]) || getActiveHumanCharName() || '大老';

  const seed = `${ts}|${cleanText.length}|${cleanText}`;
  const countBucket = fnv1a32(`${seed}#count`) % 100;
  // 0 (30%) and 1 (30%) most frequent, 2 (25%) next, 3 (15%) rarest
  const replyCount = countBucket < 30 ? 0 : countBucket < 60 ? 1 : countBucket < 85 ? 2 : 3;
  if (replyCount <= 0) return [];

  const pool = NOTICE_REACT_TEMPLATES[kind] || NOTICE_REACT_TEMPLATES.win;
  const n = stablePool.length;
  const maxReplies = Math.min(replyCount, n);
  const usedBots = new Set();
  const usedLines = new Set();
  const out = [];

  for (let k = 0; k < maxReplies; k++) {
    const h = fnv1a32(`${seed}#${k + 1}`);
    let idx = h % n;
    for (let step = 0; step < n && usedBots.has(idx); step++) {
      idx = (idx + 1) % n;
    }
    usedBots.add(idx);
    const bot = stablePool[idx];

    let line = getPersonalityFlavoredLine(bot, kind, h >>> 4, who);
    if (usedLines.has(line)) {
      const shortWho = shortenPlayerName(who, h >>> 4);
      for (let t = 0; t < pool.length; t++) {
        const cand = pool[((h >>> 4) + t + 1) % pool.length].replace(/\{who\}/g, shortWho);
        if (!usedLines.has(cand)) {
          line = cand;
          break;
        }
      }
    }
    usedLines.add(line);
    out.push({ time: timeStr, ts: ts + k + 1, user: bot.name, name: bot.name, text: line, _simReact: true });
  }
  return out;
}

function isReactionOffCooldown(kind, ts, lastAtMap) {
  const cooldown = kind === 'fail' ? 25000 : 15000;
  const prev = lastAtMap.get(kind) || 0;
  return (ts - prev) >= cooldown;
}

function computeTodayReactionsState() {
  const pool = getStableBotReactionPool();
  const todayNotices = cachedHumanNoticeMsgs
    .filter(isTodayHumanNotice)
    .slice()
    .sort((a, b) => (Number(a.ts) || 0) - (Number(b.ts) || 0));
  const lastAtMap = new Map();
  const reacted = [];
  for (const nObj of todayNotices) {
    const cleanText = stripHtmlText(nObj.html || nObj.text || '');
    if (!cleanText) continue;
    const kind = classifyNoticeReaction(cleanText);
    const ts = Number(nObj.ts) || 0;
    if (!isReactionOffCooldown(kind, ts, lastAtMap)) continue;
    const res = pool.length ? buildBotReactionsForNotice(nObj, pool) : [];
    // Only start cooldown when at least 1 bot actually replied
    if (res.length) {
      lastAtMap.set(kind, ts);
      reacted.push(res);
    }
  }
  return { msgs: reacted.slice(-12).flat(), lastAtMap };
}

function buildTodayNoticeChatReactions() {
  return computeTodayReactionsState().msgs;
}

const AMBIENT_QA_POOL = [
  ['早安', '早安'],
  ['hi', null],
  ['11缺1喔', null],
  ['剛太累 睡著...', '笑死 難怪沒看到人'],
  ['奧塔21要幾等', '58'],
  ['10樓王沒人要吃嗎', '剛被吃掉了'],
  ['遺忘飛龍怎麼都沒看見', '他忙著整點客串'],
  ['智妖要怎點比較好', '先點滿智吧 掛網比較快'],
  ['有人收嗎 多一把武器', '看多少啊 便宜就拉'],
  ['先去做事 晚點再掛', null],
  ['笑死 今天爆率是不是偷調高', '有感 我剛剛也連爆'],
  ['超好笑 掛整晚包滿沒清', '我也常忘記清包XD'],
  ['收黑魔石 有人要賣嗎', '架上好像有看到 自己拉'],
  ['古代臂甲好難打...', '只能蹲了 慢慢農'],
  ['這遊戲有毒 停不下來', '真的 一不小心看整天'],
  ['有人知道祝武哪裡比較會掉嗎', '王比較常掉 或是蹲龍洞'],
  ['收對飾品施法卷 有的密', null],
  ['今天伺服好順', '剛更新完吧'],
  ['太非了吧 連十槓龜', '超好笑 同路人 拍拍']
];

const EVENT_BANTER_LINES = {
  curse: [
    '又一個詛咒聖體',
    '笑死 開始懷疑人生了',
    '{who} 出現對手了',
    '這味道太熟悉了...'
  ],
  fail: [
    '又爆',
    '笑死 日常發揮',
    '幫QQ',
    '還好我都直接買現成的'
  ],
  boss: [
    '剛這隻掉啥',
    '10樓王等下沒人吃嗎',
    '太快打完了吧 根本沒摸到',
    '有打到卷嗎'
  ],
  gacha: [
    'cccc',
    '超好笑 又有人歐起來',
    '真的假的 分一點運氣',
    '羨慕'
  ],
  enhance: [
    '哇 這波直接起飛',
    '好牛...羨慕',
    '又要上架賣了嗎',
    '這個運氣真的頂'
  ]
};

function formatShortMarketPrice(price) {
  const n = Math.round(Number(price) || 0);
  if (n >= 100000000) return `${(n / 100000000).toFixed(1).replace(/\.0$/, '')}e`;
  if (n >= 10000) return `${Math.round(n / 10000)}w`;
  return String(n);
}

function isPublicActiveSimListing(m, latestTick) {
  if (!m || m.status !== 'open' || !m.sellerName) return false;
  if (simState.boughtSimIds.has(m.id)) return false;
  if (m.target_name || m.isHumanOrder) return false;
  if (m.expireTick && Number(m.expireTick) <= latestTick) return false;
  return true;
}

function formatMarketExactName(entry) {
  const view = entry?.view || entry?.item || {};
  const rawName = String(view.n || entry?.item?.n || '').trim();
  const en = Number(view.en ?? entry?.item?.en ?? 0);
  const enStr = en > 0 ? `+${en} ` : '';
  return `${enStr}${rawName}`.trim();
}

function buildChatEquipView(entry) {
  const gd = simState.gd;
  const itemName = entry?.item?.n || entry?.view?.n || '';
  if (!itemName) return null;
  const clean = itemName.replace(/^★/, '');
  const def = gd?.items?.[itemName] || gd?.items?.[clean] || {};
  if (!['武器', '防具', '飾品'].includes(def.type)) return null;

  const en = Number(entry?.item?.en ?? entry?.view?.en ?? 0);
  const cnt = Number(entry?.item?.cnt ?? entry?.view?.cnt ?? 1) || 1;
  const icon = getCleanItemIcon(gd, itemName);
  if (typeof window !== 'undefined' && typeof window.__mockItemView === 'function') {
    try {
      const nv = window.__mockItemView(Object.assign({ n: itemName, cnt, en }, entry.item || {}));
      if (nv && nv.n) {
        return Object.assign({}, nv, {
          n: en > 0 && !String(nv.n).includes(`+${en}`) ? `${nv.n} +${en}` : nv.n,
          icon: nv.icon || icon
        });
      }
    } catch {}
  }
  return Object.assign({}, entry.view || {}, {
    id: clean,
    n: en > 0 ? `${itemName} +${en}` : itemName,
    en,
    cnt,
    icon
  });
}

function pickDeterministicBot(stablePool, seedKey, preferPers = null, excludeSet = null) {
  if (!stablePool.length) return null;
  let candidates = stablePool;
  if (Array.isArray(preferPers) && preferPers.length) {
    const sub = stablePool.filter(b => preferPers.includes(b.personality));
    if (sub.length && (fnv1a32(`${seedKey}#p`) % 4) !== 0) candidates = sub;
  }
  const h = fnv1a32(seedKey);
  const n = candidates.length;
  for (let step = 0; step < n; step++) {
    const b = candidates[(h + step) % n];
    if (!excludeSet || !excludeSet.has(b.name)) return b;
  }
  return candidates[h % n];
}

function buildAmbientSimChatMessages() {
  const stablePool = getStableBotReactionPool();
  if (!stablePool.length) return [];
  const latestTick = Math.max(1, Number(simState.viewingTick) || Number(simState.latestTick) || 1);
  const startTick = Math.max(1, latestTick - 15);

  // Collect all currently active & public simulated listings (matching 交易所 view)
  const activeListings = [];
  const marketByTick = new Map();
  for (const m of (simState.market?.list || [])) {
    if (!isPublicActiveSimListing(m, latestTick)) continue;
    activeListings.push(m);
    const t = Number(m.listedTick) || 0;
    if (t < startTick || t > latestTick) continue;
    if (!marketByTick.has(t)) marketByTick.set(t, []);
    marketByTick.get(t).push(m);
  }
  const askableListings = activeListings.filter(m => {
    const name = String(m.item?.n || m.view?.n || '');
    return /魔法書|精靈水晶|卷軸|臂甲|斗篷|腰帶|項鍊|戒指|魔杖|弓|劍|爪|刀|盔|甲|盾|靴/.test(name);
  });

  // Index recentEvents by tick
  const eventsByTick = new Map();
  for (const e of (simState.summary?.recentEvents || [])) {
    if (!e || !e.tick || e.tick < startTick || e.tick > latestTick) continue;
    if (!eventsByTick.has(e.tick)) eventsByTick.set(e.tick, []);
    eventsByTick.get(e.tick).push(e);
  }

  const out = [];
  const recentUsedLines = [];
  const markLineUsed = (txt) => {
    recentUsedLines.push(txt);
    if (recentUsedLines.length > 10) recentUsedLines.shift();
  };
  const pickFreshLine = (pool, seedHash, formatter = s => s) => {
    for (let step = 0; step < pool.length; step++) {
      const cand = formatter(pool[(seedHash + step) % pool.length]);
      if (!recentUsedLines.includes(cand)) {
        markLineUsed(cand);
        return cand;
      }
    }
    const fallback = formatter(pool[seedHash % pool.length]);
    markLineUsed(fallback);
    return fallback;
  };

  for (let t = startTick; t <= latestTick; t++) {
    const win = getTickWindowMs(t);
    const usedNames = new Set();

    // 1) Real market shelf shoutout (~45% of ticks when active listings exist)
    const listings = marketByTick.get(t);
    if (listings && listings.length && (fnv1a32(`mkt_on|${t}`) % 100) < 45) {
      const sorted = listings.slice().sort((a, b) => (Number(b.price) || 0) - (Number(a.price) || 0));
      const pickIdx = fnv1a32(`mkt_pick|${t}`) % Math.min(4, sorted.length);
      const itemEntry = sorted[pickIdx];
      const exactName = formatMarketExactName(itemEntry);
      const priceStr = formatShortMarketPrice(itemEntry.price);
      const eqShare = buildChatEquipView(itemEntry);
      const shoutTemplates = eqShare ? [
        `便宜賣 ${priceStr} 換水錢 `,
        `${priceStr} 已上架 要的自拉 `,
        `架上有放 便宜出 `
      ] : [
        `${exactName} ${priceStr} 已上`,
        `${exactName} 上架摟 要的自拉`,
        `便宜賣 ${exactName} 換水錢`,
        `架上有補 ${exactName} ${priceStr}`,
        `${exactName} 便宜賣 需要的自拉`
      ];
      const shHash = fnv1a32(`mkt_txt|${t}|${itemEntry.id}`);
      const frac = 0.14 + (shHash % 35) * 0.01;
      const ts = Math.round(win.start + frac * win.step);
      usedNames.add(itemEntry.sellerName);
      out.push({
        time: formatChatTimestamp(ts),
        ts,
        tick: t,
        user: itemEntry.sellerName,
        name: itemEntry.sellerName,
        text: shoutTemplates[shHash % shoutTemplates.length],
        ...(eqShare ? { eq: eqShare } : {}),
        _simAmbient: true
      });
    }

    // 2) Short reaction to a real event in this tick (~45% chance; 55% silent)
    const tickEvents = eventsByTick.get(t);
    if (tickEvents && tickEvents.length && (fnv1a32(`evb_on|${t}`) % 100) < 45) {
      const ev = tickEvents[fnv1a32(`evb_pick|${t}`) % tickEvents.length];
      const tag = extractEventTag(ev.text);
      const cat = (tag === '洗字首詛咒' || tag === '詛咒爆裂') ? 'curse'
        : tag === '衝裝爆裂' ? 'fail'
        : tag === '世界王討伐' ? 'boss'
        : (tag === '娃娃合成' || tag === '潘朵拉十連' || tag === '海賊寶箱') ? 'gacha'
        : 'enhance';
      const lines = EVENT_BANTER_LINES[cat];
      const mActor = /^【.+?】\s*(\S+)/.exec(ev.text);
      const actorName = (mActor && mActor[1]) || '';
      if (actorName) usedNames.add(actorName);
      const prefer = cat === 'fail' ? ['gambler', 'balanced', 'conservative']
        : cat === 'curse' ? ['gambler', 'grinder']
        : cat === 'boss' ? ['grinder', 'balanced']
        : null;
      const bot = pickDeterministicBot(stablePool, `evb_bot|${t}|${cat}`, prefer, usedNames);
      if (bot && lines) {
        usedNames.add(bot.name);
        const lh = fnv1a32(`evb_line|${t}|${ev.text}`);
        const frac = 0.45 + (lh % 30) * 0.01;
        const ts = Math.round(win.start + frac * win.step);
        const shortWho = shortenPlayerName(actorName, lh);
        const text = pickFreshLine(lines, lh, s => s.replace(/\{who\}/g, shortWho));
        out.push({
          time: formatChatTimestamp(ts),
          ts,
          tick: t,
          user: bot.name,
          name: bot.name,
          text,
          _simAmbient: true
        });
      }
    }

    // 3) Casual Threads-style chatter / Live Market Q&A (~40% of ticks, <= 1 beat)
    if ((fnv1a32(`qa_on|${t}`) % 100) < 40) {
      const qHash = fnv1a32(`qa_pick|${t}`);
      const useMarketQa = askableListings.length > 0 && (qHash % 4) === 0;
      if (useMarketQa) {
        const targetItem = askableListings[fnv1a32(`qa_mkt|${t}`) % askableListings.length];
        const cleanItem = formatMarketExactName(targetItem);
        const priceStr = formatShortMarketPrice(targetItem.price);
        const asker = pickDeterministicBot(stablePool, `qa_ask|${t}`, null, usedNames);
        if (asker && asker.name !== targetItem.sellerName) {
          usedNames.add(asker.name);
          const qTs = Math.round(win.start + (0.24 + (qHash % 38) * 0.01) * win.step);
          out.push({
            time: formatChatTimestamp(qTs),
            ts: qTs,
            tick: t,
            user: asker.name,
            name: asker.name,
            text: `有人賣 ${cleanItem} 嗎`,
            _simAmbient: true
          });
          if ((fnv1a32(`qa_mkt_rep|${t}`) % 100) < 65) {
            const bySeller = (fnv1a32(`qa_mkt_by|${t}`) % 2) === 0;
            const responderName = bySeller ? targetItem.sellerName : (pickDeterministicBot(stablePool, `qa_rep|${t}`, ['merchant', 'balanced'], usedNames)?.name || targetItem.sellerName);
            const repText = responderName === targetItem.sellerName
              ? `我有上 ${priceStr} 要的自拉`
              : `架上剛剛看到有人賣 ${priceStr}`;
            const aTs = Math.min(win.end - 30000, qTs + (40 + (fnv1a32(`qa_delay|${t}`) % 180)) * 1000);
            out.push({
              time: formatChatTimestamp(aTs),
              ts: aTs,
              tick: t,
              user: responderName,
              name: responderName,
              text: repText,
              _simAmbient: true
            });
          }
        }
      } else {
        let pickIdx = qHash % AMBIENT_QA_POOL.length;
        for (let step = 0; step < AMBIENT_QA_POOL.length; step++) {
          const candQ = AMBIENT_QA_POOL[(qHash + step) % AMBIENT_QA_POOL.length][0];
          if (!recentUsedLines.includes(candQ)) {
            pickIdx = (qHash + step) % AMBIENT_QA_POOL.length;
            break;
          }
        }
        const [qText, aText] = AMBIENT_QA_POOL[pickIdx];
        markLineUsed(qText);
        const asker = pickDeterministicBot(stablePool, `qa_ask|${t}`, null, usedNames);
        if (asker) {
          usedNames.add(asker.name);
          const qFrac = 0.25 + (qHash % 40) * 0.01;
          const qTs = Math.round(win.start + qFrac * win.step);
          out.push({
            time: formatChatTimestamp(qTs),
            ts: qTs,
            tick: t,
            user: asker.name,
            name: asker.name,
            text: qText,
            _simAmbient: true
          });
          if (aText && (fnv1a32(`qa_ans_on|${t}`) % 100) < 55) {
            const responder = pickDeterministicBot(stablePool, `qa_rep|${t}`, ['balanced', 'grinder', 'merchant'], usedNames);
            if (responder) {
              const aTs = Math.min(win.end - 30000, qTs + (45 + (fnv1a32(`qa_delay|${t}`) % 210)) * 1000);
              out.push({
                time: formatChatTimestamp(aTs),
                ts: aTs,
                tick: t,
                user: responder.name,
                name: responder.name,
                text: aText,
                _simAmbient: true
              });
            }
          }
        }
      }
    }
  }

  return out.sort((a, b) => a.ts - b.ts).slice(-24);
}

const lastLiveReactAt = new Map();

function pushWorldMeta(sock) {
  if (!sock) return;
  if (typeof window !== 'undefined' && window.__simMultipliers) {
    sock.fire('__econ', {
      drop: window.__simMultipliers.drop_mul ?? 1,
      gold: window.__simMultipliers.gold_mul ?? 1,
      wb: window.__simMultipliers.wb_drop_mul ?? 1
    });
  }
  const botCount = simState.botsBrief?.length || simState.summary?.botCount || 0;
  if (!botCount) return;

  const avg = getSimServerLevel();
  if (avg != null) {
    sock.fire('serverLevel', avg);
  }
  sock.fire('onlineCount', getSimOnlineCount());
  syncSimWorldTaxEl();
  if (simState.joinedBotPartyId && !(simState.parties || []).some(x => x.id === simState.joinedBotPartyId)) {
    simState.joinedBotPartyId = null;
    sock.fire('partyState', null);
    sock.fire('partyList', buildSimPartyListItems());
    sock.fire('toast', '模擬隊伍成員已分散，隊伍已解散');
  }
  const activeBotPledgeId = getJoinedBotPledgeId();
  if (activeBotPledgeId) {
    origEmitRef?.call(sock, 'simRefreshStats');
    const pop = typeof document !== 'undefined' && document.getElementById('pledge-popup');
    if (pop && !pop.classList.contains('hidden')) {
      sock.fire('pledgeState', buildJoinedBotPledgeState() || { inPledge: false, list: buildSimPledgeListItems() });
    }
  }

  sock.fire('chatHistory', cachedHumanChatMsgs);
  sock.fire('noticeHistory', cachedHumanNoticeMsgs);
  sock.fire('pledgeChatHistory', cachedHumanPledgeMsgs);
}

let origEmitRef = null;
const pendingOutgoingChatQueue = [];
let deferredChatRefreshPending = false;

function mergeHumanAndCloudChat(localHumanMsgs) {
  const cutoffMs = Date.now() - 72 * 3600 * 1000;
  const cloudMsgs = (window.__qkCloud?.getGlobalChatMsgs?.() || [])
    .filter(m => m && (Number(m.ts) || 0) >= cutoffMs)
    .map(m => Object.assign({}, m, { time: formatChatTimestamp(m.ts) }));

  const out = cloudMsgs.slice();
  for (const lm of (localHumanMsgs || [])) {
    if (!lm || lm._cloudChat || lm._simReact || lm._simAmbient) continue;
    const lTs = Number(lm.ts) || Date.now();
    if (lTs < cutoffMs) continue;
    const lUser = lm.user || lm.name || '';
    const lText = String(lm.text || '');
    const dupInCloud = cloudMsgs.some(cm =>
      (cm.user || cm.name) === lUser &&
      String(cm.text || '') === lText &&
      Math.abs((Number(cm.ts) || 0) - lTs) <= 120000
    );
    if (dupInCloud) continue;
    out.push(Object.assign({}, lm, { ts: lTs, time: formatChatTimestamp(lTs) }));
  }
  return out;
}

function rebuildAndFireChatHistory() {
  if (!simState.activeSocket) return;
  const ae = typeof document !== 'undefined' ? document.activeElement : null;
  if (ae && ae.id === 'chat-in') {
    if (!deferredChatRefreshPending) {
      deferredChatRefreshPending = true;
      ae.addEventListener('blur', () => {
        deferredChatRefreshPending = false;
        rebuildAndFireChatHistory();
      }, { once: true });
    }
    return;
  }
  simState.activeSocket.fire('chatHistory', cachedHumanChatMsgs);
}

function isGlobalChatVisible() {
  if (typeof document === 'undefined' || document.visibilityState !== 'visible') return false;
  const chatTab = document.querySelector('#tabbar .tab[data-tab="chat"].active');
  if (chatTab) {
    const activeSub = document.querySelector('#panel .subtab[data-cchan].active');
    if (!activeSub || activeSub.dataset.cchan === 'all') return true;
  }
  const wideChat = document.getElementById('wide-chat');
  if (wideChat && wideChat.offsetParent !== null) {
    const wcAll = wideChat.querySelector('.wc-tab[data-chan="all"].active');
    if (wcAll) return true;
  }
  return false;
}

// Wrap GolineSocket to merge 100 simulated bots into ServerLevel, OnlineCount, Zones, Rankings, ViewPlayer, and Market
function installSocketHooks() {
  const GS = window.GolineSocket;
  if (!GS || GS.prototype.__simPatched) return;
  GS.prototype.__simPatched = true;

  const origOn = GS.prototype.on;
  GS.prototype.on = function (...args) {
    simState.activeSocket = this;
    return origOn.apply(this, args);
  };

  const origFire = GS.prototype.fire;
  GS.prototype.fire = function (ev, payload) {
    simState.activeSocket = this;
    if (ev === 'toast' && typeof payload === 'string' && payload.includes('線上版的血盟要等資料庫更新後才開放') && simState.pledges.length > 0) {
      const st = getJoinedBotPledgeId() ? buildJoinedBotPledgeState() : { inPledge: false, list: buildSimPledgeListItems() };
      return origFire.call(this, 'pledgeState', st);
    }
    if (ev === 'chatHistory' && Array.isArray(payload)) {
      const humanMsgs = payload.filter(m => m && !m._simReact && !m._simAmbient && !m._cloudChat && m.name !== '世界動態' && m.name !== '交易所');
      cachedHumanChatMsgs = humanMsgs.slice(-60);
      const mergedHumans = mergeHumanAndCloudChat(humanMsgs);
      const reactMsgs = simState.botsBrief.length ? buildTodayNoticeChatReactions() : [];
      if (simState.botsBrief.length) {
        const simMsgs = getSimChatMessages();
        const ambientMsgs = buildAmbientSimChatMessages();
        const simTimeline = [...simMsgs, ...ambientMsgs]
          .sort((a, b) => (Number(a.ts) || 0) - (Number(b.ts) || 0))
          .slice(-40);
        payload = [...simTimeline, ...mergedHumans, ...reactMsgs]
          .sort((a, b) => (Number(a.ts) || 0) - (Number(b.ts) || 0))
          .slice(-80);
      } else {
        payload = [...mergedHumans, ...reactMsgs]
          .sort((a, b) => (Number(a.ts) || 0) - (Number(b.ts) || 0))
          .slice(-80);
      }
    } else if (ev === 'noticeHistory' && Array.isArray(payload)) {
      const humanNotices = payload.filter(isTodayHumanNotice);
      cachedHumanNoticeMsgs = humanNotices.slice(-60);
      if (simState.botsBrief.length) {
        const simNotices = getSimNoticeMessages();
        const { lastAtMap } = computeTodayReactionsState();
        lastLiveReactAt.clear();
        for (const [k, v] of lastAtMap) lastLiveReactAt.set(k, v);
        payload = [...simNotices, ...humanNotices];
      } else {
        payload = humanNotices;
      }
    } else if (ev === 'pledgeChatHistory' && Array.isArray(payload)) {
      const humanPledge = payload.filter(m => m && m.name !== '血盟動態');
      cachedHumanPledgeMsgs = humanPledge.slice(-60);
      if (simState.botsBrief.length) {
        payload = [...getSimPledgeChatMessages(), ...humanPledge];
      }
    } else if (ev === 'chat' && payload && !payload._simReact && !payload._simAmbient && payload.name !== '世界動態' && payload.name !== '全服通知' && payload.name !== '血盟動態') {
      if (payload.chan === 'notice') {
        if (isTodayHumanNotice(payload)) {
          cachedHumanNoticeMsgs = [...cachedHumanNoticeMsgs.filter(isTodayHumanNotice), payload].slice(-60);
          if (simState.botsBrief.length) {
            const cleanText = stripHtmlText(payload.html || payload.text || '');
            const kind = classifyNoticeReaction(cleanText);
            const ts = Number(payload.ts) || Date.now();
            if (isReactionOffCooldown(kind, ts, lastLiveReactAt)) {
              const reactions = buildBotReactionsForNotice(payload, getStableBotReactionPool());
              if (reactions.length) {
                lastLiveReactAt.set(kind, ts);
                reactions.forEach((r, idx) => {
                  setTimeout(() => origFire.call(this, 'chat', r), 1100 + idx * 1400);
                });
              }
            }
          }
        }
      } else if (payload.chan === 'pledge') {
        cachedHumanPledgeMsgs = [...cachedHumanPledgeMsgs, payload].slice(-60);
      } else if (!payload.chan || payload.chan === 'all') {
        const nowTs = Number(payload.ts) || Date.now();
        const withTs = Object.assign({}, payload, { ts: nowTs, time: formatChatTimestamp(nowTs) });
        cachedHumanChatMsgs = [...cachedHumanChatMsgs, withTs].slice(-60);
        const nowMs = Date.now();
        while (pendingOutgoingChatQueue.length && nowMs - pendingOutgoingChatQueue[0].at > 3000) {
          pendingOutgoingChatQueue.shift();
        }
        const matchIdx = pendingOutgoingChatQueue.findIndex(item =>
          item.text === String(payload.text || '') || (item.hasEq && !!payload.eq)
        );
        if (matchIdx >= 0) {
          pendingOutgoingChatQueue.splice(matchIdx, 1);
          window.__qkCloud?.sendGlobalChat?.({
            charName: payload.user || payload.name,
            text: payload.text || '',
            eq: payload.eq || null
          });
        }
      }
    }
    if (simState.botsBrief.length) {
      if (ev === 'serverLevel') {
        const avg = getSimServerLevel();
        if (avg != null) payload = avg;
      } else if (ev === 'onlineCount') {
        payload = getSimOnlineCount();
      } else if (ev === 'partyList' && Array.isArray(payload)) {
        const botParties = buildSimPartyListItems().filter(bp => !payload.some(x => x && x.id === bp.id));
        payload = [...botParties, ...payload];
      } else if (ev === 'partyState' && !payload && simState.joinedBotPartyId) {
        const joined = buildJoinedBotPartyPayload();
        if (joined) payload = joined;
      } else if (ev === 'pledgeState' && payload && !payload.inPledge) {
        if (getJoinedBotPledgeId()) {
          const joinedP = buildJoinedBotPledgeState();
          if (joinedP) payload = joinedP;
        }
        if (payload && !payload.inPledge && Array.isArray(payload.list)) {
          const simP = buildSimPledgeListItems().filter(sp => !payload.list.some(x => x && x.id === sp.id));
          payload = Object.assign({}, payload, { list: [...simP, ...payload.list] });
        }
      } else if (ev === 'state' && payload) {
        if (!simState.inspectingBotAccount && payload.char?.name) {
          getJoinedBotPledgeId(payload.char.name);
        }
        const zoneCounts = computeSimZoneCounts(payload.zoneId);
        payload.zoneCounts = zoneCounts;
        if (Array.isArray(payload.zones)) {
          for (const z of payload.zones) {
            z.players = zoneCounts[z.id] || 0;
          }
        }
      }
      if (ev === 'authOk' || ev === 'enterGame') {
        setTimeout(() => pushWorldMeta(this), 60);
      }
    }
    if (ev === 'state' && payload) {
      if (payload.mode === 'bosscombat') {
        const ctx = window.__wbSimBridge?.getBossContext?.();
        if (ctx && ctx.inCombat) window.__wbSim?.onHumanAttack?.(ctx);
      } else if (payload.mode === 'boss') {
        if (wbRaidState.pendingBossId) window.__wbSim?.stopRaid?.();
        else if (wbRaidState.raid && wbRaidState.raid.active && !wbRaidState.raid.paused) {
          window.__wbSim?.pauseRaid?.();
        }
      } else if (wbRaidState.raid || wbRaidState.pendingBossId) {
        window.__wbSim?.stopRaid?.();
      }
    }
    if (ev === 'authOk' || ev === 'enterGame') {
      setTimeout(() => renderHud(), 80);
    }
    return origFire.call(this, ev, payload);
  };

  const origEmit = GS.prototype.emit;
  origEmitRef = origEmit;
  GS.prototype.emit = function (ev, ...args) {
    simState.activeSocket = this;

    if (ev === 'chat' && (!args[2] || args[2] === 'all') && !simState.inspectingBotAccount) {
      const normText = String(args[0] ?? '').replace(/\s+/g, ' ').trim().slice(0, 100);
      if (normText || args[1]) {
        pendingOutgoingChatQueue.push({ text: normText, hasEq: !!args[1], at: Date.now() });
      }
      return origEmit.apply(this, [ev, ...args]);
    }

    if (ev === 'marketList') {
      setTimeout(async () => {
        await window.__qkCloud?.syncMarketFromCloud?.().catch(() => {});
        this.fire('market', buildSimulatedMarketRows());
        origEmit.call(this, 'mailList');
        syncIfNewTick(10000);
      }, 25);
      return;
    }

    if (ev === 'viewMarket') {
      if (args[0]) {
        setTimeout(async () => {
          await window.__qkCloud?.syncMarketFromCloud?.().catch(() => {});
          this.fire('market', buildSimulatedMarketRows());
          syncIfNewTick(10000);
        }, 25);
      }
      return;
    }

    if (ev === 'buyMarket' && Number(args[0]) >= 100000000000) {
      handleBuyCloudOrder(this, args[0]);
      return;
    }

    if (ev === 'cancelMarket' && Number(args[0]) >= 100000000000) {
      handleCancelCloudOrder(this, args[0]);
      return;
    }

    if (ev === 'placeBid' && Number(args[0]) >= 100000000000) {
      handleBidCloudOrder(this, args[0], args[1]);
      return;
    }

    if (ev === 'partyApply' && String(args[0] || '').startsWith('bot_pt_')) {
      const pid = String(args[0]);
      const p = (simState.parties || []).find(x => x.id === pid);
      if (p && (p.members?.length || 0) < (p.max || 3)) {
        simState.joinedBotPartyId = pid;
        setTimeout(() => {
          this.fire('partyState', buildJoinedBotPartyPayload());
          this.fire('toast', `已免審核加入「${p.name}」（${p.zoneName || '練功區'}）`);
        }, 20);
      } else {
        setTimeout(() => this.fire('toast', '該隊伍已滿或已解散'), 20);
      }
      return;
    }

    if (ev === 'partyLeave' && simState.joinedBotPartyId) {
      simState.joinedBotPartyId = null;
      setTimeout(() => {
        this.fire('partyState', null);
        this.fire('partyList', buildSimPartyListItems());
        this.fire('toast', '已離開模擬組隊');
      }, 20);
      return;
    }

    if (ev === 'openPledge' && getJoinedBotPledgeId()) {
      const st = buildJoinedBotPledgeState();
      if (st) {
        setTimeout(() => {
          this.fire('pledgeState', st);
          origEmit.call(this, 'simRefreshStats');
        }, 15);
        return;
      }
    }

    if (ev === 'getPledgeChat' && getJoinedBotPledgeId()) {
      setTimeout(() => {
        this.fire('pledgeChatHistory', cachedHumanPledgeMsgs);
      }, 15);
      return;
    }

    if (ev === 'pledgeApply' && String(args[0] || '').startsWith('pledge_')) {
      const pid = String(args[0]);
      const p = (simState.pledges || []).find(x => x.id === pid);
      if (p) {
        setJoinedBotPledgeId(pid);
        setTimeout(() => {
          this.fire('pledgeState', buildJoinedBotPledgeState());
          this.fire('pledgeChatHistory', cachedHumanPledgeMsgs);
          origEmit.call(this, 'simRefreshStats');
          this.fire('toast', `已免審核加入「${p.name}」（Lv.${p.level}）`);
        }, 20);
        return;
      }
    }

    if (ev === 'pledgeLeave' && getJoinedBotPledgeId()) {
      setJoinedBotPledgeId(null);
      setTimeout(() => {
        this.fire('pledgeState', { inPledge: false, list: buildSimPledgeListItems() });
        this.fire('pledgeChatHistory', cachedHumanPledgeMsgs);
        origEmit.call(this, 'simRefreshStats');
        this.fire('toast', '已退出血盟');
      }, 20);
      return;
    }

    if (['pledgeInvest', 'pledgeDonateSearch', 'pledgeBlessActivate', 'pledgeQuestOpen', 'pledgeQuestDonate'].includes(ev) && getJoinedBotPledgeId()) {
      setTimeout(() => {
        this.fire('toast', '十大血盟由模擬成員自動出資升級與開啟光環；若想自行管理可先退出後自創血盟');
      }, 20);
      return;
    }

    if (ev === 'buyMarket' && Number(args[0]) >= 1000000) {
      if (handleBuySimulatedMarket(this, args[0])) return;
    }

    if (ev === 'placeBid' && Number(args[0]) >= 1000000) {
      if (handleBidSimulatedMarket(this, args[0], args[1])) return;
    }

    if (ev === 'getLeaderboard' && simState.botsBrief.length) {
      const kind = args[0] || 'power';
      setTimeout(() => {
        emitSimulatedLeaderboard(this, kind);
        syncIfNewTick(10000);
      }, 20);
      return;
    }

    if (ev === 'viewPlayer' && args[0]) {
      const targetName = String(args[0]);
      const brief = simState.botsBrief.find(b => b.name === targetName || b.account === targetName);
      if (brief) {
        fetchSingleBot(brief.account).then(bot => {
          if (bot && typeof window.__mockProfileOf === 'function') {
            const prof = window.__mockProfileOf(JSON.parse(JSON.stringify(bot.char)));
            prof.online = true;
            prof.combat = bot.char.zone !== bot.char.home;
            const zName = simState.zoneNames[bot.char.zone] || bot.char.zone || '大陸荒野';
            const homeId = bot.char.home || getVillageForZone(bot.char.zone);
            const hName = simState.zoneNames[homeId] || homeId || '說話之島';
            prof.place = `${bot.char.zone === homeId ? '村莊：' : '地圖：'}${zName}（據點：${hName}）`;
            this.fire('playerProfile', prof);
          }
        }).catch(() => {});
        return;
      }
    }

    return origEmit.call(this, ev, ...args);
  };

  // Hook World Boss combat lifecycle for simulated raid assistance
  // Note: GolineSocket.prototype.emit dispatches action handlers inside setTimeout(..., 30),
  // so check boss combat state after the async handler runs (GS.prototype.fire('state') also syncs immediately).
  const afterEmit = GS.prototype.emit;
  GS.prototype.emit = function (ev, ...args) {
    const res = afterEmit.call(this, ev, ...args);
    if (ev === 'attack' || ev === 'stop' || ev === 'toLobby' || ev === 'setZone' || ev === 'joinBoss') {
      setTimeout(() => {
        const ctx = window.__wbSimBridge?.getBossContext?.();
        if (ctx && ctx.inCombat) {
          window.__wbSim?.onHumanAttack?.(ctx);
        } else if (ev === 'stop' && ctx && !ctx.inCombat) {
          window.__wbSim?.pauseRaid?.();
        } else if (!ctx || ev !== 'joinBoss' || ctx.id !== wbRaidState.raid?.bossId) {
          window.__wbSim?.stopRaid?.();
        }
      }, 60);
    }
    return res;
  };

  // Patch /api/mkt/history and /api/mktprices fetch for Exchange history & market prices
  const prevFetch = window.fetch;
  window.fetch = function (url, opts) {
    const u = String(url);
    if (/\/api\/econ/.test(u)) {
      const m = (typeof window !== 'undefined' && window.__simMultipliers) || simState.cfg?.multipliers;
      if (m) {
        return Promise.resolve(new Response(JSON.stringify({
          drop: m.drop_mul ?? 1,
          gold: m.gold_mul ?? 1,
          wb: m.wb_drop_mul ?? 1
        }), {
          headers: { 'Content-Type': 'application/json' }
        }));
      }
    }
    if (/\/api\/mkt\/history/.test(u) && simState.market?.log?.length) {
      const baseUpdatedMs = simState.updatedAt ? Date.parse(simState.updatedAt) : NaN;
      const tickMs = 3600000 / Math.max(1, simState.ticksPerHour || 1);
      const list = simState.market.log.map(entry => {
        let ts = Number(entry.ts);
        if (!Number.isFinite(ts) || ts <= 0) {
          if (Number.isFinite(baseUpdatedMs) && simState.latestTick > 0 && entry.tick != null) {
            ts = Math.round(baseUpdatedMs - Math.max(0, simState.latestTick - Number(entry.tick)) * tickMs);
          } else {
            ts = Number.isFinite(baseUpdatedMs) ? baseUpdatedMs : Date.now();
          }
        }
        return {
          k: 'sell',
          n: entry.n + (entry.en ? ` (+${entry.en})` : ''),
          c: entry.c || 1,
          p: entry.p || 0,
          net: entry.net || entry.p || 0,
          who: `${entry.seller} -> ${entry.buyer}`,
          note: `Tick ${entry.tick}`,
          ts,
          cur: 'gold'
        };
      });
      return Promise.resolve(new Response(JSON.stringify({ list }), {
        headers: { 'Content-Type': 'application/json' }
      }));
    }
    if (/\/api\/mktprices/.test(u) && (simState.market?.list?.length || simState.market?.log?.length)) {
      const agg = {};
      const pushPrice = (n, p) => {
        if (!n || !p) return;
        const clean = String(n).replace(/^★/, '');
        const a = (agg[clean] ||= { sum: 0, min: p, max: p, count: 0 });
        a.sum += p;
        if (p < a.min) a.min = p;
        if (p > a.max) a.max = p;
        a.count++;
      };
      for (const t of (simState.market.log || [])) pushPrice(t.n, +t.p);
      for (const l of (simState.market.list || [])) pushPrice(l.item?.n, +l.price);
      const items = {};
      for (const [k, v] of Object.entries(agg)) {
        items[k] = { avg: Math.round(v.sum / v.count), min: v.min, max: v.max, count: v.count };
      }
      return Promise.resolve(new Response(JSON.stringify({ items }), {
        headers: { 'Content-Type': 'application/json' }
      }));
    }
    return prevFetch.call(window, url, opts);
  };
}

function emitSimulatedLeaderboard(sock, kind) {
  const isClsFilter = ['knight', 'elf', 'mage', 'dark'].includes(kind);
  const key = (kind === 'level' || kind === 'gold' || kind === 'wealth' || kind === 'power')
    ? (kind === 'wealth' ? 'gold' : kind)
    : 'power';
  const rawList = (simState.leaderboard[key] || simState.leaderboard.power || []);
  const baseList = (isClsFilter ? rawList.filter(x => x.cls === kind) : rawList).slice();

  // Include active player cleanly (if human is playing, merge without polluting simulation)
  let selfName = '';
  let selfPower = 0;
  let selfEntry = null;
  try {
    const db = window.__mockDB?.get();
    const sel = window.__mockSel?.();
    const ch = db && sel >= 0 ? db.chars?.[sel] : null;
    if (ch && (!isClsFilter || ch.cls === kind)) {
      selfName = ch.name;
      selfPower = ch.power || calcPower(simState.gd || { equipMods: { at: {} } }, ch);
      if (!baseList.some(x => x.name === ch.name)) {
        selfEntry = {
          cls: ch.cls,
          name: ch.name,
          clsName: { knight: '騎士', elf: '妖精', mage: '法師', dark: '黑暗妖精' }[ch.cls] || ch.cls,
          level: ch.level || 1,
          gold: ch.gold || 0,
          power: selfPower,
          expPct: ch.expToNext ? +((ch.exp / ch.expToNext) * 100).toFixed(2) : 0
        };
      }
    }
  } catch {}

  const merged = selfEntry ? [...baseList, selfEntry] : baseList;
  merged.sort((a, b) => {
    if (key === 'level') return (b.level - a.level) || (b.expPct - a.expPct) || (b.power - a.power);
    if (key === 'gold') return (b.gold - a.gold) || (b.power - a.power);
    return (b.power - a.power) || (b.level - a.level);
  });

  const formatted = merged.map((item, idx) => ({
    rank: idx + 1,
    name: item.name,
    clsName: item.clsName,
    level: item.level,
    gold: item.gold,
    power: item.power,
    expPct: String(item.expPct)
  }));

  const selfIdx = selfName ? formatted.findIndex(x => x.name === selfName) : -1;
  const payload = {
    kind: kind || 'power',
    list: formatted
  };
  if (kind === 'power') {
    payload.selfRank = selfIdx >= 0 ? selfIdx + 1 : 0;
    payload.selfPower = selfPower;
    payload.total = formatted.length;
    payload.aheadPower = selfIdx > 0 ? formatted[selfIdx - 1].power : 0;
  }
  sock.fire('leaderboard', payload);
}

function refreshOpenGameViews() {
  if (!simState.activeSocket) return;
  pushWorldMeta(simState.activeSocket);
  simState.activeSocket.fire('market', buildSimulatedMarketRows());
  if (simState.inspectingBotAccount) {
    inspectBot(simState.inspectingBotAccount, true);
  }
}

async function inspectBot(account, keepBackup = false) {
  if (!account) return restoreHumanSave();
  const bot = await fetchSingleBot(account);
  if (!bot || !window.__setCbMirror) return;

  if (!simState.inspectingBotAccount && !keepBackup) {
    try {
      const curDb = window.__mockDB?.get();
      const curSel = window.__mockSel?.();
      simState.humanMirrorBackup = {
        db: curDb ? JSON.parse(JSON.stringify(curDb)) : { chars: [null, null, null] },
        slotIdx: curSel ?? -1
      };
    } catch {
      simState.humanMirrorBackup = null;
    }
  }

  simState.inspectingBotAccount = account;
  if (typeof window !== 'undefined') window.__simInspectingBot = true;

  // Clone char cleanly & strip afk so selecting doesn't double-simulate offline time
  const charClone = JSON.parse(JSON.stringify(bot.char));
  delete charClone.afk;

  const botDb = {
    chars: [charClone, null, null],
    serverLevel: 1,
    dropMul: 1,
    wbDrop: 1,
    goldMul: 1
  };

  window.__setCbMirror(botDb, -1);
  if (simState.activeSocket) {
    simState.activeSocket.fire('authOk', { username: bot.account });
    simState.activeSocket.fire('charList', {
      chars: [
        {
          name: charClone.name,
          clsName: { knight: '騎士', elf: '妖精', mage: '法師', dark: '黑暗妖精' }[charClone.cls] || charClone.cls,
          level: charClone.level,
          portrait: `assets/character/${{ m_knight: '男騎士.jpg', f_knight: '女騎士.jpg', m_elf: '男妖精.jpg', f_elf: '女妖精.jpg', m_mage: '男法師.jpg', f_mage: '女法師.jpg', m_dark: '男黑暗妖精.png', f_dark: '女黑暗妖精.png' }[charClone.raw] || '男騎士.jpg'}`
        },
        null,
        null
      ]
    });
    setTimeout(() => {
      simState.activeSocket?.emit('selectChar', 0);
    }, 50);
  }
  renderHud();
}

function restoreHumanSave() {
  if (!simState.inspectingBotAccount) return;
  const backup = simState.humanMirrorBackup;
  simState.inspectingBotAccount = null;
  simState.humanMirrorBackup = null;
  if (typeof window !== 'undefined') window.__simInspectingBot = false;

  if (backup && window.__setCbMirror) {
    window.__setCbMirror(backup.db, backup.slotIdx);
    if (simState.activeSocket) {
      const ch = backup.slotIdx >= 0 ? backup.db.chars?.[backup.slotIdx] : null;
      if (ch) {
        simState.activeSocket.emit('selectChar', backup.slotIdx);
      } else {
        simState.activeSocket.fire('charList', {
          chars: (backup.db.chars || [null, null, null]).map(c => c && {
            name: c.name,
            clsName: { knight: '騎士', elf: '妖精', mage: '法師', dark: '黑暗妖精' }[c.cls] || c.cls,
            level: c.level
          })
        });
      }
    }
  }
  renderHud();
}

// Floating World Timeline & Inspector HUD
let hudRoot = null;
let hudCollapsed = typeof window !== 'undefined' && window.innerWidth <= 640;
let detailOpen = false;
let cheatOpen = false;

function isAllowedHudAccount() {
  try {
    const cs = window.__qkCloud?.getState?.();
    if (cs?.user) {
      const cloudName = String(cs.cloudUsername || cs.user.email?.split('@')[0] || '').trim().toLowerCase();
      if (cloudName === '666') return true;
    }
    const localUser = String(window.__mockUser || localStorage.getItem('mockUser') || '').trim().toLowerCase();
    if (localUser === '666') return true;
  } catch {}
  return false;
}

function getActiveCharSnapshot() {
  try {
    const db = window.__mockDB?.get?.();
    const sel = window.__mockSel?.();
    return (db && sel >= 0 && db.chars) ? db.chars[sel] || null : null;
  } catch {
    return null;
  }
}

function buildHud() {
  if (hudRoot) return;
  const style = document.createElement('style');
  style.textContent = `
    #sim-hud { position:fixed; top:8px; right:8px; z-index:99999; font-family:system-ui,-apple-system,sans-serif; font-size:12px; color:#f3e6c8; background:rgba(20,14,9,0.94); border:1px solid #8a6d3b; border-radius:8px; box-shadow:0 4px 18px rgba(0,0,0,0.65); max-width:min(520px, calc(100vw - 16px)); }
    #sim-hud * { box-sizing:border-box; }
    #sim-hud-head { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:6px 10px; background:linear-gradient(90deg,#2c1e12,#1c130b); border-radius:8px 8px 0 0; cursor:pointer; user-select:none; }
    #sim-hud-head b { color:#f5c451; font-size:12px; }
    #sim-hud-body { padding:8px 10px; display:flex; flex-direction:column; gap:6px; }
    #sim-hud-body.hidden { display:none; }
    .sim-row { display:flex; flex-wrap:wrap; align-items:center; gap:5px; }
    .sim-badge { background:#2a2015; border:1px solid #594426; padding:2px 6px; border-radius:4px; font-size:11px; color:#e5d2ab; }
    .sim-btn { background:#3a2816; color:#f5c451; border:1px solid #7d5d2f; border-radius:4px; padding:3px 7px; font-size:11px; cursor:pointer; }
    .sim-btn:hover { background:#4e361e; }
    .sim-btn.active { background:#1e4d2b; border-color:#4ade80; color:#bbf7d0; }
    .sim-inp { width:64px; background:#120d08; color:#fff; border:1px solid #6b532c; border-radius:4px; padding:2px 5px; font-size:11px; }
    .sim-inp-wide { width:108px; }
    .sim-inp-sm { width:46px; }
    .sim-sel { flex:1; min-width:170px; background:#120d08; color:#f5e7c6; border:1px solid #6b532c; border-radius:4px; padding:3px 5px; font-size:11px; }
    #sim-detail, #sim-cheat { max-height:240px; overflow:auto; border-top:1px solid #44321c; padding-top:6px; margin-top:4px; font-size:11px; line-height:1.45; }
    #sim-detail.hidden, #sim-cheat.hidden { display:none; }
    .sim-sec-title { color:#f5c451; font-weight:600; margin:4px 0 2px; }
    .sim-stat-grid { display:grid; grid-template-columns:repeat(3, minmax(0, 1fr)); gap:4px; }
    .sim-stat-cell { display:flex; align-items:center; justify-content:space-between; gap:4px; background:#1a120b; border:1px solid #4a3721; border-radius:4px; padding:2px 5px; }
  `;
  document.head.appendChild(style);

  hudRoot = document.createElement('div');
  hudRoot.id = 'sim-hud';
  hudRoot.style.display = isAllowedHudAccount() ? '' : 'none';
  document.body.appendChild(hudRoot);
}

function renderHud() {
  if (!isAllowedHudAccount()) {
    if (simState.inspectingBotAccount) {
      restoreHumanSave();
      return;
    }
    if (hudRoot) {
      hudRoot.style.display = 'none';
      hudRoot.innerHTML = '';
    }
    return;
  }
  if (!hudRoot) buildHud();
  hudRoot.style.display = '';
  const s = simState.summary || { tick: 0, inGameDays: 0, avgLevel: 1, maxLevel: 1, totalTrades: 0, openListings: 0 };
  const modeLabel = simState.mode === 'server' ? '本機模擬' : '靜態快照';
  const inspectLabel = simState.inspectingBotAccount ? `觀察中: ${simState.inspectingBotAccount}` : '我的存檔(安全隔離)';

  const botOptions = [
    `<option value="">👤 我的帳號（不覆蓋原存檔）</option>`,
    ...simState.botsBrief.map(b => {
      const hName = b.homeName || simState.zoneNames[b.home] || b.home || '說話之島';
      const zName = b.zoneName || simState.zoneNames[b.zone] || b.zone || '';
      const locTag = b.inVillage ? `${hName}(村)` : `${hName}·${zName}`;
      const modeTag = b.huntMode === 'material' ? '⛏️' : b.huntMode === 'scroll' ? '📜' : '⚔️';
      return `<option value="${b.account}" ${simState.inspectingBotAccount === b.account ? 'selected' : ''}>${b.account} · ${b.name} (${b.clsName} Lv.${b.level} · ${modeTag}${locTag})</option>`;
    })
  ].join('');

  const tradesHtml = (s.recentTrades || []).slice(0, 8).map(t =>
    `<div>[T${t.tick}] <b>${t.seller}</b> → <b>${t.buyer}</b>：${t.n}${t.en ? ` +${t.en}` : ''}（${Number(t.p).toLocaleString()} 金幣）</div>`
  ).join('') || '<div style="color:#9a8868">尚無交易紀錄</div>';

  const eventsHtml = (s.recentEvents || []).slice(0, 8).map(e =>
    `<div>[T${e.tick}] ${e.text}</div>`
  ).join('') || '<div style="color:#9a8868">尚無重大事件</div>';

  const levelUpsHtml = (s.recentLevelUps || []).slice(0, 10).map(lu =>
    `<div>[T${lu.t}] <b>${lu.name}</b> Lv.${lu.from}→<b>${lu.to}</b> · ${lu.zn}（擊殺 ${lu.m}）</div>`
  ).join('') || '<div style="color:#9a8868">尚無升級紀錄</div>';

  const marketOpenHtml = (simState.market?.list || []).slice(0, 10).map(m =>
    `<div>#${m.id} ${m.sellerName} 賣 <b>${m.item.n}${m.item.en ? ` +${m.item.en}` : ''}</b> · ${Number(m.price).toLocaleString()}g ${m.auc ? '[競標]' : '[直購]'}</div>`
  ).join('') || '<div style="color:#9a8868">目前無掛單</div>';

  hudRoot.innerHTML = `
    <div id="sim-hud-head">
      <b>🌍 ${simState.botsBrief?.length || simState.summary?.botCount || 104}人世界時間軸 · Tick ${simState.viewingTick} (${(simState.viewingTick / 24).toFixed(2)}天)</b>
      <span class="sim-badge">${hudCollapsed ? '展開 ▼' : '收合 ▲'}</span>
    </div>
    <div id="sim-hud-body" class="${hudCollapsed ? 'hidden' : ''}">
      <div class="sim-row">
        <span class="sim-badge">${modeLabel}</span>
        <span class="sim-badge">1x 原版倍率</span>
        <span class="sim-badge">均等 Lv.${s.avgLevel} / 最高 Lv.${s.maxLevel}</span>
        <span class="sim-badge">交易 ${s.totalTrades} 筆 / 掛單 ${s.openListings}</span>
      </div>
      ${simState.mode === 'server' ? `
      <div class="sim-row">
        <span>看任意 Tick:</span>
        <button id="sim-prev1-btn" class="sim-btn">-1</button>
        <input id="sim-tick-inp" class="sim-inp" type="number" min="0" value="${simState.viewingTick}">
        <button id="sim-next1-btn" class="sim-btn">+1</button>
        <button id="sim-go-btn" class="sim-btn">前往</button>
        <button id="sim-t0-btn" class="sim-btn">T0</button>
        <button id="sim-t10-btn" class="sim-btn">T10</button>
        <button id="sim-t50-btn" class="sim-btn">T50</button>
        <button id="sim-t100-btn" class="sim-btn">T100</button>
        <button id="sim-t200-btn" class="sim-btn">T200</button>
        <button id="sim-t300-btn" class="sim-btn">T300</button>
        <button id="sim-t400-btn" class="sim-btn">T400</button>
        <button id="sim-t500-btn" class="sim-btn">T500</button>
        <button id="sim-step1-btn" class="sim-btn">+1T(1時)</button>
        <button id="sim-step24-btn" class="sim-btn">+24T(1天)</button>
        <button id="sim-auto-btn" class="sim-btn ${simState.autoEnabled ? 'active' : ''}">自動(${simState.ticksPerHour}T/時):${simState.autoEnabled ? '開' : '關'}</button>
      </div>
      ` : `
      <div class="sim-row">
        <span class="sim-badge">目前存檔 T${simState.latestTick}（僅參考 GitHub Actions 定時推送存檔）</span>
      </div>
      `}
      <div class="sim-row">
        <select id="sim-bot-sel" class="sim-sel">${botOptions}</select>
        ${simState.inspectingBotAccount
          ? `<button id="sim-back-human" class="sim-btn active">🔙 回我的帳號</button>`
          : `<span class="sim-badge">${inspectLabel}</span>`}
        <button id="sim-cheat-btn" class="sim-btn ${cheatOpen ? 'active' : ''}">🎭 調角色數值</button>
        <button id="sim-cloud-btn" class="sim-btn">${(() => {
          const cs = window.__qkCloud?.getState?.();
          if (!cs?.user) return '☁️ 雲端存檔';
          if (cs.syncStatus === 'syncing') return '☁️ 同步中…';
          if (cs.syncStatus === 'error') return '☁️ 同步失敗';
          return `☁️ ${cs.cloudUsername || cs.user.email.split('@')[0]}`;
        })()}</button>
        <button id="sim-detail-btn" class="sim-btn ${detailOpen ? 'active' : ''}">${detailOpen ? '隱藏世界動態' : '世界動態/交易所'}</button>
        <a href="./board.html" target="_blank" rel="noopener" class="sim-btn" style="text-decoration:none">📊 紀錄看板</a>
      </div>
      ${(() => {
        const ch = getActiveCharSnapshot();
        const attr = ch?.attr || {};
        if (!cheatOpen) return '<div id="sim-cheat" class="hidden"></div>';
        if (!ch) {
          return `<div id="sim-cheat"><div style="color:#d6b984">請先登入並進入角色，即可調整等級、金幣與六項基礎能力。</div></div>`;
        }
        return `
          <div id="sim-cheat">
            <div class="sim-sec-title">🎭 角色數值調整 · ${ch.name}${simState.inspectingBotAccount ? '（觀察預覽，不改原存檔）' : ''}</div>
            <div class="sim-row">
              <span>等級</span>
              <input id="sim-ch-lv" class="sim-inp sim-inp-sm" type="number" min="1" max="999" value="${ch.level || 1}">
              <button class="sim-btn sim-lv-preset" data-lv="50">50</button>
              <button class="sim-btn sim-lv-preset" data-lv="70">70</button>
              <button class="sim-btn sim-lv-preset" data-lv="99">99</button>
              <span>餘點</span>
              <input id="sim-ch-bonus" class="sim-inp sim-inp-sm" type="number" min="0" max="999" value="${ch.bonus || 0}">
            </div>
            <div class="sim-row" style="margin-top:4px">
              <span>金幣</span>
              <input id="sim-ch-gold" class="sim-inp sim-inp-wide" type="number" min="0" value="${Math.floor(ch.gold || 0)}">
              <button class="sim-btn sim-gold-add" data-add="1000000">+100萬</button>
              <button class="sim-btn sim-gold-add" data-add="10000000">+1000萬</button>
              <button class="sim-btn sim-gold-add" data-add="100000000">+1億</button>
            </div>
            <div class="sim-stat-grid" style="margin-top:5px">
              <label class="sim-stat-cell"><span>力量</span><input id="sim-st-str" class="sim-inp sim-inp-sm" type="number" min="1" max="999" value="${attr.str ?? 10}"></label>
              <label class="sim-stat-cell"><span>敏捷</span><input id="sim-st-dex" class="sim-inp sim-inp-sm" type="number" min="1" max="999" value="${attr.dex ?? 10}"></label>
              <label class="sim-stat-cell"><span>體質</span><input id="sim-st-con" class="sim-inp sim-inp-sm" type="number" min="1" max="999" value="${attr.con ?? 10}"></label>
              <label class="sim-stat-cell"><span>智力</span><input id="sim-st-int" class="sim-inp sim-inp-sm" type="number" min="1" max="999" value="${attr.int ?? 10}"></label>
              <label class="sim-stat-cell"><span>精神</span><input id="sim-st-wis" class="sim-inp sim-inp-sm" type="number" min="1" max="999" value="${attr.wis ?? 10}"></label>
              <label class="sim-stat-cell"><span>魅力</span><input id="sim-st-cha" class="sim-inp sim-inp-sm" type="number" min="1" max="999" value="${attr.cha ?? 10}"></label>
            </div>
            <div class="sim-row" style="margin-top:6px">
              <button id="sim-ch-apply" class="sim-btn active">✅ 套用到角色</button>
              <button id="sim-ch-all-plus" class="sim-btn">六圍 +5</button>
              <button id="sim-ch-reload" class="sim-btn">↻ 讀取目前</button>
            </div>
          </div>
        `;
      })()}
      <div id="sim-detail" class="${detailOpen ? '' : 'hidden'}">
        <div class="sim-sec-title">⬆️ 最近升級打怪紀錄（地圖 / 怪物）</div>
        ${levelUpsHtml}
        <div class="sim-sec-title">⚖️ 最近玩家間交易（世界共有拍賣場）</div>
        ${tradesHtml}
        <div class="sim-sec-title">📢 世界事件（升級 / 衝裝 / 娃娃）</div>
        ${eventsHtml}
        <div class="sim-sec-title">🛒 目前公開掛單前10筆</div>
        ${marketOpenHtml}
      </div>
    </div>
  `;

  hudRoot.querySelector('#sim-hud-head').onclick = () => {
    hudCollapsed = !hudCollapsed;
    renderHud();
  };
  const prevBtn = hudRoot.querySelector('#sim-prev1-btn');
  if (prevBtn) prevBtn.onclick = () => loadWorldState(Math.max(0, simState.viewingTick - 1));
  const nextBtn = hudRoot.querySelector('#sim-next1-btn');
  if (nextBtn) nextBtn.onclick = () => loadWorldState(simState.viewingTick + 1);
  const goBtn = hudRoot.querySelector('#sim-go-btn');
  if (goBtn) goBtn.onclick = () => {
    const val = Number(hudRoot.querySelector('#sim-tick-inp')?.value || 0);
    loadWorldState(val);
  };
  for (const t of [0, 10, 50, 100, 200, 300, 400, 500]) {
    const b = hudRoot.querySelector(`#sim-t${t}-btn`);
    if (b) b.onclick = () => loadWorldState(t);
  }
  const s1 = hudRoot.querySelector('#sim-step1-btn');
  if (s1) s1.onclick = async () => {
    await apiJson('/sim-api/step?ticks=1', { method: 'POST', body: '{}' });
    await loadWorldState(null);
  };
  const s24 = hudRoot.querySelector('#sim-step24-btn');
  if (s24) s24.onclick = async () => {
    await apiJson('/sim-api/step?ticks=24', { method: 'POST', body: '{}' });
    await loadWorldState(null);
  };
  const ab = hudRoot.querySelector('#sim-auto-btn');
  if (ab) ab.onclick = async () => {
    const res = await apiJson('/sim-api/auto', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: !simState.autoEnabled })
    });
    simState.autoEnabled = !!res.autoEnabled;
    renderHud();
  };
  hudRoot.querySelector('#sim-bot-sel').onchange = (e) => {
    const acc = e.target.value;
    if (!acc) restoreHumanSave();
    else inspectBot(acc);
  };
  const bh = hudRoot.querySelector('#sim-back-human');
  if (bh) bh.onclick = () => restoreHumanSave();
  const cheatBtn = hudRoot.querySelector('#sim-cheat-btn');
  if (cheatBtn) {
    cheatBtn.onclick = () => {
      cheatOpen = !cheatOpen;
      renderHud();
    };
  }
  const cloudBtn = hudRoot.querySelector('#sim-cloud-btn');
  if (cloudBtn) {
    cloudBtn.onclick = () => window.__qkCloud?.openModal?.();
  }
  hudRoot.querySelectorAll('.sim-lv-preset').forEach(btn => {
    btn.onclick = () => {
      const inp = hudRoot.querySelector('#sim-ch-lv');
      if (inp) inp.value = btn.dataset.lv;
    };
  });
  hudRoot.querySelectorAll('.sim-gold-add').forEach(btn => {
    btn.onclick = () => {
      const inp = hudRoot.querySelector('#sim-ch-gold');
      if (inp) inp.value = Math.max(0, Math.floor(Number(inp.value || 0)) + Number(btn.dataset.add || 0));
    };
  });
  const allPlusBtn = hudRoot.querySelector('#sim-ch-all-plus');
  if (allPlusBtn) allPlusBtn.onclick = () => {
    for (const k of ['str', 'dex', 'con', 'int', 'wis', 'cha']) {
      const inp = hudRoot.querySelector('#sim-st-' + k);
      if (inp) inp.value = Math.min(999, Math.max(1, Math.floor(Number(inp.value || 10)) + 5));
    }
  };
  const chReloadBtn = hudRoot.querySelector('#sim-ch-reload');
  if (chReloadBtn) chReloadBtn.onclick = () => renderHud();
  const chApplyBtn = hudRoot.querySelector('#sim-ch-apply');
  if (chApplyBtn) chApplyBtn.onclick = () => {
    if (typeof window.__mockEditChar !== 'function') return;
    const res = window.__mockEditChar({
      level: Number(hudRoot.querySelector('#sim-ch-lv')?.value),
      bonus: Number(hudRoot.querySelector('#sim-ch-bonus')?.value),
      gold: Number(hudRoot.querySelector('#sim-ch-gold')?.value),
      attr: {
        str: Number(hudRoot.querySelector('#sim-st-str')?.value),
        dex: Number(hudRoot.querySelector('#sim-st-dex')?.value),
        con: Number(hudRoot.querySelector('#sim-st-con')?.value),
        int: Number(hudRoot.querySelector('#sim-st-int')?.value),
        wis: Number(hudRoot.querySelector('#sim-st-wis')?.value),
        cha: Number(hudRoot.querySelector('#sim-st-cha')?.value)
      }
    });
    if (res) {
      simState.activeSocket?.fire('toast', `已調整 ${res.name}：Lv.${res.level}、金幣 ${res.gold.toLocaleString()}`);
      renderHud();
    }
  };
  hudRoot.querySelector('#sim-detail-btn').onclick = () => {
    detailOpen = !detailOpen;
    renderHud();
  };
}

// Initialize once DOM & game-debug2.js are ready
function boot() {
  installSocketHooks();
  buildHud();
  loadWorldState(null);
  const initBossCtx = window.__wbSimBridge?.getBossContext?.();
  if (initBossCtx && initBossCtx.inCombat) {
    window.__wbSim?.onHumanAttack?.(initBossCtx);
  }
  setInterval(() => {
    if (!document.hidden) syncIfNewTick(0);
    if (isGlobalChatVisible()) window.__qkCloud?.syncGlobalChat?.();
  }, 30000);
  document.addEventListener('click', (ev) => {
    const target = ev.target?.closest?.('#tabbar .tab[data-tab="chat"], #panel .subtab[data-cchan="all"], #wide-chat .wc-tab[data-chan="all"]');
    if (target) {
      setTimeout(() => window.__qkCloud?.syncGlobalChat?.(), 60);
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      syncIfNewTick(10000);
      if (isGlobalChatVisible()) window.__qkCloud?.syncGlobalChat?.();
    }
  });
  window.addEventListener('qk-cloud-updated', () => {
    if (hudRoot) renderHud();
  });
  window.addEventListener('qk-chat-updated', () => {
    rebuildAndFireChatHistory();
  });
  window.addEventListener('qk-market-mail-updated', (e) => {
    const cnt = e?.detail?.delivered || 0;
    if (cnt > 0 && simState.activeSocket) {
      simState.activeSocket.emit('mailList');
      simState.activeSocket.fire('toast', `📬 交易所共有 ${cnt} 筆結算／退回通知，請到「領取」頁收下`);
    }
  });
}

async function handleBuyCloudOrder(sock, orderId) {
  const db = window.__mockDB?.get?.();
  const sel = window.__mockSel?.();
  const ch = db && sel >= 0 ? db.chars?.[sel] : null;
  if (!ch) return;
  if ((ch.level || 1) < 45) { sock.fire('toast', '交易所買賣需達 45 級'); return; }
  const openOrders = window.__qkCloud?.getOpenOrders?.() || [];
  const order = openOrders.find(o => Number(o.id) === Number(orderId));
  if (!order) { sock.fire('toast', '這件商品已經賣出或下架了'); return; }
  if (order.seller_name === ch.name) { sock.fire('toast', '不能購買自己上架的商品'); return; }
  if (order.target_name && order.target_name !== ch.name) { sock.fire('toast', `這是指定給「${order.target_name}」的商品`); return; }
  const price = order.auc ? (+order.buyout || +order.price) : +order.price;
  if ((ch.gold || 0) < price) { sock.fire('toast', '金幣不足'); return; }

  const res = await window.__qkCloud?.buyCloudOrder?.(orderId, ch.name);
  if (!res || res.error) {
    sock.fire('toast', res?.error || '購買失敗，請再試一次');
    sock.fire('market', buildSimulatedMarketRows());
    return;
  }

  ch.gold -= price;
  if (!simState.inspectingBotAccount) {
    try {
      const mm = JSON.parse(localStorage.getItem('mockMarket') || 'null') || { seq: 100, list: [], mail: [], log: [] };
      const itemObj = Object.assign({ n: order.item?.n, cnt: order.item?.cnt || 1 }, order.item || {});
      mm.mail.push({
        id: ++mm.seq,
        kind: 'item',
        item: itemObj,
        view: order.view || { id: itemObj.n, n: itemObj.n, cnt: itemObj.cnt, en: itemObj.en || 0 },
        note: `向玩家 ${order.seller_name} 購買`,
        char_name: ch.name
      });
      localStorage.setItem('mockMarket', JSON.stringify(mm));
      const accKey = window.__mockUser ? ('mockSave_v4_' + String(window.__mockUser).toLowerCase()) : 'mockSave_v4';
      localStorage.setItem(accKey, JSON.stringify(db));
    } catch {}
  }
  sock.fire('toast', `購買「${order.item?.n || ''}」成功！請到「領取」頁收下`);
  sock.fire('market', buildSimulatedMarketRows());
  sock.emit('mailList');
}

async function handleBidCloudOrder(sock, orderId, amount) {
  const db = window.__mockDB?.get?.();
  const sel = window.__mockSel?.();
  const ch = db && sel >= 0 ? db.chars?.[sel] : null;
  if (!ch) return;
  if ((ch.level || 1) < 45) { sock.fire('toast', '交易所買賣需達 45 級'); return; }
  const openOrders = window.__qkCloud?.getOpenOrders?.() || [];
  const order = openOrders.find(o => Number(o.id) === Number(orderId));
  if (!order || !order.auc) { sock.fire('toast', '這件拍賣品已結束或不存在'); return; }
  if (order.seller_name === ch.name) { sock.fire('toast', '不能對自己上架的商品出價'); return; }
  const bidAmt = Math.floor(Number(amount) || 0);
  const curBid = +order.bid || 0;
  const minBid = curBid > 0 ? curBid + Math.min(Math.max(1, Math.floor(curBid * 0.05)), 500000) : +order.price;
  if (bidAmt < minBid) { sock.fire('toast', `出價太低，最少需要 ${minBid.toLocaleString()} 金幣`); return; }
  if (+order.buyout > 0 && bidAmt >= +order.buyout) { return handleBuyCloudOrder(sock, orderId); }
  if ((ch.gold || 0) < bidAmt) { sock.fire('toast', '金幣不足'); return; }

  const res = await window.__qkCloud?.bidCloudOrder?.(orderId, bidAmt, ch.name);
  if (!res || res.error) { sock.fire('toast', res?.error || '出價失敗'); return; }
  ch.gold -= bidAmt;
  if (!simState.inspectingBotAccount) {
    try {
      const accKey = window.__mockUser ? ('mockSave_v4_' + String(window.__mockUser).toLowerCase()) : 'mockSave_v4';
      localStorage.setItem(accKey, JSON.stringify(db));
    } catch {}
  }
  sock.fire('toast', `已對「${order.item?.n || ''}」出價 ${bidAmt.toLocaleString()} 金幣`);
  sock.fire('market', buildSimulatedMarketRows());
}

async function handleCancelCloudOrder(sock, orderId) {
  const db = window.__mockDB?.get?.();
  const sel = window.__mockSel?.();
  const ch = db && sel >= 0 ? db.chars?.[sel] : null;
  if (!ch) return;
  const openOrders = window.__qkCloud?.getOpenOrders?.() || [];
  const order = openOrders.find(o => Number(o.id) === Number(orderId));
  const res = await window.__qkCloud?.cancelCloudOrder?.(orderId);
  if (!res || res.error) {
    sock.fire('toast', res?.error || '下架失敗，請再試一次');
    sock.fire('market', buildSimulatedMarketRows());
    return;
  }

  const cancelledRow = res.row || order;
  const orderMk = cancelledRow?.item?.mk ? String(cancelledRow.item.mk) : '';
  if (!simState.inspectingBotAccount) {
    try {
      const mm = JSON.parse(localStorage.getItem('mockMarket') || 'null') || { seq: 100, list: [], mail: [], log: [] };
      const localMatch = (mm.list || []).find(x =>
        x && x.status === 'open' && (Number(x._cloudId) === Number(orderId) || (orderMk && x.item?.mk === orderMk))
      );
      const alreadyHandledSameMk = orderMk && (mm.list || []).some(x => x && x.status !== 'open' && x.item?.mk === orderMk);
      if (localMatch) {
        localMatch.status = 'cancelled';
        localMatch._cloudCancelSent = true;
        mm.mail.push({
          id: ++mm.seq,
          kind: 'item',
          item: localMatch.item,
          view: localMatch.view,
          note: '下架退回',
          char_name: localMatch.seller_name || ch.name
        });
      } else if (!alreadyHandledSameMk && cancelledRow?.item) {
        mm.mail.push({
          id: ++mm.seq,
          kind: 'item',
          item: cancelledRow.item,
          view: cancelledRow.view || { id: cancelledRow.item.n, n: cancelledRow.item.n, cnt: cancelledRow.item.cnt || 1, en: cancelledRow.item.en || 0 },
          note: '下架退回',
          char_name: cancelledRow.seller_name || ch.name
        });
      }
      localStorage.setItem('mockMarket', JSON.stringify(mm));
    } catch {}
  }
  sock.fire('toast', '已下架，物品放到「領取」頁');
  sock.fire('market', buildSimulatedMarketRows());
  sock.emit('mailList');
}

const WB_CLS_NAMES = { knight: '騎士', elf: '妖精', mage: '法師', dark: '黑妖' };
const wbRaidState = {
  seq: 0,
  raid: null,
  pendingBossId: null,
  tickTimer: null
};

function shuffleInPlace(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function calcBossHelperCount(ctx) {
  const isStrong = ctx.lv >= 56 || (ctx.membersCount || 1) >= 3 || (ctx.baseHp || 0) >= 1000000;
  if (isStrong) return 40 + Math.floor(Math.random() * 11); // 40~50
  const isMid = ctx.lv >= 48 || (ctx.membersCount || 1) >= 2 || (ctx.baseHp || 0) >= 500000;
  if (isMid) return 34 + Math.floor(Math.random() * 12); // 34~45
  return 30 + Math.floor(Math.random() * 11); // 30~40
}

async function ensureRaidBotsPool() {
  if (!simState.gd) await ensureStaticAssets();
  if (Array.isArray(simState.botsFull) && simState.botsFull.length) return simState.botsFull;

  if (simState.mode === 'server') {
    try {
      const q = simState.viewingTick > 0 ? `?tick=${simState.viewingTick}` : '';
      const data = await apiJson(`/sim-api/bots${q}`);
      if (Array.isArray(data?.bots) && data.bots.length) {
        simState.botsFull = data.bots;
        return simState.botsFull;
      }
    } catch {}
  }

  try {
    const snap = await apiJson('./world/latest.json');
    if (Array.isArray(snap?.bots) && snap.bots.length) {
      simState.botsFull = snap.bots;
      return simState.botsFull;
    }
  } catch {}

  if (simState.mode === 'static' || !simState.botsBrief.length) {
    await loadStaticTick(simState.viewingTick > 0 ? simState.viewingTick : null);
    if (Array.isArray(simState.botsFull) && simState.botsFull.length) return simState.botsFull;
  }

  if (simState.botsBrief.length) {
    const picks = shuffleInPlace(simState.botsBrief.slice()).slice(0, 50);
    const loaded = await Promise.all(picks.map(b => fetchSingleBot(b.account).catch(() => null)));
    return loaded.filter(Boolean);
  }
  return [];
}

function selectRaidBots(pool, ctx, count) {
  const seenNames = new Set([ctx.humanName].filter(Boolean));
  const cleanPool = [];
  for (const b of (pool || [])) {
    if (!b?.char?.name || seenNames.has(b.char.name)) continue;
    seenNames.add(b.char.name);
    cleanPool.push(b);
  }
  const reqLv = ctx.req || 1;
  const fightersReq = shuffleInPlace(cleanPool.filter(b => b.char.personality !== 'merchant' && (b.char.level || 1) >= reqLv));
  const fightersOther = shuffleInPlace(cleanPool.filter(b => b.char.personality !== 'merchant' && (b.char.level || 1) < reqLv));
  const merchants = shuffleInPlace(cleanPool.filter(b => b.char.personality === 'merchant'));
  const ordered = [...fightersReq, ...fightersOther, ...merchants];
  const targetN = Math.min(ordered.length, Math.max(30, Math.min(50, count)));
  const picked = ordered.slice(0, targetN);
  const rest = ordered.slice(targetN);

  const hasSkill = (b, sk) => {
    const s = new Set([...(b.char.skills || []), ...(b.char.spells || [])]);
    return s.has(sk);
  };
  for (const supportSk of ['sk_聖結界', 'sk_生命的祝福']) {
    if (!picked.some(b => hasSkill(b, supportSk))) {
      const candidate = rest.find(b => hasSkill(b, supportSk));
      if (candidate) {
        const swapIdx = picked.findLastIndex(b => !hasSkill(b, 'sk_聖結界') && !hasSkill(b, 'sk_生命的祝福'));
        if (swapIdx >= 0) picked[swapIdx] = candidate;
      }
    }
  }
  return picked;
}

function buildRaidParticipant(bot, ctx, idx, total) {
  const ch = JSON.parse(JSON.stringify(bot.char));
  recalcCharStats(simState.gd, ch);
  const skSet = new Set([...(ch.skills || []), ...(ch.spells || [])]);
  const hasHoly = skSet.has('sk_聖結界');
  const hasBless = skSet.has('sk_生命的祝福');
  const healTier = skSet.has('sk_全部治癒術') ? 260
    : skSet.has('sk_高級治癒術') ? 200
    : skSet.has('sk_中級治癒術') ? 130
    : skSet.has('sk_初級治癒術') ? 70
    : 0;
  const mstKey = ch.cls === 'knight' ? 'm_mine' : (ch.cls === 'dark' ? 'm_darkpot' : null);
  const mstSt = mstKey && ch.mastery ? ch.mastery[mstKey] : null;
  const potMastery = (mstSt && mstSt.on && mstSt.lv > 0) ? ([5, 10, 15, 20, 40][Math.min(4, mstSt.lv - 1)] || 0) : 0;
  const potBoost = Math.max(0, Number(ch.potBoost) || 0, potMastery);
  const delayMs = Math.max(1000, Math.min(10000, Math.round(1000 + ((idx + 0.1 + Math.random() * 0.8) / Math.max(1, total)) * 9000)));
  const maxHp = Math.max(150, Math.round(ch.maxHp || 800));
  return {
    account: bot.account || ch.name,
    name: ch.name,
    cls: ch.cls,
    clsName: WB_CLS_NAMES[ch.cls] || ch.cls || '',
    level: ch.level || 50,
    char: ch,
    maxHp,
    hp: maxHp,
    ac: ch.ac ?? -40,
    mr: ch.mr ?? 30,
    er: ch.er ?? 5,
    dr: ch.dr ?? 0,
    pveDr: ch.pveDr ?? 0,
    sp: ch.sp ?? 1,
    potBoost,
    dpsCache: {},
    hasHoly,
    hasBless,
    healTier,
    potsLeft: 200,
    nextPotAt: 0,
    nextSelfHealAt: 0,
    holyUntil: 0,
    blUntil: 0,
    dmg: 0,
    healScore: 0,
    arrived: false,
    dead: false,
    respawnAt: 0,
    respawnRemainingMs: 0,
    delayMs,
    remainingMs: delayMs,
    scheduledAt: 0,
    timerId: null,
    targetBias: idx
  };
}

function getParticipantDps(p, slot) {
  if (!simState.gd) return 40;
  const key = `${slot.n}|${slot.lv}|${slot.ac}|${slot.mr}`;
  if (p.dpsCache[key] == null) {
    const mon = { name: slot.n, n: slot.n, lv: slot.lv, ac: slot.ac, mr: slot.mr, hp: slot.maxHp, maxHp: slot.maxHp };
    const dps = expectedMonsterDPS(simState.gd, p.char, mon);
    p.dpsCache[key] = Math.max(5, Number.isFinite(dps) ? dps : 35);
  }
  return p.dpsCache[key];
}

function scheduleBotArrival(raid, p) {
  if (p.arrived || p.timerId || raid.paused) return;
  const delay = Math.max(50, Math.round(p.remainingMs));
  p.scheduledAt = Date.now() + delay;
  p.timerId = setTimeout(() => {
    p.timerId = null;
    if (wbRaidState.raid !== raid || !raid.active || raid.paused) return;
    const ctx = window.__wbSimBridge?.getBossContext?.();
    if (!ctx || !ctx.inCombat || ctx.id !== raid.bossId || !ctx.aliveSlots.length) {
      stopWbSimRaid();
      return;
    }
    const isFirstArrival = !raid.loggedFirstArrived;
    p.arrived = true;
    p.remainingMs = 0;
    if (!document.hidden) {
      window.__wbSimBridge?.feed?.(`${p.name}（Lv.${p.level} ${p.clsName}）加入討伐！`, '#f5c451', false);
    }
    if (isFirstArrival) {
      raid.loggedFirstArrived = true;
      if (!document.hidden) window.__wbSimBridge?.pushState?.();
    }
    if (!raid.loggedAllArrived && raid.bots.every(x => x.arrived)) {
      raid.loggedAllArrived = true;
      const aliveNow = 1 + raid.bots.filter(x => x.arrived && !x.dead).length;
      window.__wbSimBridge?.log?.(`👥 共 ${raid.bots.length} 名模擬玩家已陸續趕到支援討伐 ${raid.bossName}（目前在場 ${aliveNow} 人）`);
      if (!document.hidden) window.__wbSimBridge?.pushState?.();
    }
  }, delay);
}

function stepWbSimRaid() {
  const raid = wbRaidState.raid;
  if (!raid || !raid.active || raid.paused) return;
  const ctx = window.__wbSimBridge?.getBossContext?.();
  if (!ctx || ctx.id !== raid.bossId || !ctx.aliveSlots.length) {
    stopWbSimRaid();
    return;
  }
  if (!ctx.inCombat) {
    pauseWbSimRaid();
    return;
  }

  const now = Date.now();
  const speedMul = Math.max(1, Math.min(5, Number(window.__wbSpeedMultiplier) || 1));
  const dtSec = 1.0 * speedMul;

  for (const b of raid.bots) {
    if (b.arrived && b.dead && b.respawnAt > 0 && now >= b.respawnAt) {
      b.dead = false;
      b.hp = b.maxHp;
      b.potsLeft = 200;
      b.nextPotAt = 0;
      b.nextSelfHealAt = 0;
      b.holyUntil = 0;
      b.blUntil = 0;
      b.respawnAt = 0;
      b.respawnRemainingMs = 0;
      if (!document.hidden) {
        window.__wbSimBridge?.feed?.(`${b.name} 滿血重返討伐！`, '#86efac', false);
      }
    }
  }

  const aliveBots = raid.bots.filter(b => b.arrived && !b.dead && b.hp > 0);
  if (!aliveBots.length) return;

  // Periodic Mage 聖結界 & Elf 生命的祝福
  if (now >= raid.nextHolyReadyAt) {
    const caster = aliveBots.find(b => b.hasHoly);
    if (caster && typeof window.__mockRaid === 'function') {
      for (const b of aliveBots) b.holyUntil = Math.max(b.holyUntil, now + 32000);
      window.__mockRaid({ k: 'holy', b: raid.bossId, e: 'sim', from: caster.name });
      caster.healScore += 300;
      raid.nextHolyReadyAt = now + Math.max(12000, Math.round(28000 / speedMul));
    }
  }
  if (now >= raid.nextBlessReadyAt) {
    const healer = aliveBots.find(b => b.hasBless);
    const someoneHurt = ctx.humanHp < ctx.humanMaxHp * 0.88 || aliveBots.some(b => b.hp < b.maxHp * 0.8);
    if (healer && someoneHurt && typeof window.__mockRaid === 'function') {
      const amt = Math.round(140 + (healer.sp || 1) * 8);
      for (const b of aliveBots) {
        b.hp = Math.min(b.maxHp, b.hp + amt);
        b.blUntil = now + 8000;
      }
      window.__mockRaid({ k: 'heal', b: raid.bossId, e: 'sim', from: healer.name, v: amt });
      healer.healScore += amt;
      raid.nextBlessReadyAt = now + Math.max(4000, Math.round(9000 / speedMul));
    }
  }

  let aliveSlots = ctx.aliveSlots;
  const slotHits = new Map();
  for (const b of aliveBots) {
    // Bot self-sustain (natural regen + high-heal White Potions + self-heal)
    if (b.hp < b.maxHp) {
      b.hp = Math.min(b.maxHp, b.hp + 3 * dtSec);
    }
    if (b.hp < b.maxHp * 0.90 && b.potsLeft > 0 && now >= b.nextPotAt) {
      let drank = 0;
      const maxDrinks = Math.min(b.potsLeft, Math.max(1, Math.round(dtSec)));
      const boostMul = 1 + (b.potBoost || 0) / 100;
      while (drank < maxDrinks && b.hp < b.maxHp * 0.90) {
        const potAmt = Math.round((95 + Math.random() * 30) * boostMul);
        b.hp = Math.min(b.maxHp, b.hp + potAmt);
        drank++;
      }
      if (drank > 0) {
        b.potsLeft -= drank;
        b.nextPotAt = now + 900;
      }
    }
    if (b.healTier > 0 && b.hp < b.maxHp * 0.72 && now >= b.nextSelfHealAt) {
      const selfAmt = Math.round(b.healTier + (b.sp || 1) * 4);
      b.hp = Math.min(b.maxHp, b.hp + selfAmt);
      b.nextSelfHealAt = now + Math.max(600, Math.round(2000 / speedMul));
    }

    const slot = aliveSlots[b.targetBias % aliveSlots.length];
    const baseDps = getParticipantDps(b, slot);
    const dmg = Math.max(1, Math.round(baseDps * dtSec * (0.85 + Math.random() * 0.30)));
    let entry = slotHits.get(slot.slot);
    if (!entry) {
      entry = { totalDmg: 0, contributors: [] };
      slotHits.set(slot.slot, entry);
    }
    entry.totalDmg += dmg;
    entry.contributors.push({ bot: b, dmg });
  }

  for (const [slotIdx, entry] of slotHits) {
    if (!aliveSlots.some(s => s.slot === slotIdx)) continue;
    const hitRes = window.__wbSimBridge?.applyBotDamage?.(raid.bossId, slotIdx, entry.totalDmg);
    if (hitRes?.dealt > 0) {
      const ratio = entry.totalDmg > 0 ? Math.min(1, hitRes.dealt / entry.totalDmg) : 0;
      for (const c of entry.contributors) {
        c.bot.dmg += Math.round(c.dmg * ratio);
      }
    }
    if (hitRes?.killed) {
      const fresh = window.__wbSimBridge?.getBossContext?.();
      if (!fresh || !fresh.inCombat || !fresh.aliveSlots.length) {
        stopWbSimRaid();
        return;
      }
      aliveSlots = fresh.aliveSlots;
    }
  }

  if (!document.hidden) {
    window.__wbSimBridge?.pushState?.();
  }
}

function pauseWbSimRaid() {
  const raid = wbRaidState.raid;
  if (!raid || raid.paused) return;
  raid.paused = true;
  const now = Date.now();
  for (const p of raid.bots) {
    if (p.timerId) {
      clearTimeout(p.timerId);
      p.timerId = null;
      p.remainingMs = Math.max(50, p.scheduledAt - now);
    }
    if (p.dead && p.respawnAt > 0) {
      p.respawnRemainingMs = Math.max(200, p.respawnAt - now);
    }
  }
  if (wbRaidState.tickTimer) {
    clearInterval(wbRaidState.tickTimer);
    wbRaidState.tickTimer = null;
  }
}

function resumeWbSimRaid() {
  const raid = wbRaidState.raid;
  if (!raid || !raid.active) return;
  raid.paused = false;
  const now = Date.now();
  for (const p of raid.bots) {
    if (!p.arrived) scheduleBotArrival(raid, p);
    if (p.dead && p.respawnRemainingMs > 0) {
      p.respawnAt = now + p.respawnRemainingMs;
    }
  }
  if (!wbRaidState.tickTimer) {
    wbRaidState.tickTimer = setInterval(stepWbSimRaid, 1000);
  }
}

function stopWbSimRaid() {
  wbRaidState.seq++;
  wbRaidState.pendingBossId = null;
  const raid = wbRaidState.raid;
  wbRaidState.raid = null;
  if (wbRaidState.tickTimer) {
    clearInterval(wbRaidState.tickTimer);
    wbRaidState.tickTimer = null;
  }
  if (raid) {
    raid.active = false;
    for (const p of raid.bots) {
      if (p.timerId) {
        clearTimeout(p.timerId);
        p.timerId = null;
      }
    }
  }
}

async function onHumanWorldBossAttack(ctx) {
  if (!ctx || !ctx.id || !ctx.inCombat) return;
  const existing = wbRaidState.raid;
  if (existing && existing.active && existing.bossId === ctx.id) {
    if (existing.paused) resumeWbSimRaid();
    return;
  }
  if (wbRaidState.pendingBossId === ctx.id) return;

  stopWbSimRaid();
  wbRaidState.pendingBossId = ctx.id;
  const seq = wbRaidState.seq;
  try {
    const pool = await ensureRaidBotsPool();
    if (seq !== wbRaidState.seq || !pool.length) return;
    const freshCtx = window.__wbSimBridge?.getBossContext?.();
    if (!freshCtx || !freshCtx.inCombat || freshCtx.id !== ctx.id || !freshCtx.aliveSlots.length) return;

    const targetCount = calcBossHelperCount(freshCtx);
    const picked = selectRaidBots(pool, freshCtx, targetCount);
    if (!picked.length) return;

    const participants = picked.map((b, i) => buildRaidParticipant(b, freshCtx, i, picked.length));
    const raid = {
      bossId: freshCtx.id,
      bossName: freshCtx.name,
      active: true,
      paused: false,
      loggedFirstArrived: false,
      loggedAllArrived: false,
      startedAt: Date.now(),
      nextHolyReadyAt: Date.now() + 2500,
      nextBlessReadyAt: Date.now() + 3500,
      bots: participants
    };
    wbRaidState.raid = raid;
    window.__wbSimBridge?.log?.(`📣 正在號召模擬玩家趕來支援討伐 ${freshCtx.name}（預計 1~10 秒內陸續到場 ${participants.length} 人）`);
    for (const p of participants) scheduleBotArrival(raid, p);
    wbRaidState.tickTimer = setInterval(stepWbSimRaid, 1000);
  } finally {
    if (seq === wbRaidState.seq) {
      wbRaidState.pendingBossId = null;
    }
  }
}

const WB_CLS_HURT_MUL = { knight: 0.7, elf: 1.2, dark: 1.2, mage: 1.5 };

function routeBossAttackToRaid(atk) {
  const raid = wbRaidState.raid;
  if (!raid || !raid.active || raid.paused || !atk || atk.bossId !== raid.bossId) return false;

  const now = Date.now();
  const baseLv = atk.lv * 1.2 + atk.lv * atk.lv / 40;
  const hitOffset = (atk.wbHit || 85) / 100 - (atk.sick ? 0.1 : 0);
  const physBase = baseLv * (atk.mobAtkMul || 1) * (atk.wbAtk || 3) * (atk.bossAtkMul || 1);
  const magBase = baseLv * (atk.magMul || 1);

  for (const bot of raid.bots) {
    if (!bot.arrived || bot.dead || bot.hp <= 0) continue;
    const clsMul = WB_CLS_HURT_MUL[bot.cls] || 1;
    const holyFactor = bot.holyUntil > now ? 0.5 : 1;

    let dmg = 0;
    if (atk.isMagic) {
      const mr = Math.max(0, bot.mr || 0);
      const raw = magBase * (0.7 + Math.random() * 0.6) * (1 - mr / (mr + 100)) * holyFactor * clsMul;
      dmg = Math.max(1, Math.floor(raw) - (bot.dr || 0) - (bot.pveDr || 0));
    } else {
      const hitProb = Math.max(0.5, Math.min(0.95, hitOffset + Math.min(0, bot.ac) * 0.002));
      if (Math.random() > hitProb || Math.random() * 100 < (bot.er || 0) * 0.5) continue;
      const acFactor = bot.ac < 0 ? 1 - (-bot.ac) / (50 - bot.ac) : 1;
      const acHard = 1 - Math.min(0.6, Math.max(0, -bot.ac - 80) * 0.025);
      const raw = physBase * (0.7 + Math.random() * 0.6) * acFactor * acHard * holyFactor * clsMul;
      dmg = Math.max(1, Math.floor(raw) - (bot.dr || 0) - (bot.pveDr || 0));
    }

    bot.hp = Math.max(0, bot.hp - dmg);
    if (bot.hp <= 0 && !bot.dead) {
      bot.dead = true;
      bot.respawnRemainingMs = 5000;
      bot.respawnAt = now + 5000;
      if (!document.hidden) window.__wbSimBridge?.feed?.(`${bot.name} 被 ${atk.n} 擊倒了（5秒後重返）！`, '#f87171', false);
    }
  }
  // Always return false so the boss also attacks the human player individually, matching the original online version.
  return false;
}

if (typeof window !== 'undefined') {
  window.__wbSim = {
    onHumanAttack: onHumanWorldBossAttack,
    pauseRaid: pauseWbSimRaid,
    stopRaid: stopWbSimRaid,
    routeBossAttack: routeBossAttackToRaid,
    getPlayerCount(bossId) {
      const raid = wbRaidState.raid;
      if (!raid || !raid.active || raid.bossId !== bossId) return 1;
      return 1 + raid.bots.filter(b => b.arrived && !b.dead).length;
    },
    getRank(bossId, humanName, humanDmg) {
      const raid = wbRaidState.raid;
      if (!raid || raid.bossId !== bossId) {
        return humanDmg ? [{ name: humanName, dmg: Math.round(humanDmg) }] : [];
      }
      const list = [];
      if (humanDmg > 0 || raid.bots.some(b => b.dmg > 0)) {
        list.push({ name: humanName, dmg: Math.round(humanDmg || 0) });
      }
      for (const b of raid.bots) {
        if (b.dmg > 0) list.push({ name: b.name, dmg: Math.round(b.dmg) });
      }
      list.sort((a, b) => b.dmg - a.dmg);
      return list;
    },
    getMemberState(name) {
      const raid = wbRaidState.raid;
      if (!raid || !raid.active) return null;
      const b = raid.bots.find(x => x.name === name && x.arrived);
      if (!b) return null;
      const now = Date.now();
      return {
        hp: Math.max(0, Math.round(b.hp)),
        maxHp: b.maxHp,
        sh: b.holyUntil > now ? 1 : 0,
        bl: b.blUntil > now ? 1 : 0
      };
    },
    getHealerMvp() {
      const raid = wbRaidState.raid;
      if (!raid) return null;
      let best = null;
      for (const b of raid.bots) {
        if (b.healScore > 0 && (!best || b.healScore > best.healScore)) best = b;
      }
      return best ? best.name : null;
    }
  };
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}
