import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SUPABASE_URL = 'https://tteveuemmbyesbskeoty.supabase.co';
const SUPABASE_KEY = 'sb_publishable_mkhMpjoJR31jQ7740P7WPg_pivSaiFI';
const TABLE_NAME = 'player_saves';
const ORDERS_TABLE = 'market_orders';
const CHAT_TABLE = 'global_chat';
const CHAT_LIMIT = 40;
const CHAT_WINDOW_MS = 72 * 3600 * 1000;
const CHAT_COOLDOWN_MS = 15000;
const THROTTLE_MS = 30000;

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true
  }
});

const state = {
  user: null,
  accessToken: null,
  cloudUsername: null,
  syncStatus: 'idle', // idle | syncing | saved | error
  lastSyncAt: null,
  lastPushAt: 0,
  lastPushedRaw: null,
  lastError: null,
  pendingKey: null,
  pendingRaw: null,
  throttleTimer: null,
  pushInFlight: false,
  openOrders: [],
  ordersTableAvailable: true,
  marketSyncedOnce: false,
  internalMarketWrite: false,
  marketMutateInFlight: false,
  marketMutateDirty: false,
  chatTableAvailable: true,
  chatMsgs: [],
  lastChatId: 0,
  lastChatSyncAt: 0,
  chatSyncInFlight: null,
  chatSyncedOnce: false
};
const uploadedMarketKeys = new Map();

let modalEl = null;

function toAuthEmail(rawInput) {
  const s = String(rawInput || '').trim();
  if (!s) return '';
  if (s.includes('@')) return s;
  return s.toLowerCase().replace(/[^a-z0-9._-]/g, '_') + '@qk.local';
}

function notifyHud() {
  window.dispatchEvent(new CustomEvent('qk-cloud-updated'));
}

function findBestLocalSaveKey() {
  if (window.__mockUser) {
    const k = 'mockSave_v4_' + String(window.__mockUser).toLowerCase();
    if (localStorage.getItem(k)) return k;
  }
  if (state.cloudUsername) {
    const k = 'mockSave_v4_' + state.cloudUsername.toLowerCase();
    if (localStorage.getItem(k)) return k;
  }
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && /^mockSave_v4_/.test(k) && k !== 'mockSave_v4_admin' && k !== 'mockSave_v4_admin2') {
      return k;
    }
  }
  return null;
}

async function pullCloudSave(expectedUsername = '') {
  if (!state.user) return null;
  const targetName = String(expectedUsername || '').trim().toLowerCase();
  if (targetName) state.cloudUsername = targetName;
  state.syncStatus = 'syncing';
  state.lastError = null;
  notifyHud();

  const { data, error } = await supabase
    .from(TABLE_NAME)
    .select('username, save_data, updated_at')
    .eq('user_id', state.user.id)
    .maybeSingle();

  if (error) {
    state.syncStatus = 'error';
    state.lastError = error.message;
    notifyHud();
    throw error;
  }

  if (data && data.save_data) {
    const uname = String(data.username || targetName || '').toLowerCase();
    const rawStr = JSON.stringify(data.save_data);
    if (uname) {
      state.cloudUsername = uname;
      state.lastPushedRaw = rawStr;
      localStorage.setItem('mockSave_v4_' + uname, rawStr);
    }
    state.syncStatus = 'saved';
    state.lastSyncAt = data.updated_at || new Date().toISOString();
    notifyHud();
    return data;
  }

  const localKey = targetName ? ('mockSave_v4_' + targetName) : findBestLocalSaveKey();
  if (localKey) {
    const raw = localStorage.getItem(localKey);
    if (raw) {
      await pushSaveToCloud(localKey, raw);
      return { username: localKey.replace(/^mockSave_v4_/, ''), save_data: JSON.parse(raw) };
    }
  }

  state.syncStatus = 'saved';
  notifyHud();
  return null;
}

async function pushSaveToCloud(key, rawJson, { keepalive = false } = {}) {
  if (!state.user || !key || !rawJson) return false;
  let parsed;
  try {
    parsed = typeof rawJson === 'string' ? JSON.parse(rawJson) : rawJson;
  } catch {
    return false;
  }
  const username = key.replace(/^mockSave_v4_/, '').toLowerCase();
  if (!username || username === 'admin' || username === 'admin2') return false;

  const normalizedRaw = typeof rawJson === 'string' ? rawJson : JSON.stringify(parsed);
  const nowIso = new Date().toISOString();

  if (keepalive && state.accessToken) {
    const bodyStr = JSON.stringify({
      user_id: state.user.id,
      username,
      save_data: parsed,
      updated_at: nowIso
    });
    if (bodyStr.length < 60000) {
      try {
        fetch(`${SUPABASE_URL}/rest/v1/${TABLE_NAME}?on_conflict=user_id`, {
          method: 'POST',
          keepalive: true,
          headers: {
            apikey: SUPABASE_KEY,
            Authorization: `Bearer ${state.accessToken}`,
            'Content-Type': 'application/json',
            Prefer: 'resolution=merge-duplicates,return=minimal'
          },
          body: bodyStr
        }).catch(() => {});
        state.lastPushAt = Date.now();
        state.lastPushedRaw = normalizedRaw;
        return true;
      } catch {
        // Fallback to standard SDK upsert below
      }
    }
  }

  state.pushInFlight = true;
  state.syncStatus = 'syncing';
  state.lastError = null;
  notifyHud();

  try {
    const { error } = await supabase
      .from(TABLE_NAME)
      .upsert({
        user_id: state.user.id,
        username,
        save_data: parsed,
        updated_at: nowIso
      }, { onConflict: 'user_id' });

    if (error) {
      state.syncStatus = 'error';
      state.lastError = error.message;
      notifyHud();
      return false;
    }

    state.cloudUsername = username;
    state.syncStatus = 'saved';
    state.lastSyncAt = nowIso;
    state.lastPushAt = Date.now();
    state.lastPushedRaw = normalizedRaw;
    notifyHud();
    return true;
  } finally {
    state.pushInFlight = false;
  }
}

