// Sync real-player market_orders between Supabase and WorldSimulator (used by sim/cli.mjs in GitHub Actions)

const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

export function isSupabaseMarketEnabled() {
  return !!(SUPABASE_URL && SERVICE_KEY);
}

async function sbFetch(path, opts = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...opts,
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      'Content-Type': 'application/json',
      ...(opts.headers || {})
    }
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Supabase REST ${res.status}: ${body.slice(0, 200)}`);
  }
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

export async function syncBeforeSimStep(sim) {
  if (!isSupabaseMarketEnabled()) return { enabled: false, openCount: 0 };

  const openOrders = await sbFetch(
    'market_orders?status=eq.open&select=id,seller_user_id,seller_name,target_name,item,view,price,auc,buyout,bid,bidder_name,listed_tick,expire_tick'
  ) || [];

  const openIdSet = new Set(openOrders.map(o => Number(o.id)));

  // Remove any human orders in world save that were cancelled/bought by humans before this tick
  sim.market.list = (sim.market.list || []).filter(l => {
    if (!l.isHumanOrder) return true;
    return openIdSet.has(Number(l.cloudOrderId));
  });

  const existingHumanIds = new Set(
    sim.market.list.filter(l => l.isHumanOrder).map(l => Number(l.cloudOrderId))
  );

  const newlyScheduled = [];
  for (const o of openOrders) {
    const cid = Number(o.id);
    if (existingHumanIds.has(cid)) continue;

    const listedTick = o.listed_tick != null ? Number(o.listed_tick) : sim.tick;
    const expireTick = o.expire_tick != null ? Number(o.expire_tick) : (listedTick + 12);

    sim.market.list.unshift({
      id: ++sim.market.seq,
      isHumanOrder: true,
      cloudOrderId: cid,
      sellerUserId: o.seller_user_id,
      seller: `human:${o.seller_user_id}`,
      sellerName: o.seller_name,
      targetName: o.target_name || null,
      item: o.item,
      view: o.view,
      price: Number(o.price),
      auc: !!o.auc,
      buyout: o.buyout != null ? Number(o.buyout) : null,
      bid: Number(o.bid || 0),
      bidderName: o.bidder_name || null,
      bidders: o.bidder_name ? [o.bidder_name] : [],
      status: 'open',
      listedTick,
      expireTick,
      relisted: false,
      discounted90: false
    });

    if (o.listed_tick == null || o.expire_tick == null) {
      newlyScheduled.push({ id: cid, listed_tick: listedTick, expire_tick: expireTick });
    }
  }

  for (const row of newlyScheduled) {
    await sbFetch(`market_orders?id=eq.${row.id}&status=eq.open`, {
      method: 'PATCH',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({
        listed_tick: row.listed_tick,
        expire_tick: row.expire_tick,
        updated_at: new Date().toISOString()
      })
    });
  }

  return { enabled: true, openCount: openOrders.length };
}

export async function syncAfterSimStep(sim) {
  if (!isSupabaseMarketEnabled()) return { resolved: 0, bidUpdated: 0 };

  const resolved = sim.resolvedHumanOrders || [];
  const bidDirty = (sim.market.list || []).filter(l => l.isHumanOrder && l._bidDirty);
  const nowIso = new Date().toISOString();

  for (const ev of resolved) {
    const patch = ev.status === 'sold'
      ? {
          status: 'sold',
          buyer_name: ev.buyerName,
          net_gold: ev.netGold,
          updated_at: nowIso
        }
      : {
          status: 'expired',
          updated_at: nowIso
        };

    await sbFetch(`market_orders?id=eq.${ev.cloudOrderId}&status=eq.open`, {
      method: 'PATCH',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify(patch)
    });
  }

  for (const l of bidDirty) {
    delete l._bidDirty;
    await sbFetch(`market_orders?id=eq.${l.cloudOrderId}&status=eq.open`, {
      method: 'PATCH',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({
        bid: l.bid || 0,
        bidder_name: l.bidderName || null,
        updated_at: nowIso
      })
    });
  }

  sim.resolvedHumanOrders = [];
  return { resolved: resolved.length, bidUpdated: bidDirty.length };
}
