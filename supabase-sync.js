import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SUPABASE_URL = 'https://tteveuemmbyesbskeoty.supabase.co';
const SUPABASE_KEY = 'sb_publishable_mkhMpjoJR31jQ7740P7WPg_pivSaiFI';
const TABLE_NAME = 'player_saves';

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true
  }
});

const state = {
  user: null,
  cloudUsername: null,
  syncStatus: 'idle', // idle | syncing | saved | error
  lastSyncAt: null,
  lastError: null,
  pendingKey: null,
  pendingRaw: null,
  debounceTimer: null
};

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

async function pullCloudSave() {
  if (!state.user) return null;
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
    const uname = String(data.username || '').toLowerCase();
    if (uname) {
      state.cloudUsername = uname;
      localStorage.setItem('mockSave_v4_' + uname, JSON.stringify(data.save_data));
    }
    state.syncStatus = 'saved';
    state.lastSyncAt = data.updated_at || new Date().toISOString();
    notifyHud();
    return data;
  }

  // No cloud save yet: if local save exists, push it up right away
  const localKey = findBestLocalSaveKey();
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

async function pushSaveToCloud(key, rawJson) {
  if (!state.user || !key || !rawJson) return false;
  let parsed;
  try {
    parsed = typeof rawJson === 'string' ? JSON.parse(rawJson) : rawJson;
  } catch {
    return false;
  }
  const username = key.replace(/^mockSave_v4_/, '').toLowerCase();
  if (!username || username === 'admin' || username === 'admin2') return false;

  state.syncStatus = 'syncing';
  state.lastError = null;
  notifyHud();

  const nowIso = new Date().toISOString();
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
  notifyHud();
  return true;
}

function schedulePush(key, rawJson) {
  if (!state.user) return;
  if (!/^mockSave_v4_/.test(key)) return;
  const uname = key.replace(/^mockSave_v4_/, '').toLowerCase();
  if (!uname || uname === 'admin' || uname === 'admin2') return;

  state.pendingKey = key;
  state.pendingRaw = rawJson;
  if (state.debounceTimer) clearTimeout(state.debounceTimer);
  state.debounceTimer = setTimeout(() => {
    const k = state.pendingKey;
    const r = state.pendingRaw;
    state.pendingKey = null;
    state.pendingRaw = null;
    state.debounceTimer = null;
    if (k && r) pushSaveToCloud(k, r);
  }, 4000);
}

async function flushPending() {
  if (state.debounceTimer) {
    clearTimeout(state.debounceTimer);
    state.debounceTimer = null;
  }
  if (state.pendingKey && state.pendingRaw && state.user) {
    const k = state.pendingKey;
    const r = state.pendingRaw;
    state.pendingKey = null;
    state.pendingRaw = null;
    await pushSaveToCloud(k, r);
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
      最後同步：${timeStr}</p>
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
      await flushPending();
      await supabase.auth.signOut();
      state.user = null;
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
      try {
        const res = await pullCloudSave();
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
        await pullCloudSave().catch(() => {});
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
  openModal,
  flushPending,
  onHumanSaveMutated: schedulePush
};

(async () => {
  try {
    const { data } = await supabase.auth.getSession();
    if (data?.session?.user) {
      state.user = data.session.user;
      await pullCloudSave().catch(() => {});
      notifyHud();
    }
  } catch (err) {
    console.warn('[supabase-sync] init failed:', err);
  }
})();

window.addEventListener('pagehide', () => { flushPending(); });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') flushPending();
});

// Hook homepage #btn-login & #btn-reg directly to Supabase Auth
let __qkBypassClick = false;
function installHomepageAuthHook() {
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
      const res = isRegister
        ? await supabase.auth.signUp({ email, password })
        : await supabase.auth.signInWithPassword({ email, password });

      if (res.error) {
        setMsg('❌ ' + res.error.message, true);
        return;
      }

      if (isRegister && !res.data?.session) {
        setMsg('✅ 註冊成功，請先完成信箱驗證（或於 Supabase 關閉確認電子郵件）。');
        return;
      }

      state.user = res.data.user;
      await pullCloudSave();
      notifyHud();
      setMsg('✅ 雲端驗證成功，正在進入遊戲…');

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
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', installHomepageAuthHook);
} else {
  installHomepageAuthHook();
}