function schedulePush(key, rawJson) {
  if (!state.user) return;
  if (!/^mockSave_v4_/.test(key)) return;
  const uname = key.replace(/^mockSave_v4_/, '').toLowerCase();
  if (!uname || uname === 'admin' || uname === 'admin2') return;
  if (rawJson === state.lastPushedRaw) return;

  state.pendingKey = key;
  state.pendingRaw = rawJson;

  const elapsed = Date.now() - state.lastPushAt;
  if (elapsed >= THROTTLE_MS && !state.pushInFlight) {
    if (state.throttleTimer) {
      clearTimeout(state.throttleTimer);
      state.throttleTimer = null;
    }
    const k = state.pendingKey;
    const r = state.pendingRaw;
    state.pendingKey = null;
    state.pendingRaw = null;
    pushSaveToCloud(k, r);
    return;
  }

  if (!state.throttleTimer) {
    const wait = Math.max(1000, THROTTLE_MS - elapsed);
    state.throttleTimer = setTimeout(() => {
      state.throttleTimer = null;
      flushPending(false);
    }, wait);
  }
}

async function flushPending(useKeepalive = false) {
  if (state.throttleTimer) {
    clearTimeout(state.throttleTimer);
    state.throttleTimer = null;
  }
  if (state.pendingKey && state.pendingRaw && state.user) {
    const k = state.pendingKey;
    const r = state.pendingRaw;
    state.pendingKey = null;
    state.pendingRaw = null;
    if (r === state.lastPushedRaw) return true;
    return pushSaveToCloud(k, r, { keepalive: useKeepalive });
  }
  return true;
}

async function pushNow() {
  if (!state.user) return false;
  if (state.pendingKey && state.pendingRaw) {
    return flushPending(false);
  }
  const k = findBestLocalSaveKey();
  if (!k) return false;
  const raw = localStorage.getItem(k);
  if (!raw) return false;
  return pushSaveToCloud(k, raw, { keepalive: false });
}

// ============================================================
// Supabase Shared Market Orders (Human <-> Bots / Humans)
// ============================================================
function readLocalMockMarket() {
  try {
    return JSON.parse(localStorage.getItem('mockMarket') || 'null') || { seq: 100, list: [], mail: [], log: [] };
  } catch {
    return { seq: 100, list: [], mail: [], log: [] };
  }
}

function writeLocalMockMarketQuiet(mm) {
  state.internalMarketWrite = true;
  try {
    localStorage.setItem('mockMarket', JSON.stringify(mm));
  } finally {
    state.internalMarketWrite = false;
  }
}

async function onLocalMarketMutated(rawJson) {
  if (state.internalMarketWrite || !state.user || !state.ordersTableAvailable) return;
  if (state.marketMutateInFlight) {
    state.marketMutateDirty = true;
    return;
  }
  state.marketMutateInFlight = true;
  try {
    do {
      state.marketMutateDirty = false;
      const mm = readLocalMockMarket();
      if (!mm || !Array.isArray(mm.list)) break;

      const resolvedIds = new Map();
      const cancelledIds = new Set();

      for (const r of mm.list) {
        if (!r) continue;
        const mk = r.item?.mk ? String(r.item.mk) : '';
        const localKey = mk ? ('mk:' + mk) : ('id:' + r.id);

        if (r.status === 'open' && !r._cloudId) {
          let existingCid = uploadedMarketKeys.get(localKey) || null;
          if (!existingCid && mk) {
            const openHit = (state.openOrders || []).find(o =>
              o.seller_user_id === state.user.id && o.item?.mk === mk
            );
            if (openHit) existingCid = Number(openHit.id);
          }
          if (!existingCid && mk) {
            try {
              const { data: qRows } = await supabase
                .from(ORDERS_TABLE)
                .select('id,status')
                .eq('seller_user_id', state.user.id)
                .eq('status', 'open')
                .contains('item', { mk })
                .limit(1);
              if (qRows && qRows.length) existingCid = Number(qRows[0].id);
            } catch {}
          }
          if (existingCid) {
            uploadedMarketKeys.set(localKey, existingCid);
            resolvedIds.set(r.id, existingCid);
            continue;
          }

          const cid = Date.now() * 100 + Math.floor(Math.random() * 100);
          uploadedMarketKeys.set(localKey, cid);
          try {
            const { error } = await supabase.from(ORDERS_TABLE).insert({
              id: cid,
              seller_user_id: state.user.id,
              seller_name: r.seller_name || '玩家',
              target_name: r.target_name || null,
              item: r.item,
              view: r.view,
              price: Math.floor(Number(r.price) || 100),
              auc: !!r.auc,
              buyout: r.buyout != null ? Math.floor(Number(r.buyout)) : null,
              bid: 0,
              bidder_name: null,
              status: 'open'
            });
            if (error) {
              uploadedMarketKeys.delete(localKey);
              if (/does not exist|42P01|PGRST205/i.test(error.message)) {
                state.ordersTableAvailable = false;
                return;
              }
              console.warn('[market-sync] insert failed:', error.message);
            } else {
              resolvedIds.set(r.id, cid);
            }
          } catch {
            uploadedMarketKeys.delete(localKey);
          }
        } else if (r.status === 'cancelled' && !r._cloudCancelSent) {
          const cid = r._cloudId || uploadedMarketKeys.get(localKey)
            || (mk ? (state.openOrders || []).find(o => o.seller_user_id === state.user.id && o.item?.mk === mk)?.id : null);
          if (cid) {
            cancelledIds.add(r.id);
            if (!r._cloudId) resolvedIds.set(r.id, Number(cid));
            await supabase
              .from(ORDERS_TABLE)
              .update({ status: 'cancelled', updated_at: new Date().toISOString() })
              .eq('id', Number(cid))
              .eq('seller_user_id', state.user.id)
              .eq('status', 'open')
              .then(() => {}).catch(() => {});
          }
        }
      }

      if (resolvedIds.size > 0 || cancelledIds.size > 0) {
        const latest = readLocalMockMarket();
        for (const x of (latest.list || [])) {
          if (resolvedIds.has(x.id)) x._cloudId = resolvedIds.get(x.id);
          if (cancelledIds.has(x.id)) x._cloudCancelSent = true;
        }
        writeLocalMockMarketQuiet(latest);
        await syncMarketFromCloud();
      }
    } while (state.marketMutateDirty);
  } finally {
    state.marketMutateInFlight = false;
  }
}

async function syncMarketFromCloud() {
  if (!state.ordersTableAvailable) return { openOrders: state.openOrders, delivered: 0 };

  try {
    const { data: openData, error: openErr } = await supabase
      .from(ORDERS_TABLE)
      .select('id,seller_user_id,seller_name,target_name,item,view,price,auc,buyout,bid,bidder_name,listed_tick,expire_tick,created_at')
      .eq('status', 'open')
      .order('created_at', { ascending: false })
      .limit(200);

    if (openErr) {
      if (/does not exist|42P01|PGRST205/i.test(openErr.message)) {
        state.ordersTableAvailable = false;
      }
      return { openOrders: state.openOrders, delivered: 0 };
    }

    let orders = openData || [];

    // Clean up any legacy duplicate open rows belonging to the current user that share identical item.mk
    if (state.user && orders.length > 1) {
      const seenUserMks = new Set();
      const dupCloudIds = [];
      const cleaned = [];
      for (const o of orders) {
        const mk = o.item?.mk ? String(o.item.mk) : '';
        if (o.seller_user_id === state.user.id && mk) {
          if (seenUserMks.has(mk)) {
            dupCloudIds.push(o.id);
            continue;
          }
          seenUserMks.add(mk);
        }
        cleaned.push(o);
      }
      orders = cleaned;
      if (dupCloudIds.length) {
        await supabase
          .from(ORDERS_TABLE)
          .update({ status: 'cancelled', updated_at: new Date().toISOString() })
          .in('id', dupCloudIds)
          .eq('seller_user_id', state.user.id)
          .eq('status', 'open')
          .then(() => {}).catch(() => {});
      }
    }

    state.openOrders = orders;
    state.marketSyncedOnce = true;

    let delivered = 0;
    if (state.user) {
      const { data: resolvedRows, error: resErr } = await supabase
        .from(ORDERS_TABLE)
        .select('*')
        .eq('seller_user_id', state.user.id)
        .in('status', ['sold', 'expired']);

      if (!resErr && resolvedRows && resolvedRows.length) {
        const mm = readLocalMockMarket();
        let mmChanged = false;

        for (const row of resolvedRows) {
          // Atomically transition to 'claimed' first so another tab/device never double-pays
          const { data: claimed } = await supabase
            .from(ORDERS_TABLE)
            .update({ status: 'claimed', updated_at: new Date().toISOString() })
            .eq('id', row.id)
            .eq('status', row.status)
            .select('id');

          if (!claimed || !claimed.length) continue;

          if (row.status === 'sold') {
            mm.mail.push({
              id: ++mm.seq,
              kind: 'gold',
              view: row.view || { n: row.item?.n || '商品' },
              gold: Number(row.net_gold || Math.floor(Number(row.price) * 0.9)),
              buyer: row.buyer_name || '亞丁冒險者',
              char_name: row.seller_name
            });
            mm.log.unshift({
              k: 'sell',
              n: row.view?.n || row.item?.n || '',
              c: row.item?.cnt || 1,
              p: Number(row.price),
              net: Number(row.net_gold || Math.floor(Number(row.price) * 0.9)),
              who: row.buyer_name || '亞丁冒險者',
              ts: new Date().toISOString()
            });
          } else if (row.status === 'expired') {
            mm.mail.push({
              id: ++mm.seq,
              kind: 'item',
              item: row.item,
              view: row.view,
              note: row.auc ? '流拍退回（12T到期）' : '到期退回（12T未售出）',
              char_name: row.seller_name
            });
          }

          const rowMk = row.item?.mk ? String(row.item.mk) : '';
          const localEntry = (mm.list || []).find(x =>
            Number(x._cloudId) === Number(row.id) || (rowMk && x.item?.mk === rowMk)
          );
          if (localEntry) {
            localEntry.status = row.status;
            if (!localEntry._cloudId) localEntry._cloudId = Number(row.id);
          }
          mmChanged = true;
          delivered++;
        }

        if (mmChanged) {
          writeLocalMockMarketQuiet(mm);
          window.dispatchEvent(new CustomEvent('qk-market-mail-updated', { detail: { delivered } }));
        }
      }
    }
    return { openOrders: state.openOrders, delivered };
  } catch {
    return { openOrders: state.openOrders, delivered: 0 };
  }
}

async function buyCloudOrder(orderId, buyerCharName) {
  if (!state.user) return { error: '請先登入雲端帳號才能購買其他玩家商品' };
  const nowIso = new Date().toISOString();
  const order = state.openOrders.find(o => Number(o.id) === Number(orderId));
  if (!order) return { error: '這件商品已經賣出或下架了' };
  const finalPrice = order.auc ? Number(order.buyout || order.price) : Number(order.price);
  const netGold = finalPrice - Math.floor(finalPrice * 0.1);

  const { data, error } = await supabase
    .from(ORDERS_TABLE)
    .update({
      status: 'sold',
      buyer_name: buyerCharName,
      net_gold: netGold,
      updated_at: nowIso
    })
    .eq('id', orderId)
    .eq('status', 'open')
    .select('*');

  if (error) return { error: error.message };
  if (!data || !data.length) return { error: '這件商品剛剛已被其他人買走了' };

  state.openOrders = state.openOrders.filter(o => Number(o.id) !== Number(orderId));
  return { ok: true, row: data[0] };
}

async function cancelCloudOrder(orderId) {
  if (!state.user) return { error: '請先登入雲端帳號' };
  const { data, error } = await supabase
    .from(ORDERS_TABLE)
    .update({
      status: 'cancelled',
      updated_at: new Date().toISOString()
    })
    .eq('id', Number(orderId))
    .eq('seller_user_id', state.user.id)
    .eq('status', 'open')
    .select('*');

  if (error) return { error: error.message };
  state.openOrders = state.openOrders.filter(o => Number(o.id) !== Number(orderId));
  return { ok: true, row: (data && data[0]) || null };
}

async function bidCloudOrder(orderId, bidAmt, bidderCharName) {
  if (!state.user) return { error: '請先登入雲端帳號才能出價' };
  const { data, error } = await supabase
    .from(ORDERS_TABLE)
    .update({
      bid: Math.floor(Number(bidAmt)),
      bidder_name: bidderCharName,
      updated_at: new Date().toISOString()
    })
    .eq('id', orderId)
    .eq('status', 'open')
    .select('*');

  if (error) return { error: error.message };
  if (!data || !data.length) return { error: '這件商品已結束競標或被直購' };
  const idx = state.openOrders.findIndex(o => Number(o.id) === Number(orderId));
  if (idx >= 0) state.openOrders[idx] = data[0];
  return { ok: true, row: data[0] };
}

// ============================================================
// Global Chat 72h Incremental Sync (40-row cap, 15s cooldown)
// ============================================================
function formatCloudChatTime(tsMs) {
  const d = new Date(Number(tsMs) || Date.now());
  const startToday = new Date();
  startToday.setHours(0, 0, 0, 0);
  const hhmm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (d.getTime() >= startToday.getTime()) return hhmm;
  return `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')} ${hhmm}`;
}

function normalizeCloudChatRow(row) {
  const parsed = Date.parse(row.created_at || '');
  const ts = Number.isFinite(parsed) ? parsed : Date.now();
  const charName = String(row.char_name || '玩家').trim() || '玩家';
  return {
    id: Number(row.id) || 0,
    chan: 'all',
    ts,
    time: formatCloudChatTime(ts),
    user: charName,
    name: charName,
    text: String(row.text || ''),
    ...(row.eq && typeof row.eq === 'object' ? { eq: row.eq } : {}),
    _cloudChat: true
  };
}

function mergeCloudChatRows(newRows) {
  const cutoffMs = Date.now() - CHAT_WINDOW_MS;
  const byId = new Map();
  const prevLen = state.chatMsgs.length;
  const prevLastId = state.lastChatId;

  for (const m of state.chatMsgs) {
    if (m && m.id && (Number(m.ts) || 0) >= cutoffMs) {
      m.time = formatCloudChatTime(m.ts);
      byId.set(Number(m.id), m);
    }
  }
  let added = 0;
  for (const raw of (newRows || [])) {
    if (!raw || !raw.id) continue;
    const msg = raw._cloudChat ? raw : normalizeCloudChatRow(raw);
    if ((Number(msg.ts) || 0) < cutoffMs) continue;
    if (!byId.has(msg.id)) added++;
    byId.set(msg.id, msg);
  }

  const merged = Array.from(byId.values())
    .sort((a, b) => (a.ts - b.ts) || (a.id - b.id))
    .slice(-CHAT_LIMIT);

  let maxId = state.lastChatId;
  for (const m of merged) {
    if (m.id > maxId) maxId = m.id;
  }
  state.chatMsgs = merged;
  state.lastChatId = maxId;
  return added > 0 || merged.length !== prevLen || maxId !== prevLastId;
}

async function syncGlobalChat({ force = false } = {}) {
  if (!state.chatTableAvailable) return state.chatMsgs;
  if (state.chatSyncInFlight) return state.chatSyncInFlight;
  const now = Date.now();
  if (!force && state.chatSyncedOnce && (now - state.lastChatSyncAt) < CHAT_COOLDOWN_MS) {
    return state.chatMsgs;
  }

  const task = (async () => {
    try {
      const cutoffIso = new Date(Date.now() - CHAT_WINDOW_MS).toISOString();
      let query = supabase
        .from(CHAT_TABLE)
        .select('id,char_name,text,eq,created_at')
        .gte('created_at', cutoffIso);

      const isInitial = !state.lastChatId;
      if (isInitial) {
        query = query.order('id', { ascending: false }).limit(CHAT_LIMIT);
      } else {
        query = query.gt('id', state.lastChatId).order('id', { ascending: true }).limit(CHAT_LIMIT);
      }

      const { data, error } = await query;
      if (error) {
        if (/does not exist|42P01|PGRST205/i.test(error.message || '')) {
          state.chatTableAvailable = false;
        }
        return state.chatMsgs;
      }

      state.lastChatSyncAt = Date.now();
      const firstDone = !state.chatSyncedOnce;
      state.chatSyncedOnce = true;
      const rows = Array.isArray(data) ? (isInitial ? data.slice().reverse() : data) : [];
      const changed = mergeCloudChatRows(rows);
      if (changed || firstDone) {
        window.dispatchEvent(new CustomEvent('qk-chat-updated', { detail: { count: state.chatMsgs.length } }));
      }
      return state.chatMsgs;
    } catch {
      return state.chatMsgs;
    } finally {
      state.chatSyncInFlight = null;
    }
  })();

  state.chatSyncInFlight = task;
  return task;
}

async function sendGlobalChat({ charName, text, eq = null } = {}) {
  if (!state.user) {
    console.warn('[global_chat] 略過上傳：尚未登入 Supabase 雲端帳號');
    return { skipped: true };
  }
  if (!state.chatTableAvailable) return { skipped: true };
  const cleanName = String(charName || '').trim().slice(0, 32);
  const cleanText = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  if (!cleanName || (!cleanText && !eq)) return { skipped: true };

  try {
    const { data, error } = await supabase
      .from(CHAT_TABLE)
      .insert({
        user_id: state.user.id,
        char_name: cleanName,
        text: cleanText,
        eq: (eq && typeof eq === 'object') ? eq : null
      })
      .select('id,char_name,text,eq,created_at')
      .single();

    if (error) {
      console.warn('[global_chat] 上傳失敗:', error.message);
      if (/does not exist|42P01|PGRST205/i.test(error.message || '')) {
        state.chatTableAvailable = false;
      }
      return { error: error.message };
    }

    if (data && data.id) {
      mergeCloudChatRows([data]);
      window.dispatchEvent(new CustomEvent('qk-chat-updated', { detail: { count: state.chatMsgs.length } }));
    }
    return { ok: true, row: data || null };
  } catch (err) {
    return { error: err?.message || String(err) };
  }
}

// ============================================================
// Instant Offline AFK Button Flow ("🌙 立即離線掛機")
// ============================================================
async function triggerInstantOfflineAfk() {
  const db = window.__mockDB?.get?.();
  const sel = window.__mockSel?.();
  const ch = db && sel >= 0 ? db.chars?.[sel] : null;
  if (!ch) {
    alert('請先登入並進入角色後再使用離線掛機。');
    return;
  }

  const accKey = window.__mockUser ? ('mockSave_v4_' + String(window.__mockUser).toLowerCase()) : findBestLocalSaveKey();
  if (!accKey) return;

  // Ensure afk timestamp is refreshed to right now if character is in a hunting zone
  const zoneNameText = document.getElementById('zone-name')?.textContent || '';
  const isInCombat = !!(ch.afk && ch.afk.zone) || (document.getElementById('battle') && !document.getElementById('battle').classList.contains('lobby') && zoneNameText && !/村|大廳/.test(zoneNameText));
  if (ch.afk && ch.afk.zone) {
    ch.afk.at = Date.now();
    localStorage.setItem(accKey, JSON.stringify(db));
  }

  const afkBtns = [document.getElementById('btn-afk-now'), document.getElementById('btn-afk-wide')].filter(Boolean);
  for (const b of afkBtns) {
    b.disabled = true;
    b.textContent = '🌙 同步中…';
  }

  try {
    const ok = state.user ? await pushNow() : false;
    ensureModal();
    const body = modalEl.querySelector('#qk-cloud-body');
    const msg = modalEl.querySelector('#qk-cloud-msg');
    msg.textContent = '';

    if (!state.user) {
      body.innerHTML = `<p>目前尚未登入雲端帳號（只存在本機瀏覽器）。建議先登入雲端帳號再關閉瀏覽器。</p>`;
    } else if (isInCombat && ch.afk?.zone) {
      body.innerHTML = `
        <p>✅ <b>已完成雲端存檔並啟動離線掛機！</b><br><br>
        角色：<b>${ch.name}</b><br>
        掛機時間點：${new Date().toLocaleTimeString('zh-TW')}<br><br>
        您現在可以<b>直接關閉分頁或點擊下方按鈕結束掛機</b>；下次使用同一組帳號登入時，系統會自動結算這段期間的離線經驗與戰利品。</p>
        <div class="qk-cloud-actions">
          <button id="qk-afk-done" class="qk-cloud-btn primary">回登入頁（停止佔用本機）</button>
          <button id="qk-afk-stay" class="qk-cloud-btn">繼續留在畫面</button>
        </div>
      `;
      body.querySelector('#qk-afk-done').onclick = () => location.reload();
      body.querySelector('#qk-afk-stay').onclick = () => modalEl.classList.remove('open');
    } else {
      body.innerHTML = `
        <p>${ok ? '✅ 已將目前進度立即同步至 Supabase 雲端！' : '⚠️ 雲端同步未完成，請稍後再試。'}<br><br>
        💡 若要啟動<b>離線打怪掛機</b>，請先前往任一<b>狩獵場並點擊「⚔ 攻擊」進入戰鬥</b>後，再按一次「🌙 立即離線掛機」。</p>
        <div class="qk-cloud-actions">
          <button id="qk-afk-stay" class="qk-cloud-btn primary">知道了</button>
        </div>
      `;
      body.querySelector('#qk-afk-stay').onclick = () => modalEl.classList.remove('open');
    }
    modalEl.classList.add('open');
  } finally {
    for (const b of afkBtns) {
      b.disabled = false;
      b.textContent = '🌙 立即離線掛機';
    }
  }
}

function ensureModal() {
  if (modalEl) return modalEl;
  const style = document.createElement('style');
  style.textContent = `
    #qk-cloud-backdrop {
      position: fixed; inset: 0; z-index: 999999;
      background: rgba(8, 6, 4, 0.78); backdrop-filter: blur(3px);
      display: none; align-items: center; justify-content: center;
      font-family: "Noto Sans TC", system-ui, sans-serif; color: #efe3c8;
    }
    #qk-cloud-backdrop.open { display: flex; }
    #qk-cloud-card {
      width: min(400px, 92vw); background: #1c150f;
      border: 1px solid #8a6d3b; border-radius: 10px; padding: 18px;
      box-shadow: 0 16px 40px rgba(0,0,0,0.7);
    }
    #qk-cloud-card h3 { margin: 0 0 8px; font-size: 16px; color: #f5d27a; }
    #qk-cloud-card p { margin: 0 0 12px; font-size: 12px; color: #cbb996; line-height: 1.5; }
    #qk-cloud-card label { display: block; font-size: 12px; margin: 8px 0 4px; color: #e2cfa8; }
    #qk-cloud-card input {
      width: 100%; box-sizing: border-box; padding: 8px 10px;
      background: #120d09; border: 1px solid #6b532c; border-radius: 6px;
      color: #fff3d6; font-size: 13px;
    }
    .qk-cloud-actions { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 14px; }
    .qk-cloud-btn {
      flex: 1 1 auto; padding: 8px 12px; border-radius: 6px; cursor: pointer;
      border: 1px solid #8a6d3b; background: #332619; color: #f7e6bf; font-size: 13px;
    }
    .qk-cloud-btn.primary { background: #6b4c1e; border-color: #c89b3c; color: #fff6d9; font-weight: 600; }
    .qk-cloud-btn.danger { background: #4a1e1e; border-color: #a14444; }
    #qk-cloud-msg { margin-top: 10px; font-size: 12px; min-height: 18px; color: #f6c453; word-break: break-word; }
  `;
  document.head.appendChild(style);

  modalEl = document.createElement('div');
  modalEl.id = 'qk-cloud-backdrop';
  modalEl.innerHTML = `
    <div id="qk-cloud-card">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <h3>☁️ Supabase 雲端存檔</h3>
        <button id="qk-cloud-close" class="qk-cloud-btn" style="flex:0 0 auto;padding:4px 10px;">✕</button>
      </div>
      <div id="qk-cloud-body"></div>
      <div id="qk-cloud-msg"></div>
    </div>
  `;
  document.body.appendChild(modalEl);
  modalEl.querySelector('#qk-cloud-close').onclick = () => modalEl.classList.remove('open');
  modalEl.onclick = (e) => { if (e.target === modalEl) modalEl.classList.remove('open'); };
  return modalEl;
}

function escapeHtml(s) {
  return String(s || '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

function confirmNewAccountModal(username) {
  return new Promise(resolve => {
    const el = ensureModal();
    const titleEl = el.querySelector('#qk-cloud-card h3');
    const body = el.querySelector('#qk-cloud-body');
    const msg = el.querySelector('#qk-cloud-msg');
    const closeBtn = el.querySelector('#qk-cloud-close');
    const prevTitle = titleEl ? titleEl.textContent : '☁️ Supabase 雲端存檔';
    if (titleEl) titleEl.textContent = '✨ 新帳號建立確認';
    msg.textContent = '';

    const safeName = escapeHtml(username);
    body.innerHTML = `
      <p style="font-size:13px;color:#efe3c8;line-height:1.7;">
        查無帳號 <b style="color:#ffd88a">${safeName}</b> 的登入紀錄。<br>
        是否直接以此組帳號與密碼<b style="color:#ffd88a">註冊為新的雲端帳號</b>？<br><br>
        <span style="color:#cbb996;font-size:12px;">
        • 若是首次遊玩：點「確認註冊並進入」後會立即建立雲端存檔，之後換裝置也能接續遊玩。<br>
        • 若為既有帳號：請點「取消返回檢查」，確認帳號或密碼是否輸入錯誤（密碼至少 6 碼）。
        </span>
      </p>
      <div class="qk-cloud-actions">
        <button id="qk-newreg-ok" class="qk-cloud-btn primary">確認註冊並進入</button>
        <button id="qk-newreg-cancel" class="qk-cloud-btn">取消返回檢查</button>
      </div>
    `;

    let settled = false;
    const finish = (accepted) => {
      if (settled) return;
      settled = true;
      el.classList.remove('open');
      if (titleEl) titleEl.textContent = prevTitle;
      closeBtn.onclick = () => el.classList.remove('open');
      el.onclick = (e) => { if (e.target === el) el.classList.remove('open'); };
      resolve(accepted);
    };

    body.querySelector('#qk-newreg-ok').onclick = () => finish(true);
    body.querySelector('#qk-newreg-cancel').onclick = () => finish(false);
    closeBtn.onclick = () => finish(false);
    el.onclick = (e) => { if (e.target === el) finish(false); };
    el.classList.add('open');
  });
}

function renderModal() {
  const el = ensureModal();
  const body = el.querySelector('#qk-cloud-body');
  const msg = el.querySelector('#qk-cloud-msg');
  msg.textContent = state.lastError || '';

  if (state.user) {
    const timeStr = state.lastSyncAt ? new Date(state.lastSyncAt).toLocaleString('zh-TW') : '尚未同步';
    const displayAcc = (state.user.email || '').replace(/@qk\.local$/i, '');
    body.innerHTML = `
      <p>已登入雲端帳號：<b>${displayAcc}</b><br>
      綁定遊戲存檔：<b>${state.cloudUsername || '（尚未上傳，進入遊戲後自動綁定）'}</b><br>
      最後同步（30秒節流）：${timeStr}</p>
      <div class="qk-cloud-actions">
        <button id="qk-cloud-push" class="qk-cloud-btn primary">⬆ 立即備份本機存檔</button>
        <button id="qk-cloud-pull" class="qk-cloud-btn">⬇ 從雲端覆蓋本機</button>
        <button id="qk-cloud-logout" class="qk-cloud-btn danger">登出雲端</button>
      </div>
    `;
    body.querySelector('#qk-cloud-push').onclick = async () => {
      const k = findBestLocalSaveKey();
      if (!k) { msg.textContent = '找不到本機遊戲存檔，請先在遊戲內登入建立角色。'; return; }
      msg.textContent = '備份中…';
      const ok = await pushSaveToCloud(k, localStorage.getItem(k));
      msg.textContent = ok ? '✅ 已備份至 Supabase 雲端！' : ('❌ 備份失敗：' + (state.lastError || '未知錯誤'));
      renderModal();
    };
    body.querySelector('#qk-cloud-pull').onclick = async () => {
      msg.textContent = '下載中…';
      try {
        const res = await pullCloudSave();
        if (res && res.username) {
          msg.textContent = `✅ 已載入雲端存檔（帳號：${res.username}），即將重新整理套用…`;
          setTimeout(() => location.reload(), 900);
        } else {
          msg.textContent = '雲端目前沒有存檔。';
        }
      } catch (err) {
        msg.textContent = '❌ 載入失敗：' + err.message;
      }
    };
    body.querySelector('#qk-cloud-logout').onclick = async () => {
      await flushPending(false);
      await supabase.auth.signOut();
      state.user = null;
      state.accessToken = null;
      state.cloudUsername = null;
      state.syncStatus = 'idle';
      notifyHud();
      renderModal();
    };
  } else {
    body.innerHTML = `
      <p>輸入帳號與密碼登入後，會自動將您的遊戲存檔（<code>mockSave_v4_*</code>）同步到雲端，跨裝置也能遊玩。</p>
      <label for="qk-cloud-email">帳號</label>
      <input id="qk-cloud-email" type="text" placeholder="請輸入帳號（例如 KID0924）" autocomplete="username">
      <label for="qk-cloud-pw">密碼（至少 6 碼）</label>
      <input id="qk-cloud-pw" type="password" placeholder="至少 6 位數密碼" autocomplete="current-password">
      <div class="qk-cloud-actions">
        <button id="qk-cloud-login" class="qk-cloud-btn primary">登入並同步</button>
        <button id="qk-cloud-signup" class="qk-cloud-btn">註冊新帳號</button>
      </div>
    `;
    const getCreds = () => ({
      email: toAuthEmail(body.querySelector('#qk-cloud-email').value),
      password: body.querySelector('#qk-cloud-pw').value
    });
    body.querySelector('#qk-cloud-login').onclick = async () => {
      const { email, password } = getCreds();
      if (!email || !password) { msg.textContent = '請輸入帳號與密碼。'; return; }
      msg.textContent = '登入中…';
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) { msg.textContent = '❌ ' + error.message; return; }
      state.user = data.user;
      state.accessToken = data.session?.access_token || null;
      try {
        const res = await pullCloudSave();
        await syncMarketFromCloud();
        if (res && res.username) {
          msg.textContent = `✅ 登入成功，已載入雲端存檔（遊戲帳號：${res.username}）！`;
        } else {
          msg.textContent = '✅ 登入成功！進入遊戲後會自動備份您的存檔。';
        }
      } catch (e) {
        msg.textContent = '✅ 已登入，但讀取雲端存檔失敗：' + e.message;
      }
      notifyHud();
      renderModal();
    };
    body.querySelector('#qk-cloud-signup').onclick = async () => {
      const { email, password } = getCreds();
      if (!email || password.length < 6) { msg.textContent = '請輸入帳號與至少 6 碼密碼。'; return; }
      msg.textContent = '註冊中…';
      const { data, error } = await supabase.auth.signUp({ email, password });
      if (error) { msg.textContent = '❌ ' + error.message; return; }
      if (data.session && data.user) {
        state.user = data.user;
        state.accessToken = data.session.access_token || null;
        await pullCloudSave().catch(() => {});
        await syncMarketFromCloud().catch(() => {});
        msg.textContent = '✅ 註冊並登入成功！';
        notifyHud();
        renderModal();
      } else {
        msg.textContent = '⚠️ 註冊成功但尚未建立連線，請確認 Supabase 後台已關閉「確認電子郵件」。';
      }
    };
  }
}

function openModal() {
  ensureModal();
  renderModal();
  modalEl.classList.add('open');
}

window.__qkCloud = {
  getState: () => ({ ...state }),
  getOpenOrders: () => state.openOrders,
  getGlobalChatMsgs: () => state.chatMsgs.slice(),
  openModal,
  pushNow,
  flushPending,
  onHumanSaveMutated: schedulePush,
  onLocalMarketMutated,
  syncMarketFromCloud,
  syncGlobalChat,
  sendGlobalChat,
  buyCloudOrder,
  cancelCloudOrder,
  bidCloudOrder,
  triggerInstantOfflineAfk
};

supabase.auth.onAuthStateChange((_ev, session) => {
  state.user = session?.user || null;
  state.accessToken = session?.access_token || null;
});

(async () => {
  try {
    const { data } = await supabase.auth.getSession();
    if (data?.session?.user) {
      state.user = data.session.user;
      state.accessToken = data.session.access_token || null;
      await pullCloudSave().catch(() => {});
      await Promise.all([
        syncMarketFromCloud().catch(() => {}),
        syncGlobalChat({ force: true }).catch(() => {})
      ]);
      notifyHud();
    } else {
      try {
        sessionStorage.removeItem('resumeSlot');
        sessionStorage.removeItem('resumeToken');
      } catch {}
      const loginEl = document.getElementById('login');
      if (loginEl && loginEl.classList.contains('hidden') && !window.__simInspectingBot) {
        location.reload();
        return;
      }
      await Promise.all([
        syncMarketFromCloud().catch(() => {}),
        syncGlobalChat({ force: true }).catch(() => {})
      ]);
    }
  } catch (err) {
    console.warn('[supabase-sync] init failed:', err);
  }
})();

window.addEventListener('pagehide', () => { flushPending(true); });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') flushPending(true);
});

// Hook homepage #btn-login & #btn-reg directly to Supabase Auth + wire #btn-afk-now
let __qkBypassClick = false;
function installHomepageAndAfkHooks() {
  for (const id of ['btn-afk-now', 'btn-afk-wide']) {
    const afkBtn = document.getElementById(id);
    if (afkBtn) {
      afkBtn.addEventListener('click', () => triggerInstantOfflineAfk());
    }
  }

  const btnLogin = document.getElementById('btn-login');
  const btnReg = document.getElementById('btn-reg');
  const inUser = document.getElementById('in-user');
  const inPass = document.getElementById('in-pass');
  const loginMsg = document.getElementById('login-msg');
  if (!btnLogin || !btnReg || !inUser || !inPass) return;

  const setMsg = (txt, isErr = false) => {
    if (!loginMsg) return;
    loginMsg.textContent = txt;
    loginMsg.style.color = isErr ? '#ff7b7b' : '#f6c453';
  };

  const handleAuthClick = (isRegister, btn) => async (e) => {
    if (__qkBypassClick) {
      __qkBypassClick = false;
      return;
    }
    e.preventDefault();
    e.stopImmediatePropagation();

    const username = inUser.value.trim();
    const password = inPass.value;
    if (!username) { setMsg('請輸入帳號', true); return; }
    if (!password || password.length < 6) { setMsg('密碼至少需要 6 碼（雲端帳號規定）', true); return; }

    const email = toAuthEmail(username);
    btn.disabled = true;
    setMsg(isRegister ? '☁️ 正在註冊雲端帳號…' : '☁️ 正在登入並同步雲端存檔…');

    try {
      let autoRegistered = false;
      let res = isRegister
        ? await supabase.auth.signUp({ email, password })
        : await supabase.auth.signInWithPassword({ email, password });

      if (!isRegister && res.error && /invalid login credentials|invalid credentials/i.test(res.error.message || '')) {
        setMsg('☁️ 查無登入紀錄，請確認是否建立新帳號…');
        btn.disabled = false;
        const confirmed = await confirmNewAccountModal(username);
        if (!confirmed) {
          setMsg('已取消註冊，請確認帳號與密碼後重試', true);
          return;
        }
        btn.disabled = true;
        setMsg('☁️ 正在註冊雲端新帳號…');
        const regRes = await supabase.auth.signUp({ email, password });
        if (regRes.error) {
          if (/already registered|already exists/i.test(regRes.error.message || '')) {
            setMsg('❌ 密碼錯誤（此帳號已存在）', true);
          } else {
            setMsg('❌ ' + regRes.error.message, true);
          }
          return;
        }
        if (!regRes.data?.session) {
          setMsg('⚠️ 已自動建立帳號但尚未建立連線，請確認 Supabase 後台已關閉「確認電子郵件」。', true);
          return;
        }
        res = regRes;
        autoRegistered = true;
      }

      if (res.error) {
        setMsg('❌ ' + res.error.message, true);
        return;
      }

      if (isRegister && !res.data?.session) {
        setMsg('⚠️ 註冊成功但尚未建立連線，請確認 Supabase 後台已關閉「確認電子郵件」。', true);
        return;
      }

      state.user = res.data.user;
      state.accessToken = res.data.session?.access_token || null;
      await pullCloudSave(username);
      await Promise.all([
        syncMarketFromCloud().catch(() => {}),
        syncGlobalChat({ force: true }).catch(() => {})
      ]);
      notifyHud();
      setMsg(autoRegistered ? '✅ 新帳號已自動註冊，正在進入遊戲…' : '✅ 雲端驗證成功，正在進入遊戲…');

      __qkBypassClick = true;
      btn.disabled = false;
      btn.click();
      return;
    } catch (err) {
      setMsg('❌ 雲端連線失敗：' + (err?.message || err), true);
    } finally {
      btn.disabled = false;
    }
  };

  btnLogin.addEventListener('click', handleAuthClick(false, btnLogin), true);
  btnReg.addEventListener('click', handleAuthClick(true, btnReg), true);
  window.__qkCloudAuthReady = true;
  if (loginMsg && loginMsg.textContent.includes('載入雲端驗證模組') && inUser.value.trim() && inPass.value) {
    btnLogin.click();
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', installHomepageAndAfkHooks);
} else {
  installHomepageAndAfkHooks();
}
