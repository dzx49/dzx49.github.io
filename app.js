/**
 * StudyOS 个人高考学习作战系统前端逻辑
 * 与本地 Python 服务 (/api/data) 实时同步，零外部依赖。
 */

const EBBINGHAUS_DAYS = [1, 2, 4, 7, 15, 30];
const SUBJECT_META = {
  physics:   { name: '物理', color: '#f97316' },
  math:      { name: '数学', color: '#8b5cf6' },
  english:   { name: '英语', color: '#3b82f6' },
  chemistry: { name: '化学', color: '#10b981' },
  biology:   { name: '生物', color: '#06b6d4' },
  chinese:   { name: '语文', color: '#ec4899' }
};

const RECITE_MODEL_IDS = new Set(['mod_vocab_chem_abcd', 'mod_english_300']);

let store = null;
let currentView = 'dashboard';
let reviewSubTab = 'due';      // 'due' | 'all'
let mistakeFilterSubject = 'all';
let topicOnly=false;
let mistakeSearchQuery = '';
let modelFilterSubject = 'all';
let activeModelId = '';
let revealedReviewIds = new Set();

// 背诵与刷卡中心状态
let fcMode = 'abcd';           // 'abcd' | 'vocab300' | 'drill' | 'cheat'
let fcSubject = 'all';         // 'all' | 'physics' | 'chemistry' | 'math' | 'biology'
let fcScope = 'all';           // 'all' | 'unmastered' | 'missed' | 'known'
let fcSearch = '';
let fcMaskAll = false;
let fcUnmaskedIds = new Set();
let fcQueue = [];
let fcIndex = 0;
let fcRevealed = false;
let fcClozeChecked = false;
let fcSessionPassed = 0;
let fcSessionMissed = 0;

// 专注计时器状态
let timerTotalSec = 20 * 60;
let timerLeftSec = 20 * 60;
let timerRunning = false;
let timerInterval = null;

function todayStr() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function addDays(dateStr, days) {
  const d = new Date(dateStr + 'T00:00:00');
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function daysBetween(fromStr, toStr) {
  const a = new Date(fromStr + 'T00:00:00');
  const b = new Date(toStr + 'T00:00:00');
  return Math.round((b - a) / (1000 * 60 * 60 * 24));
}

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.remove('show'), 2200);
}

const OFFLINE_STORE_KEY = 'studyos_offline_store_v1';
const CLOUD_DOC_STORAGE = 'studyos_cloud_doc_v2';
const CLOUD_BASE = 'https://brewpage.app';
const CLOUD_OWNER_TOKEN = '';
const CLOUD_NS = '';
const CLOUD_TAG = 'sanyue-sync-v2';
const CLOUD_POLL_MS = 60000;
const CLOUD_RENEW_AFTER_MS = 20 * 24 * 60 * 60 * 1000;
let isOfflineMode = false;
let cloudSyncing = false;
let appInitialized = false;
let cloudDoc = null;
let cloudLastStatus = '';

function nowStamp() {
  const d = new Date();
  const p2 = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`;
}

function getCloudKey() {
  return null;
}

function setCloudKey() {}

function setSyncText(txt) {
  cloudLastStatus = txt;
  const el = document.getElementById('syncText');
  if (el) el.textContent = txt;
}

function readCloudDocCache() {
  try {
    const raw = localStorage.getItem(CLOUD_DOC_STORAGE);
    if (!raw) return null;
    const d = JSON.parse(raw);
    if (d && d.id && d.ns) return d;
  } catch (_) {}
  return null;
}

function cacheCloudDoc(doc) {
  try {
    if (doc) localStorage.setItem(CLOUD_DOC_STORAGE, JSON.stringify(doc));
    else localStorage.removeItem(CLOUD_DOC_STORAGE);
  } catch (_) {}
}

async function cloudRequest(path, options = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12000);
  try {
    const headers = { Accept: 'application/json' };
    if (options.body !== undefined) headers['Content-Type'] = 'application/json';
    if (options.owner !== false) headers['X-Owner-Token'] = CLOUD_OWNER_TOKEN;
    const res = await fetch(CLOUD_BASE + path, {
      method: options.method || 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: ctrl.signal,
      cache: 'no-store'
    });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (_) {}
    if (!res.ok) {
      const err = new Error((data && (data.message || data.error)) || `HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return data;
  } catch (err) {
    if (err && err.name === 'AbortError') {
      const e = new Error('云端连接超时');
      e.status = 0;
      throw e;
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function cloudListDocs() {
  const out = await cloudRequest(`/api/json?ns=${encodeURIComponent(CLOUD_NS)}`, { method: 'GET' });
  return Array.isArray(out) ? out : [];
}

function parseCloudContent(raw) {
  let c = raw;
  if (typeof c === 'string') {
    try { c = JSON.parse(c); } catch (_) { return null; }
  }
  if (!c || typeof c !== 'object') return null;
  if (!c.meta || c.meta.tag !== CLOUD_TAG || typeof c.data !== 'string') return null;
  return c;
}

async function cloudResolveDoc(force = false) {
  if (!force) {
    if (cloudDoc) return cloudDoc;
    const cached = readCloudDocCache();
    if (cached) { cloudDoc = cached; return cached; }
  }
  const list = await cloudListDocs();
  const candidates = [];
  for (const d of list) {
    const c = parseCloudContent(d && d.content);
    if (c) candidates.push({ id: d.id, ns: CLOUD_NS, createdAt: d.createdAt || '', expiresAt: c.meta.expiresAt || '' });
  }
  candidates.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  if (candidates.length) {
    cloudDoc = candidates[0];
    cacheCloudDoc(cloudDoc);
    return cloudDoc;
  }
  cloudDoc = null;
  cacheCloudDoc(null);
  return null;
}

function bytesToBase64(bytes) {
  let bin = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
  }
  return btoa(bin);
}

function base64ToBytes(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

async function gzipToBase64(text) {
  if (typeof CompressionStream === 'undefined') throw new Error('当前浏览器版本太旧，需要更新系统');
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  const buf = await new Response(stream).arrayBuffer();
  return bytesToBase64(new Uint8Array(buf));
}

async function gunzipFromBase64(b64) {
  if (typeof DecompressionStream === 'undefined') throw new Error('当前浏览器版本太旧，需要更新系统');
  const stream = new Blob([base64ToBytes(b64)]).stream().pipeThrough(new DecompressionStream('gzip'));
  return await new Response(stream).text();
}

async function cloudFetchData(doc = cloudDoc) {
  if (!doc) return null;
  const d = await cloudRequest(`/api/json/${encodeURIComponent(doc.ns)}/${encodeURIComponent(doc.id)}`, { method: 'GET', owner: false });
  const c = parseCloudContent(d);
  if (!c) throw new Error('云端数据格式不对');
  const json = await gunzipFromBase64(c.data);
  const obj = JSON.parse(json);
  if (!obj || !obj.profile || !obj.subjects) throw new Error('云端数据不完整');
  return obj;
}

async function cloudCreateDoc() {
  if (!store) return null;
  const b64 = await gzipToBase64(JSON.stringify(store));
  const payload = { meta: { tag: CLOUD_TAG, v: 2, updatedAt: store.updatedAt || nowStamp() }, data: b64 };
  const out = await cloudRequest('/api/json?ttl=30', { method: 'POST', body: payload });
  if (!out || !out.id) throw new Error('云端创建失败');
  cloudDoc = { id: out.id, ns: out.namespace || CLOUD_NS, createdAt: out.createdAt || '', expiresAt: out.expiresAt || '' };
  cacheCloudDoc(cloudDoc);
  return cloudDoc;
}

async function cloudPush() {
  if (!store) return false;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      let doc = cloudDoc || await cloudResolveDoc(false);
      if (!doc) doc = await cloudCreateDoc();
      if (!doc) throw new Error('云端没有可用文档');
      const b64 = await gzipToBase64(JSON.stringify(store));
      const payload = { meta: { tag: CLOUD_TAG, v: 2, updatedAt: store.updatedAt || nowStamp(), expiresAt: doc.expiresAt || '' }, data: b64 };
      await cloudRequest(`/api/json/${encodeURIComponent(doc.ns)}/${encodeURIComponent(doc.id)}`, { method: 'PUT', body: payload });
      setSyncText(`已同步 ${String(store.updatedAt || '').slice(11, 16)}`);
      return true;
    } catch (err) {
      if (err && err.status === 404 && attempt === 0) {
        cloudDoc = null;
        cacheCloudDoc(null);
        continue;
      }
      setSyncText('云端暂不可用 · 已存本机');
      return false;
    }
  }
  return false;
}

function applyRemoteStore(remote, statusText) {
  store = remote;
  try { localStorage.setItem(OFFLINE_STORE_KEY, JSON.stringify(store)); } catch (_) {}
  if (!activeModelId && store.models && store.models.length > 0) {
    activeModelId = store.models[0].id;
  }
  if (!isOfflineMode) {
    fetch('/api/data', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(store)
    }).catch(() => {});
  }
  if (appInitialized) renderCurrentView();
  if (statusText) setSyncText(statusText);
}

function cloudShouldRenew(doc) {
  if (!doc) return false;
  const now = Date.now();
  const exp = Date.parse(doc.expiresAt || '');
  if (exp && exp - now < 8 * 24 * 60 * 60 * 1000) return true;
  const created = Date.parse(doc.createdAt || '');
  return !!created && now - created > CLOUD_RENEW_AFTER_MS;
}

async function cloudRenew() {
  const old = cloudDoc;
  if (!old) return;
  try {
    const created = await cloudCreateDoc();
    if (!created) return;
    if (old.id && old.id !== created.id) {
      await cloudRequest(`/api/json/${encodeURIComponent(old.ns)}/${encodeURIComponent(old.id)}`, { method: 'DELETE' }).catch(() => {});
    }
    setSyncText('已自动续期 · 继续同步');
  } catch (_) {}
}

async function cloudSyncNow(initial = false) {
  if (!getCloudKey() || !store || cloudSyncing) return;
  cloudSyncing = true;
  try {
    let doc = await cloudResolveDoc(false);
    if (!doc) {
      await cloudCreateDoc();
      setSyncText('已开启自动云同步');
      return;
    }
    let remote;
    try {
      remote = await cloudFetchData(doc);
    } catch (err) {
      if (err && err.status === 404) {
        cloudDoc = null;
        cacheCloudDoc(null);
        doc = await cloudResolveDoc(true);
        if (!doc) {
          await cloudCreateDoc();
          setSyncText('已开启自动云同步');
          return;
        }
        remote = await cloudFetchData(doc);
      } else {
        throw err;
      }
    }
    const localTime = String(store.updatedAt || '');
    const remoteTime = String(remote.updatedAt || '');
    if (remoteTime > localTime) {
      applyRemoteStore(remote, `已从云端更新 ${remoteTime.slice(11, 16)}`);
      const status = document.getElementById('cloudSyncStatus');
      if (status) status.textContent = '已从云端拉取最新数据';
    } else if (localTime > remoteTime) {
      await cloudPush();
    } else {
      setSyncText(`云端已是最新 ${localTime.slice(11, 16)}`);
    }
    if (cloudDoc && cloudShouldRenew(cloudDoc)) await cloudRenew();
  } catch (err) {
    setSyncText('云端暂不可用 · 本地照常使用');
  } finally {
    cloudSyncing = false;
  }
}

window.openCloudSyncModal = async function() {};

window.createCloudSyncKey = async function() {
  await cloudSyncNow(true);
};

window.connectCloudSync = async function() {
  await cloudSyncNow(true);
};

window.disconnectCloudSync = function() {
  setSyncText('自动云同步已开启');
  showToast('自动同步已开启');
};

window.copyCloudKey = function() {
  showToast('已内置自动同步，不用复制同步码');
};

function isLocalServerHost() {
  const h = location.hostname || '';
  return h === '127.0.0.1' || h === 'localhost' || h.startsWith('192.168.') || h.startsWith('10.');
}

async function loadData() {
  // 阶段一：0 毫秒极速首屏 —— 优先直接读本机缓存立刻渲染，绝不死等网络！
  const cachedRaw = localStorage.getItem(OFFLINE_STORE_KEY);
  if (cachedRaw) {
    try {
      store = JSON.parse(cachedRaw);
      isOfflineMode = !isLocalServerHost();
      setSyncText('秒开就绪 · 后台同步云端中...');
      return;
    } catch (_) {}
  }

  // 首次无缓存时，优先读同域极速静态 JSON（或本地 /api/data），不阻塞等跨国云端
  if (isLocalServerHost()) {
    try {
      const res = await fetch('/api/data', { cache: 'no-store' });
      if (res.ok) {
        store = await res.json();
        isOfflineMode = false;
        try { localStorage.setItem(OFFLINE_STORE_KEY, JSON.stringify(store)); } catch (_) {}
        setSyncText('本地已同步 · 后台检查云端...');
        return;
      }
    } catch (_) {}
  }

  isOfflineMode = true;
  const resStatic = await fetch('/data/study_data.json', { cache: 'no-store' });
  if (!resStatic.ok) throw new Error('加载数据失败');
  store = await resStatic.json();
  try { localStorage.setItem(OFFLINE_STORE_KEY, JSON.stringify(store)); } catch (_) {}
  setSyncText('已秒开 · 后台同步云端中...');
}

// 轻量化无感同步（绝不白屏、绝不清缓存重载，只局部拉最新云端数据并即时重绘）
// 点状态胶囊即可瞬时无感同步（不重载页面、不卡转圈，最多 4 秒自动收口）
window.forceRefreshApp = async function(hard) {
  const pill = document.getElementById('btnManualRefresh');
  const sideBtn = document.getElementById('sidebarSyncBtn');
  if (pill) pill.textContent = '更新中...';
  if (sideBtn) sideBtn.textContent = '更新中...';
  const ok = await syncDataInBackground(true);
  if (hard) {
    try {
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map(k => caches.delete(k)));
      }
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map(r => r.unregister().catch(() => {})));
      }
    } catch (_) {}
    const u = new URL(window.location.href);
    u.searchParams.set('_r', String(Date.now()));
    window.location.replace(u.toString());
    return;
  }
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.getRegistrations()
      .then(regs => regs.forEach(r => r.update().catch(() => {})))
      .catch(() => {});
  }
  if (pill && ok) pill.textContent = '已最新';
  setTimeout(() => {
    const p = document.getElementById('btnManualRefresh');
    if (p && p.textContent === '已最新') p.textContent = '已同步';
    if (sideBtn) sideBtn.textContent = '刷新同步';
  }, 1500);
};

// iPhone 准原生版本检测：每次打开/切回前台自动比对云端 version.json，有新版弹窗一键升级
const APP_CLIENT_VERSION = 'v43';
window.APP_CLIENT_VERSION = APP_CLIENT_VERSION;
async function checkAppVersionUpdate() {
  try {
    const res = await fetch('/version.json?_t=' + Date.now(), { cache: 'no-store' });
    if (!res.ok) return;
    const remote = await res.json();
    if (!remote || !remote.version || remote.version === APP_CLIENT_VERSION) {
      try { sessionStorage.removeItem('studyos_updating_to'); } catch (_) {}
      return;
    }
    try {
      const tried = sessionStorage.getItem('studyos_updating_to');
      if (tried === remote.version) {
        showToast('新版 ' + remote.version + ' 云端正在生效，1 分钟后刷新即可');
        return;
      }
    } catch (_) {}
    if (document.getElementById('studyosUpdateBanner')) return;
    const bar = document.createElement('div');
    bar.id = 'studyosUpdateBanner';
    bar.style.cssText = 'position:fixed;top:max(10px,env(safe-area-inset-top));left:50%;transform:translateX(-50%);z-index:10000;background:var(--primary);color:#fff;padding:10px 14px;border-radius:10px;box-shadow:var(--shadow-float);display:flex;align-items:center;gap:10px;font-size:13px;font-weight:500;max-width:92vw;';
    bar.innerHTML = '<span>发现新版本 ' + remote.version + '</span><button id="studyosUpdateNowBtn" style="background:#fff;color:var(--primary);border:none;border-radius:6px;padding:4px 10px;font-size:12px;font-weight:600;cursor:pointer;">立即更新</button><button id="studyosUpdateCloseBtn" style="background:transparent;color:rgba(255,255,255,0.85);border:none;font-size:16px;line-height:1;cursor:pointer;padding:0 2px;">×</button>';
    document.body.appendChild(bar);
    document.getElementById('studyosUpdateNowBtn').onclick = () => {
      try { sessionStorage.setItem('studyos_updating_to', remote.version); } catch (_) {}
      window.forceRefreshApp(true);
    };
    document.getElementById('studyosUpdateCloseBtn').onclick = () => bar.remove();
  } catch (_) {}
}
window.addEventListener('load', () => {
  const sideBtn = document.getElementById('sidebarSyncBtn');
  if (sideBtn) sideBtn.textContent = '刷新同步 (' + APP_CLIENT_VERSION + ')';
  setTimeout(checkAppVersionUpdate, 1200);
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') checkAppVersionUpdate();
});

// 全自动无感同步：切回 App 立刻同步 + 前台每 35 秒静默同步一次，平时完全不用手动点
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && appInitialized) {
    syncDataInBackground(false);
  }
});
window.addEventListener('focus', () => {
  if (appInitialized) syncDataInBackground(false);
});
setInterval(() => {
  if (document.visibilityState === 'visible' && appInitialized) {
    syncDataInBackground(false);
  }
}, 35000);

const DEFAULT_SUBJ_REVIEW_LIMITS = {
  physics: 1,
  math: 2,
  english: 2,
  chemistry: 2,
  biology: 1,
  chinese: 0
};
let reviewPickedChoice = {};     // { mistakeId: 'A' | 'B' | 'C' | 'D' }
let reviewHintShown = new Set(); // 非选择题先看避坑提示
let reviewModelExpanded = new Set(); // 原地展开本题配图/交互模型
let editingMistakeImages = [];   // 弹窗中已上传的原题图片列表
let activeClozeIdx = 0;

window.openImgLightbox = function(url) {
  const lb = document.getElementById('imgLightbox');
  const pic = document.getElementById('imgLightboxPic');
  if (lb && pic) {
    pic.src = url;
    lb.classList.add('open');
  }
};

window.closeImgLightbox = function() {
  const lb = document.getElementById('imgLightbox');
  if (lb) lb.classList.remove('open');
};

function renderMistakeImagesHtml(images) {
  if (!Array.isArray(images) || images.length === 0) return '';
  return `
    <div class="mistake-img-grid">
      ${images.map(url => `
        <div class="mistake-img-wrap">
          <img class="mistake-img-thumb" src="${esc(url)}" alt="原题图" onclick="openImgLightbox('${esc(url)}')" />
        </div>
      `).join('')}
    </div>
  `;
}

function renderEditImagePreviews() {
  const box = document.getElementById('fImagePreviewList');
  if (!box) return;
  box.innerHTML = editingMistakeImages.map((url, idx) => `
    <div class="mistake-img-wrap">
      <img class="mistake-img-thumb" style="max-height:110px;" src="${esc(url)}" onclick="openImgLightbox('${esc(url)}')" />
      <button type="button" class="mistake-img-del" onclick="removeEditImage(${idx})">×</button>
    </div>
  `).join('');
}

window.removeEditImage = function(idx) {
  editingMistakeImages.splice(idx, 1);
  renderEditImagePreviews();
};

async function uploadImageFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = async () => {
      if (isOfflineMode) {
        resolve(reader.result);
        return;
      }
      try {
        const res = await fetch('/api/upload-image', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ dataUrl: reader.result })
        });
        const out = await res.json();
        if (out.ok && out.url) resolve(out.url);
        else resolve(reader.result);
      } catch (e) {
        resolve(reader.result);
      }
    };
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.readAsDataURL(file);
  });
}

window.toggleReviewModelInline = function(mistakeId) {
  if (reviewModelExpanded.has(mistakeId)) reviewModelExpanded.delete(mistakeId);
  else reviewModelExpanded.add(mistakeId);
  renderReview();
};

function getSubjectReviewLimits() {
  try {
    const raw = JSON.parse(localStorage.getItem('studyos_subj_review_limits') || '{}');
    return { ...DEFAULT_SUBJ_REVIEW_LIMITS, ...raw };
  } catch (e) {
    return { ...DEFAULT_SUBJ_REVIEW_LIMITS };
  }
}

window.adjustSubjectReviewLimit = function(subj, delta) {
  const limits = getSubjectReviewLimits();
  const next = Math.max(0, Math.min(20, (Number(limits[subj]) || 0) + delta));
  limits[subj] = next;
  localStorage.setItem('studyos_subj_review_limits', JSON.stringify(limits));
  renderCurrentView();
  renderSidebarBadges();
  const sm = SUBJECT_META[subj] || { name: subj };
  showToast(`${sm.name}每日复习定额已设为 ${next} 道（绝不堆积）`);
};

function getTodayReviewedCountBySubject() {
  const today = todayStr();
  const counts = {};
  (store.mistakes || []).forEach(m => {
    if (Array.isArray(m.history) && m.history.some(h => h.date === today)) {
      counts[m.subject] = (counts[m.subject] || 0) + 1;
    }
  });
  return counts;
}

function getAllDueMistakesPool() {
  const today = todayStr();
  return (store.mistakes || []).filter(m => m.status !== 'mastered' && m.nextReviewDate <= today);
}

function getDueMistakes() {
  const limits = getSubjectReviewLimits();
  const doneBySubj = getTodayReviewedCountBySubject();
  const pool = getAllDueMistakesPool().sort((a,b)=>reviewWeight(b)-reviewWeight(a)||a.nextReviewDate.localeCompare(b.nextReviewDate));
  const picked = [];
  const usedBySubj = {};

  for (const m of pool) {
    const subj = m.subject;
    const limit = Number(limits[subj] ?? 2);
    const done = doneBySubj[subj] || 0;
    const used = usedBySubj[subj] || 0;
    if (done + used < limit) {
      picked.push(m);
      usedBySubj[subj] = used + 1;
    }
  }
  return picked;
}

// 解析错题中的 A/B/C/D 选项及正确答案，用于遗忘曲线带选项交互自测
function parseMistakeOptions(question, solution) {
  const q = String(question || '');
  const mA = q.match(/(?:^|\s)A[\.．、]\s*([\s\S]*?)(?=\s+B[\.．、]\s*)/);
  const mB = q.match(/(?:^|\s)B[\.．、]\s*([\s\S]*?)(?=\s+C[\.．、]\s*)/);
  const mC = q.match(/(?:^|\s)C[\.．、]\s*([\s\S]*?)(?=\s+D[\.．、]\s*)/);
  const mD = q.match(/(?:^|\s)D[\.．、]\s*([^\n（(]+)/);
  if (!mA || !mB || !mC || !mD) return null;

  const sol = String(solution || '');
  let correct = '';
  const ansMatch = sol.match(/(?:选|答案(?:选|为|是)?|正确答案[：:\s]*)([ABCD])|([ABCD])\s*(?:对|错（正确答案|不合理（正确答案)/);
  if (ansMatch) correct = ansMatch[1] || ansMatch[2] || '';

  return {
    options: [
      { key: 'A', text: mA[1].trim() },
      { key: 'B', text: mB[1].trim() },
      { key: 'C', text: mC[1].trim() },
      { key: 'D', text: mD[1].trim() }
    ],
    correct
  };
}

window.pickReviewOption = function(mistakeId, key) {
  reviewPickedChoice[mistakeId] = key;
  revealedReviewIds.add(mistakeId);
  renderReview();
};

window.toggleReviewHint = function(mistakeId) {
  reviewHintShown.add(mistakeId);
  renderReview();
};

function getLatestTotalScore() {
  if (store.examScores && store.examScores.length > 0) {
    return store.examScores[store.examScores.length - 1].total;
  }
  return store.subjects.reduce((acc, s) => acc + (s.current || 0), 0);
}

function getTodayLog() {
  const today = todayStr();
  if (!store.dailyLogs) store.dailyLogs = {};
  if (!store.dailyLogs[today]) {
    store.dailyLogs[today] = { mode: 'normal', completed: [], note: '' };
  }
  return store.dailyLogs[today];
}

// 视图切换
window.switchView = function(view) {
  if (view === 'review' && currentView === 'dashboard') reviewSubTab='due';
  if (view === 'mistakes') {
    reviewSubTab = 'all';
    view = 'review';
  }
  currentView = view;
  document.querySelectorAll('.nav-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.view === view);
  });
  document.querySelectorAll('.mobile-tab-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.view === view);
  });
  document.querySelectorAll('.view-section').forEach(sec => {
    sec.classList.toggle('hidden', sec.id !== `view-${view}`);
  });
  const floatNext = document.getElementById('fcFloatingNextBtn');
  if (floatNext && view !== 'flashcards') floatNext.classList.add('hidden');
  window.scrollTo({ top: 0, behavior: 'instant' });
  renderCurrentView();
};

const DASH_PAGES = ['tasks', 'overview', 'tools'];
let currentDashPage = 'tasks';

window.switchDashPage = function(page) {
  if (!DASH_PAGES.includes(page)) return;
  currentDashPage = page;
  document.querySelectorAll('.dash-mtab').forEach(b => {
    b.classList.toggle('active', b.dataset.dp === page);
  });
  document.querySelectorAll('.dash-block').forEach(el => {
    el.classList.toggle('dash-active', el.dataset.dashPage === page);
  });
  const idx = DASH_PAGES.indexOf(page);
  const label = document.getElementById('dashPagerLabel');
  if (label) label.textContent = `第 ${idx + 1} / ${DASH_PAGES.length} 页`;
  window.scrollTo({ top: 0, behavior: 'smooth' });
};

window.stepDashPage = function(delta) {
  const idx = (DASH_PAGES.indexOf(currentDashPage) + delta + DASH_PAGES.length) % DASH_PAGES.length;
  switchDashPage(DASH_PAGES[idx]);
};

window.switchReviewSubTab = function(tab) {
  reviewSubTab = tab;
  renderReview();
};

let selectedTaskWeekday = null; // null 表示默认跟随今天星期几，也可手动切 1~6,0

function getEffectiveWeekday() {
  if (selectedTaskWeekday !== null) return selectedTaskWeekday;
  const today = todayStr();
  return new Date(today + 'T00:00:00').getDay();
}

window.selectTaskWeekday = function(wd) {
  selectedTaskWeekday = wd;
  renderDashboard();
  renderSidebarBadges();
};

function getActiveDailyTasks(log) {
  if (log.mode === 'fallback') {
    return (store.dailyTaskTemplates && store.dailyTaskTemplates.fallback) || [];
  }
  const wd = String(getEffectiveWeekday());
  const byWd = store.dailyTaskTemplates && store.dailyTaskTemplates.byWeekday;
  if (byWd && Array.isArray(byWd[wd]) && byWd[wd].length > 0) {
    return byWd[wd];
  }
  return (store.dailyTaskTemplates && store.dailyTaskTemplates.normal) || [];
}

function renderSidebarBadges() {
  const today = todayStr();
  const daysLeft = Math.max(0, daysBetween(today, store.profile.examDate));
  document.getElementById('navCountdown').textContent = `${daysLeft} 天`;

  const log = getTodayLog();
  const tasks = getActiveDailyTasks(log);
  const doneCount = tasks.filter(t => log.completed.includes(t.id)).length;
  document.getElementById('badgeDaily').textContent = `${doneCount}/${tasks.length}`;

  const bm = document.getElementById('badgeMistakes');
  if (bm) bm.textContent = (store.mistakes || []).length;
  const pureModelsCount = (store.models || []).filter(m => !RECITE_MODEL_IDS.has(m.id)).length;
  document.getElementById('badgeModels').textContent = pureModelsCount;

  const dueCount = getDueMistakes().length;
  const dueBadge = document.getElementById('badgeDue');
  dueBadge.textContent = dueCount;
  dueBadge.classList.toggle('alert', dueCount > 0);

  const cards = store.flashcards || [];
  const knownCards = cards.filter(c => c.status === 'known').length;
  const missedCards = cards.filter(c => c.status === 'missed').length;
  const badgeCards = document.getElementById('badgeCards');
  if (badgeCards) {
    badgeCards.textContent = missedCards > 0 ? `叉${missedCards}` : `${knownCards}/${cards.length}`;
    badgeCards.classList.toggle('alert', missedCards > 0);
  }

  document.getElementById('badgeScore').textContent = getLatestTotalScore();
}

function renderCurrentView() {
  renderSidebarBadges();
  if (currentView === 'dashboard') renderDashboard();
  else if (currentView === 'models') renderModels();
  else if (currentView === 'review') renderReview();
  else if (currentView === 'flashcards') renderFlashcards();
  else if (currentView === 'progress') renderProgress();
}

// ======================== 1. 今日作战台 ========================
function renderDashboard() {
  const today = todayStr();
  const dObj = new Date(today + 'T00:00:00');
  const weekNames = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const realWd = dObj.getDay();
  const wd = getEffectiveWeekday();
  const daysLeft = Math.max(0, daysBetween(today, store.profile.examDate));
  const dayIndex = Math.max(1, daysBetween(store.profile.planStartDate, today) + 1);
  const weekNum = Math.ceil(dayIndex / 7);

  document.getElementById('dashGreeting').textContent = `今日作战台 · ${today}（${weekNames[realWd]}）`;
  document.getElementById('dashSub').textContent = `192 天计划第 ${dayIndex} 天（W${weekNum}）｜当前执行：${weekNames[wd]}专属计划（可随时切换周一~周日）`;

  const sched = store.profile.weeklySchedule[String(wd)] || { tutor: '今日自主复习', special: '' };
  document.getElementById('heroStage').textContent = store.profile.currentStage;
  document.getElementById('heroTutor').textContent = `${weekNames[wd]}核心安排：${sched.tutor}`;
  document.getElementById('heroSpecial').textContent = sched.special;
  document.getElementById('heroDays').textContent = `${daysLeft} 天`;

  const totalScore = getLatestTotalScore();
  const target = store.profile.targetTotal || 500;
  const base = store.profile.baselineTotal || 290;
  const scorePct = Math.max(4, Math.min(100, Math.round(((totalScore - base) / (target - base)) * 100)));
  document.getElementById('statScore').textContent = `${totalScore} / ${target}`;
  document.getElementById('statScoreBar').style.width = `${scorePct}%`;

  const due = getDueMistakes();
  document.getElementById('statDue').textContent = `${due.length} 道`;
  document.getElementById('statDue').style.color = due.length > 0 ? 'var(--danger)' : 'var(--success)';

  const log = getTodayLog();
  const tasks = getActiveDailyTasks(log);
  const doneCount = tasks.filter(t => log.completed.includes(t.id)).length;
  const pct = tasks.length ? Math.round((doneCount / tasks.length) * 100) : 0;
  document.getElementById('statDaily').textContent = `${pct}%`;
  document.getElementById('statDailySub').textContent = `${doneCount} / ${tasks.length} 项已完成`;
  document.getElementById('statModels').textContent = `${(store.models || []).length} 个`;

  // 渲染周一~周日任务切换胶囊条
  const wdBar = document.getElementById('weekdayTaskBar');
  if (wdBar) {
    const order = [1, 2, 3, 4, 5, 6, 0];
    wdBar.style.display = log.mode === 'fallback' ? 'none' : 'flex';
    wdBar.innerHTML = order.map(d => {
      const isToday = d === realWd;
      const active = d === wd;
      return `<button class="pill ${active ? 'active' : ''}" style="padding:4px 10px; font-size:12px;" onclick="selectTaskWeekday(${d})">${weekNames[d]}${isToday ? '·今' : ''}</button>`;
    }).join('');
  }

  // 模式按钮高亮
  document.getElementById('btnModeNormal').className = `btn btn-sm ${log.mode === 'normal' ? 'btn-primary' : ''}`;
  document.getElementById('btnModeFallback').className = `btn btn-sm ${log.mode === 'fallback' ? 'btn-primary' : ''}`;

  // 分组渲染任务
  const grouped = {};
  tasks.forEach(t => {
    if (!grouped[t.period]) grouped[t.period] = [];
    grouped[t.period].push(t);
  });

  Retest.home(); focusHome(tasks,log);
  dashboardPlus();
  el('dueInfo').textContent=`全部到期 ${getAllDueMistakesPool().length} 道 · 按科限量`;
  el('statModels').textContent=`${store.models.filter(m=>!RECITE_MODEL_IDS.has(m.id)).length} 个`;
  el('modelInfo').textContent=`另有 ${store.models.filter(m=>RECITE_MODEL_IDS.has(m.id)).length} 个背诵工具`;
  el('duePreview').textContent=due.length>4?'今日复习 · 前 4 / '+due.length+' 道':'今日复习';
  const listEl = document.getElementById('dailyTaskList');
  listEl.innerHTML = Object.entries(grouped).map(([period, items]) => `
    <div class="task-group-title">${esc(period)}</div>
    ${items.map(t => {
      const checked = log.completed.includes(t.id);
      return `
        <label class="task-item ${checked ? 'done' : ''}">
          <input type="checkbox" data-task-id="${esc(t.id)}" ${checked ? 'checked' : ''} />
          <div style="flex:1;">
            <div class="task-text">${esc(t.title)}</div>
          </div>
          <span class="badge">${esc(t.subject)}</span>
        </label>
      `;
    }).join('')}
  `).join('');

  listEl.querySelectorAll('input[type="checkbox"]').forEach(chk => {
    chk.addEventListener('change', async () => {
      const id = chk.dataset.taskId;
      const idx = log.completed.indexOf(id);
      if (chk.checked && idx === -1) log.completed.push(id);
      if (!chk.checked && idx !== -1) log.completed.splice(idx, 1);
      renderDashboard();
      renderSidebarBadges();
      await saveData();
    });
  });

  const noteInput = document.getElementById('dailyNoteInput');
  if (document.activeElement !== noteInput) {
    noteInput.value = log.note || '';
  }

  // 今日必刷错题速览
  const dashDueEl = document.getElementById('dashDueList');
  if (due.length === 0) {
    dashDueEl.innerHTML = `<div style="color:var(--success); font-size:13px; padding:8px 0;">今天的定额复习已完成。</div>`;
  } else {
    dashDueEl.innerHTML = due.slice(0, 4).map(m => {
      const sm = SUBJECT_META[m.subject] || { name: m.subject, color: '#64748b' };
      return `
        <div class="chapter-row" data-review="${esc(m.id)}">
          <div style="display:flex; align-items:center; gap:8px; min-width:0;">
            <span class="tag" style="background:${sm.color}22; color:${sm.color}; flex-shrink:0;">${sm.name}</span>
            <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${esc(m.title)}</span>
          </div>
          <span style="font-size:11.5px; color:var(--danger); flex-shrink:0;">第${m.reviewStage + 1}轮</span>
        </div>
      `;
    }).join('');
  }
}

// ======================== 2. 智能错题本 ========================
function renderMistakes() {
  const pillsEl = document.getElementById('mistakeSubjectPills');
  const allSubjects = [{ id: 'all', name: '全部学科' }, ...Object.entries(SUBJECT_META).map(([id, m]) => ({ id, name: m.name }))];
  pillsEl.innerHTML = allSubjects.map(s => `
    <button class="pill ${mistakeFilterSubject === s.id ? 'active' : ''}" data-subj="${s.id}">${s.name}</button>
  `).join('');
  pillsEl.querySelectorAll('.pill').forEach(btn => {
    btn.addEventListener('click', () => {
      if(topicOnly){topicOnly=false;mistakeSearchQuery='';el('mistakeSearch').value='';}
      mistakeFilterSubject = btn.dataset.subj;
      renderMistakes();
    });
  });

  const q = mistakeSearchQuery.trim().toLowerCase();
  const filtered = (store.mistakes || []).filter(m => {
    if (mistakeFilterSubject !== 'all' && m.subject !== mistakeFilterSubject) return false;
    if(topicOnly)return m.status!=='mastered' && (m.chapter||'未分类').split('·')[0].trim()===mistakeSearchQuery;
    if (!q) return true;
    const blob = `${m.title} ${m.chapter} ${m.source} ${m.question} ${m.myMistake} ${m.pitfall}`.toLowerCase();
    return blob.includes(q);
  });

  const listEl = document.getElementById('mistakeList');
  if (filtered.length === 0) {
    listEl.innerHTML = `<div class="card is-span-full" style="text-align:center; color:var(--text-muted); padding:32px;">暂无匹配的错题，点击右上角“+ 录入新错题”或在 Antigravity 对话里发题照让我自动帮你入库！</div>`;
    return;
  }

  const today = todayStr();
  listEl.innerHTML = filtered.map(m => {
    const sm = SUBJECT_META[m.subject] || { name: m.subject, color: '#64748b' };
    const isDue = m.status !== 'mastered' && m.nextReviewDate <= today;
    const statusTag = m.status === 'mastered'
      ? `<span class="tag" style="background:var(--success-soft); color:var(--success);">已攻克</span>`
      : isDue
        ? `<span class="tag" style="background:var(--danger-soft); color:var(--danger);">今日到期 · 第${m.reviewStage + 1}轮</span>`
        : `<span class="tag" style="background:var(--primary-soft); color:var(--primary);">下次复习 ${esc(m.nextReviewDate)}</span>`;

    const modelBtn = m.modelId
      ? `<button class="btn btn-sm" onclick="openModelPreview('${esc(m.modelId)}')">打开交互模型</button>`
      : '';

    return `
      <div class="mistake-card" data-mid="${esc(m.id)}">
        <div class="mistake-head">
          <div>
            <div style="display:flex; flex-wrap:wrap; gap:6px; align-items:center; margin-bottom:5px;">
              <span class="tag" style="background:${sm.color}22; color:${sm.color};">${sm.name}</span>
              <span class="badge">${esc(m.chapter || '综合')}</span>
              ${statusTag}
              ${m.source ? `<span style="font-size:12px; color:var(--text-soft);">${esc(m.source)}</span>` : ''}
            </div>
            <div class="mistake-title">${esc(m.title)}</div>
          </div>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            ${Retest.button(m)}${practiceButton(m)}${modelBtn}
            <button class="btn btn-sm" onclick="openMistakeModal('${esc(m.id)}')">编辑</button>
            <button class="btn btn-danger btn-sm" onclick="deleteMistake('${esc(m.id)}')">删除</button>
          </div>
        </div>

        <div style="font-size:13px; color:var(--text-muted); margin-bottom:6px; white-space:pre-wrap;">${esc(m.question)}</div>
        ${renderMistakeImagesHtml(m.images)}${reviewFacts(m)}

        ${m.myMistake ? `<div class="callout callout-danger"><strong>我的真实错因：</strong>${esc(m.myMistake)}</div>` : ''}
        ${m.pitfall ? `<div class="callout callout-warning"><strong>避坑口诀：</strong>${esc(m.pitfall)}</div>` : ''}

        <details style="margin-top:9px;">
          <summary style="cursor:pointer; font-size:12.5px; color:var(--primary); font-weight:500;">展开规范解法与变式思考题</summary>
          <div class="callout callout-neutral" style="margin-top:6px;"><strong>规范解法：</strong>\n${esc(m.solution)}</div>
          ${m.variant ? `<div class="callout callout-neutral" style="margin-top:6px;">${esc(m.variant)}</div>` : ''}
        </details>
      </div>
    `;
  }).join('');
}

window.openMistakeModal = function(editId) {
  const selModel = document.getElementById('fModelId');
  selModel.innerHTML = `<option value="">不关联模型</option>` +
    (store.models || []).map(mod => `<option value="${esc(mod.id)}">${esc(mod.title)}</option>`).join('');

  if (editId) {
    const m = store.mistakes.find(x => x.id === editId);
    if (!m) return;
    document.getElementById('mistakeModalTitle').textContent = '编辑错题';
    document.getElementById('fMistakeId').value = m.id;
    document.getElementById('fSubject').value = m.subject;
    document.getElementById('fChapter').value = m.chapter || '';
    document.getElementById('fTitle').value = m.title || '';
    document.getElementById('fSource').value = m.source || '';
    document.getElementById('fQuestion').value = m.question || '';
    document.getElementById('fMistake').value = m.myMistake || '';
    document.getElementById('fSolution').value = m.solution || '';
    document.getElementById('fPitfall').value = m.pitfall || '';
    document.getElementById('fVariant').value = m.variant || '';
    selModel.value = m.modelId || '';
    editingMistakeImages = Array.isArray(m.images) ? [...m.images] : [];
  } else {
    document.getElementById('mistakeModalTitle').textContent = '录入新错题';
    document.getElementById('fMistakeId').value = '';
    ['fChapter', 'fTitle', 'fSource', 'fQuestion', 'fMistake', 'fSolution', 'fPitfall', 'fVariant'].forEach(id => {
      document.getElementById(id).value = '';
    });
    document.getElementById('fSubject').value = 'physics';
    selModel.value = '';
    editingMistakeImages = [];
  }
  renderEditImagePreviews();
  document.getElementById('mistakeModal').classList.add('open');
};

window.closeModal = function(id) {
  document.getElementById(id).classList.remove('open');
  if (id === 'modelPreviewModal') {
    document.getElementById('previewModelIframe').src = 'about:blank';
  }
};

window.deleteMistake = async function(id) {
  if (!confirm('确定删除这条错题记录吗？')) return;
  store.mistakes = store.mistakes.filter(m => m.id !== id);
  renderCurrentView();
  await saveData('已删除错题');
};

window.openModelPreview = function(modelId) {
  const mod = (store.models || []).find(x => x.id === modelId);
  if (!mod) return showToast('未找到关联模型');
  document.getElementById('previewModelTitle').textContent = mod.title;
  document.getElementById('previewModelLink').href = mod.url;
  const iframe = document.getElementById('previewModelIframe');
  iframe.src = mod.url;
  iframe.onload = () => syncIframeTheme(iframe);
  document.getElementById('modelPreviewModal').classList.add('open');
};

// ======================== 3. 交互模型实验室（原地向下展开，不跳回顶部） ========================
let modelInitialized = false;

window.toggleInlineModel = function(mid) {
  const opening = activeModelId !== mid;
  activeModelId = opening ? mid : '';
  renderModels();
  if (opening) {
    requestAnimationFrame(() => {
      const card = document.querySelector(`.model-card[data-mid="${CSS.escape(mid)}"]`);
      if (card) card.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }
};

window.reloadInlineModel = function(e, mid) {
  e.stopPropagation();
  const iframe = document.getElementById(`inlineModelIframe_${mid}`);
  if (iframe) iframe.src = iframe.src;
};

function renderModels() {
  const pillsEl = document.getElementById('modelFilterPills');
  const filters = [
    { id: 'all', name: '全部模型' },
    { id: 'physics', name: '物理' },
    { id: 'math', name: '数学' }
  ];
  if (modelFilterSubject === 'english') modelFilterSubject = 'all';
  pillsEl.innerHTML = filters.map(f => `
    <button class="pill ${modelFilterSubject === f.id ? 'active' : ''}" data-mf="${f.id}">${f.name}</button>
  `).join('');
  pillsEl.querySelectorAll('.pill').forEach(b => {
    b.addEventListener('click', () => {
      modelFilterSubject = b.dataset.mf;
      renderModels();
    });
  });

  const pureModels = (store.models || []).filter(m => !RECITE_MODEL_IDS.has(m.id));
  const list = pureModels.filter(m => modelFilterSubject === 'all' || m.subject === modelFilterSubject);

  // 首次进入默认展开第一个模型，之后完全由用户原地点击展开/收起
  if (!modelInitialized && list.length > 0 && !activeModelId) {
    activeModelId = list[0].id;
    modelInitialized = true;
  }

  const grid = document.getElementById('modelCardGrid');
  grid.innerHTML = list.map(m => {
    const sm = SUBJECT_META[m.subject] || { name: m.subject, color: '#3b82f6' };
    const isOpen = m.id === activeModelId;
    return `
      <div class="model-card ${isOpen ? 'active' : ''}" data-mid="${esc(m.id)}" style="cursor:default;">
        <div onclick="toggleInlineModel('${esc(m.id)}')" style="cursor:pointer;">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px; gap:8px;">
            <div style="display:flex; align-items:center; gap:6px;">
              <span class="tag" style="background:${sm.color}22; color:${sm.color};">${sm.name}</span>
              <span style="font-size:11px; color:var(--text-soft);">${esc(m.createdAt || '')}</span>
            </div>
            <span class="btn btn-sm" style="padding:2px 9px; font-size:11.5px;">${isOpen ? '收起 ▲' : '展开模型 ▼'}</span>
          </div>
          <div style="font-weight:700; font-size:14.5px; margin-bottom:4px;">${esc(m.title)}</div>
          <div style="font-size:12px; color:var(--text-muted); margin-bottom:8px;">${esc(m.description)}</div>
          <div style="display:flex; flex-wrap:wrap; gap:4px;">
            ${(m.tags || []).map(t => `<span class="badge">${esc(t)}</span>`).join('')}
          </div>
        </div>
        ${isOpen ? `
          <div style="margin-top:12px; padding-top:10px; border-top:1px solid var(--border); animation: iosPageIn 0.28s cubic-bezier(0.32, 0.72, 0, 1) both;">
            <div style="display:flex; justify-content:flex-end; gap:8px; margin-bottom:8px;">
              <button class="btn btn-sm" onclick="reloadInlineModel(event, '${esc(m.id)}')">刷新模型</button>
              <a class="btn btn-primary btn-sm" href="${esc(m.url)}" target="_blank" style="text-decoration:none;" onclick="event.stopPropagation()">新窗口全屏 ↗</a>
            </div>
            <iframe id="inlineModelIframe_${esc(m.id)}" class="model-iframe" src="${esc(m.url)}" scrolling="no" onload="syncIframeTheme(this)" style="width:100%; min-height:520px; border:none; border-radius:12px; background:transparent; overflow:hidden;"></iframe>
          </div>
        ` : ''}
      </div>
    `;
  }).join('');
}

function syncIframeTheme(iframe) {
  const theme = document.documentElement.classList.contains('light') ? 'light' : 'dark';
  try {
    iframe.contentWindow.postMessage({ type: 'studyos-theme', theme }, '*');
  } catch (e) {}
  autoResizeIframe(iframe);
}

// 自动把 iframe 高度精确贴合内部真实内容，绝不滚雪球自增
function autoResizeIframe(iframe) {
  if (!iframe) return;
  const applyHeight = () => {
    try {
      const doc = iframe.contentDocument || (iframe.contentWindow && iframe.contentWindow.document);
      if (!doc || !doc.body) return;
      const contentEl = doc.body.firstElementChild;
      const rectH = contentEl ? Math.ceil(contentEl.getBoundingClientRect().height) : 0;
      const padBottom = 24;
      const targetH = Math.max(260, (rectH || doc.body.offsetHeight) + padBottom);
      const curH = parseInt(iframe.style.height || '0', 10);
      if (Math.abs(targetH - curH) > 6) {
        iframe.style.height = targetH + 'px';
      }
    } catch (e) {}
  };
  applyHeight();
  if (!iframe.dataset.resizeBound) {
    iframe.dataset.resizeBound = '1';
    setInterval(() => {
      if (iframe.offsetParent !== null) applyHeight();
    }, 500);
  }
}

// ======================== 4. 错题与遗忘曲线复习（二合一） ========================
function renderReview() {
  reviewStats();
  const tabDueBtn = document.getElementById('btnReviewTabDue');
  const tabAllBtn = document.getElementById('btnReviewTabAll');
  const panelDue = document.getElementById('reviewPanelDue');
  const panelAll = document.getElementById('reviewPanelAll');

  if (tabDueBtn && tabAllBtn) {
    tabDueBtn.className = `btn btn-sm ${reviewSubTab === 'due' ? 'btn-primary' : ''}`;
    tabDueBtn.style.border = reviewSubTab === 'due' ? '' : 'none';
    tabAllBtn.className = `btn btn-sm ${reviewSubTab === 'all' ? 'btn-primary' : ''}`;
    tabAllBtn.style.border = reviewSubTab === 'all' ? '' : 'none';
  }
  if (panelDue) panelDue.classList.toggle('hidden', reviewSubTab !== 'due');
  if (panelAll) panelAll.classList.toggle('hidden', reviewSubTab !== 'all');

  if (reviewSubTab === 'all') {
    renderMistakes();
    return;
  }

  const today = todayStr();
  const due = getDueMistakes();
  const upcoming = (store.mistakes || [])
    .filter(m => m.status !== 'mastered' && m.nextReviewDate > today)
    .sort((a, b) => a.nextReviewDate.localeCompare(b.nextReviewDate));
  const mastered = (store.mistakes || []).filter(m => m.status === 'mastered');

  const limits = getSubjectReviewLimits();
  const doneBySubj = getTodayReviewedCountBySubject();
  const totalPool = getAllDueMistakesPool().length;
  const totalLimit = Object.values(limits).reduce((a, b) => a + (Number(b) || 0), 0);
  const totalDone = Object.values(doneBySubj).reduce((a, b) => a + b, 0);

  const headingEl = document.getElementById('reviewDueHeading');
  const subjOrder = ['math', 'english', 'physics', 'chemistry', 'biology', 'chinese'];
  headingEl.innerHTML = `
    <div style="margin-bottom:8px;">今日分科定额复习（今日剩余 ${due.length} 道 · 全部到期 ${totalPool} 道）</div>
    <div class="subj-quota-bar">
      <span style="font-size:12px; color:var(--text-muted); font-weight:600;">每科每日上限：</span>
      ${subjOrder.map(sid => {
        const sm = SUBJECT_META[sid];
        const lim = Number(limits[sid] ?? 0);
        const dn = doneBySubj[sid] || 0;
        return `
          <div class="subj-quota-chip">
            <span style="color:${sm.color}; font-weight:700;">${sm.name}</span>
            <button class="quota-step-btn" onclick="adjustSubjectReviewLimit('${sid}', -1)">−</button>
            <strong style="min-width:18px; text-align:center;">${lim}</strong>
            <button class="quota-step-btn" onclick="adjustSubjectReviewLimit('${sid}', 1)">+</button>
            ${dn > 0 ? `<span style="font-size:11px; color:var(--success);">已做${dn}</span>` : ''}
          </div>
        `;
      }).join('')}
    </div>
  `;
  const dueBox = document.getElementById('reviewDueContainer');

  if (due.length === 0) {
    dueBox.innerHTML = `
      <div class="card is-span-full" style="text-align:center; padding:36px;">
        <div style="font-size:15px; font-weight:600; margin-bottom:4px;">${totalDone > 0 ? `今日各科定额已全部完成（已刷 ${totalDone} 道），可以安心收工` : '当前各科没有待复习错题'}</div>
        <div style="font-size:13px; color:var(--text-muted);">明天仍按分科限额安排复习${totalPool > 0 ? `（错题库里还有 ${totalPool} 道排队，可在上方调高某科今日数量）` : ''}。</div>
      </div>
    `;
  } else {
    dueBox.innerHTML = due.map(m => {
      const sm = SUBJECT_META[m.subject] || { name: m.subject, color: '#3b82f6' };
      const revealed = revealedReviewIds.has(m.id);
      const hintShown = reviewHintShown.has(m.id);
      const nextInterval = EBBINGHAUS_DAYS[Math.min(m.reviewStage + 1, EBBINGHAUS_DAYS.length - 1)];
      const parsedOpts = parseMistakeOptions(m.question, m.solution);
      const pickedKey = reviewPickedChoice[m.id] || '';
      const spanFull = (m.modelId && reviewModelExpanded.has(m.id)) ? 'is-span-full' : '';
      return `
        <div class="mistake-card ${spanFull}" data-mid="${esc(m.id)}">
          <div class="mistake-head">
            <div>
              <div style="display:flex; gap:6px; align-items:center; margin-bottom:5px;">
                <span class="tag" style="background:${sm.color}22; color:${sm.color};">${sm.name}</span>
                <span class="badge">${esc(m.chapter)}</span>
                <span class="tag" style="background:var(--danger-soft); color:var(--danger);">第 ${m.reviewStage + 1} / ${EBBINGHAUS_DAYS.length} 轮复习</span>
              </div>
              <div class="mistake-title">${esc(m.title)}</div>
            </div>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
              ${Retest.button(m)}${practiceButton(m)}${m.modelId ? `<button class="btn btn-sm" onclick="toggleReviewModelInline('${esc(m.id)}')">${reviewModelExpanded.has(m.id) ? '收起本题配图' : '展开本题配图/模型'}</button>` : ''}
              <button class="btn btn-sm" onclick="openMistakeModal('${esc(m.id)}')">补图 / 编辑</button>
            </div>
          </div>

          <div class="callout callout-neutral" style="margin-bottom:10px; white-space:pre-wrap;">${esc(m.question)}</div>
          ${renderMistakeImagesHtml(m.images)}${reviewFacts(m)}
          ${m.modelId && reviewModelExpanded.has(m.id) ? (() => {
            const mod = (store.models || []).find(x => x.id === m.modelId);
            return mod ? `<iframe src="${esc(mod.url)}" style="width:100%; height:440px; border:1px solid var(--border); border-radius:10px; margin-bottom:10px; background:var(--card);"></iframe>` : '';
          })() : ''}

          ${parsedOpts ? `
            <div class="rev-opts-grid">
              ${parsedOpts.options.map(o => {
                let cls = '';
                if (revealed && parsedOpts.correct) {
                  if (o.key === parsedOpts.correct) cls = 'ok';
                  else if (o.key === pickedKey) cls = 'bad';
                } else if (o.key === pickedKey) {
                  cls = 'ok';
                }
                return `
                  <button class="rev-opt-btn ${cls}" ${revealed ? 'disabled' : ''} onclick="pickReviewOption('${esc(m.id)}', '${o.key}')">
                    <span class="rev-opt-key">${o.key}</span>
                    <span>${esc(o.text)}</span>
                  </button>
                `;
              }).join('')}
            </div>
          ` : ''}

          ${!revealed ? `
            ${hintShown && m.pitfall ? `<div class="callout callout-warning" style="margin-bottom:10px;"><strong>思路提示：</strong>${esc(m.pitfall)}</div>` : ''}
            <div style="display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:10px; padding-top:4px;">
              <span style="font-size:12.5px; color:var(--text-muted);">${parsedOpts ? '直接点上面 A / B / C / D 选项自测，立刻判对错' : '先想一下关键起手式，卡壳可先点提示再揭晓'}</span>
              <div style="display:flex; gap:8px;">
                ${(!parsedOpts && m.pitfall && !hintShown) ? `<button class="btn btn-sm" onclick="toggleReviewHint('${esc(m.id)}')">先看一步提示</button>` : ''}
                <button class="btn btn-primary" onclick="revealReview('${esc(m.id)}')">揭晓解析与我的错因</button>
              </div>
            </div>
          ` : `
            ${pickedKey && parsedOpts && parsedOpts.correct ? `
              <div class="callout ${pickedKey === parsedOpts.correct ? 'callout-neutral' : 'callout-danger'}" style="margin-bottom:8px;">
                <strong>${pickedKey === parsedOpts.correct ? `你选了 ${pickedKey}，答对了` : `你选了 ${pickedKey}，正确答案是 ${parsedOpts.correct}`}</strong>
              </div>
            ` : ''}
            ${m.myMistake ? `<div class="callout callout-danger"><strong>上次错因：</strong>${esc(m.myMistake)}</div>` : ''}
            <div class="callout callout-neutral"><strong>规范解法：</strong>\n${esc(m.solution)}</div>
            ${m.pitfall ? `<div class="callout callout-warning"><strong>避坑口诀：</strong>${esc(m.pitfall)}</div>` : ''}
            ${m.variant ? `<div class="callout callout-neutral">${esc(m.variant)}</div>` : ''}
            <div style="display:flex; flex-wrap:wrap; justify-content:flex-end; gap:8px; margin-top:12px;">
              <button class="btn btn-danger" onclick="gradeReview('${esc(m.id)}', false)">又卡住了（明天重刷）</button>
              <button class="btn btn-success" onclick="gradeReview('${esc(m.id)}', true)">
                闭卷做对（${m.reviewStage + 1 >= EBBINGHAUS_DAYS.length ? '标记彻底攻克' : `推至 +${nextInterval} 天后`}）
              </button>
            </div>
          `}
        </div>
      `;
    }).join('');
  }

  const upEl = document.getElementById('reviewUpcomingList');
  upEl.innerHTML = upcoming.length === 0
    ? `<div style="font-size:12.5px; color:var(--text-muted);">暂无未来排期</div>`
    : upcoming.map(m => {
        const sm = SUBJECT_META[m.subject] || { name: m.subject, color: '#3b82f6' };
        const diff = daysBetween(today, m.nextReviewDate);
        return `
          <div class="chapter-row" style="cursor:default;">
            <div style="display:flex; align-items:center; gap:6px; min-width:0;">
              <span class="tag" style="background:${sm.color}22; color:${sm.color}; flex-shrink:0;">${sm.name}</span>
              <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${esc(m.title)}</span>
            </div>
            <span class="badge" style="flex-shrink:0;">${diff}天后 (${m.nextReviewDate.slice(5)})</span>
          </div>
        `;
      }).join('');

  const masEl = document.getElementById('reviewMasteredList');
  masEl.innerHTML = mastered.length === 0
    ? `<div style="font-size:12.5px; color:var(--text-muted);">完成 6 轮艾宾浩斯复习后自动归入此处</div>`
    : mastered.map(m => `
        <div class="chapter-row">
          <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${esc(m.title)}</span>
          <button class="btn btn-sm" onclick="gradeReview('${esc(m.id)}', false)">重新激活</button>
        </div>
      `).join('');
}

window.revealReview = function(id) {
  revealedReviewIds.add(id);
  renderReview();
};

let fcComboStreak = 0;
function playStudySfx(ok,streak){SnySound.play(ok,streak);}

window.gradeReview = async function(id, passed) {
  const m = store.mistakes.find(x => x.id === id);
  if (!m) return;
  if (passed) {
    fcComboStreak++;
    playStudySfx(true, fcComboStreak);
  } else {
    fcComboStreak = 0;
    playStudySfx(false, 0);
  }
  const today = todayStr();
  if (!m.history) m.history = [];
  m.history.push({ date: today, passed });

  if (passed) {
    m.reviewStage = (m.reviewStage || 0) + 1;
    if (m.reviewStage >= EBBINGHAUS_DAYS.length) {
      m.status = 'mastered';
      m.nextReviewDate = '9999-12-31';
    } else {
      m.status = 'reviewing';
      m.nextReviewDate = addDays(today, EBBINGHAUS_DAYS[m.reviewStage]);
    }
  } else {
    m.status = 'reviewing';
    m.reviewStage = 0;
    m.nextReviewDate = addDays(today, 1);
  }
  revealedReviewIds.delete(id);
  renderCurrentView();
  await saveData(passed ? '太棒了！已按艾宾浩斯曲线推进下次复习' : '已重置为明天重刷，攻克它！');
};

// ======================== 5. 四科核心公式速查 & 闭卷抽默 ========================
function getFilteredFlashcards() {
  const q = fcSearch.trim().toLowerCase();
  return (store.flashcards || []).filter(c => {
    if (fcSubject !== 'all' && c.subject !== fcSubject) return false;
    if (fcScope === 'unmastered' && c.status === 'known') return false;
    if (fcScope === 'missed' && c.status !== 'missed') return false;
    if (fcScope === 'known' && c.status !== 'known') return false;
    if (!q) return true;
    return `${c.category} ${c.prompt} ${c.answer} ${c.tip || ''}`.toLowerCase().includes(q);
  });
}

function rebuildFcQueue(shuffle = true) {
  const list = [...getFilteredFlashcards()];
  if (shuffle) {
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
  }
  fcQueue = list.map(c => c.id);
  fcIndex = 0;
  fcRevealed = false;
  fcSessionPassed = 0;
  fcSessionMissed = 0;
}

function renderFlashcards() {
  const cards = store.flashcards || [];

  // 顶部四科进度统计卡
  const fourSubj = ['physics', 'chemistry', 'math', 'biology'];
  document.getElementById('fcStatsGrid').innerHTML = fourSubj.map(sid => {
    const sm = SUBJECT_META[sid];
    const subCards = cards.filter(c => c.subject === sid);
    const known = subCards.filter(c => c.status === 'known').length;
    const missed = subCards.filter(c => c.status === 'missed').length;
    const pct = subCards.length ? Math.round((known / subCards.length) * 100) : 0;
    const activeBorder = fcSubject === sid ? `border-color:${sm.color}; box-shadow:0 0 0 2px ${sm.color}33;` : '';
    return `
      <div class="card" style="cursor:pointer; padding:12px 14px; ${activeBorder}" onclick="selectFcSubject('${sid}')">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <span style="font-weight:700; color:${sm.color};">${sm.name}</span>
          <span class="badge">${known}/${subCards.length} 已熟</span>
        </div>
        <div class="progress-track" style="margin:8px 0 6px;">
          <div class="progress-fill" style="width:${pct}%; background:${sm.color};"></div>
        </div>
        <div style="font-size:11.5px; color:var(--text-soft); display:flex; justify-content:space-between;">
          <span>掌握 ${pct}%</span>
          <span style="color:${missed > 0 ? 'var(--danger)' : 'var(--text-soft)'};">${missed > 0 ? `打叉 ${missed} 张` : '无打叉'}</span>
        </div>
      </div>
    `;
  }).join('');

  // 模式切换按钮状态（ABCD单选 / 英语300词 / 公式挖空填空 / 速查一览表）
  const modeBtns = [
    ['btnFcModeAbcd', 'abcd'],
    ['btnFcModeVocab300', 'vocab300'],
    ['btnFcModeDrill', 'drill'],
    ['btnFcModeCheat', 'cheat']
  ];
  modeBtns.forEach(([id, modeKey]) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.className = `btn btn-sm ${fcMode === modeKey ? 'btn-primary' : ''}`;
    el.style.border = fcMode === modeKey ? '' : 'none';
  });

  const isEmbed = fcMode === 'abcd' || fcMode === 'vocab300';
  document.getElementById('fcEmbedStage').classList.toggle('hidden', !isEmbed);
  document.getElementById('fcCardsWorkspace').classList.toggle('hidden', isEmbed);

  if (isEmbed) {
    const iframe = document.getElementById('fcEmbedIframe');
    const targetUrl = fcMode === 'abcd'
      ? '/models/model_vocab_chem_quiz.html?v=rise43'
      : '/workspace/英语词汇作战包/单词短文与乱序自测_互动网页.html';
    document.getElementById('fcEmbedDesc').textContent = fcMode === 'abcd'
      ? '全科 ABCD 极速单选（英语50 / 化学25 / 物理15 / 数学15 / 生物15，共120题，每局10题，错题一键重刷）'
      : '英语救命核心 300 词 · 15 篇极简短文 + 乱序自测';
    document.getElementById('fcEmbedNewTab').href = targetUrl;
    if (iframe.dataset.loadedUrl !== targetUrl) {
      iframe.dataset.loadedUrl = targetUrl;
      iframe.src = targetUrl;
      iframe.onload = () => syncIframeTheme(iframe);
    } else {
      syncIframeTheme(iframe);
    }
    return;
  }

  document.getElementById('btnFcShuffle').classList.toggle('hidden', fcMode !== 'drill');
  const maskBtn = document.getElementById('btnFcMaskToggle');
  maskBtn.classList.toggle('hidden', fcMode !== 'cheat');
  maskBtn.textContent = fcMaskAll ? '显示全部答案' : '遮挡答案自测';

  // 学科胶囊
  const pills = [
    { id: 'all', name: `全部 (${cards.length})` },
    { id: 'physics', name: '物理' },
    { id: 'chemistry', name: '化学(新教材)' },
    { id: 'math', name: '数学' },
    { id: 'biology', name: '生物' },
    { id: 'english', name: '英语' }
  ];
  const pillsEl = document.getElementById('fcSubjectPills');
  pillsEl.innerHTML = pills.map(p => `
    <button class="pill ${fcSubject === p.id ? 'active' : ''}" data-fcs="${p.id}">${p.name}</button>
  `).join('');
  pillsEl.querySelectorAll('.pill').forEach(b => {
    b.addEventListener('click', () => selectFcSubject(b.dataset.fcs));
  });

  document.getElementById('fcDrillStage').classList.toggle('hidden', fcMode !== 'drill');
  document.getElementById('fcCheatStage').classList.toggle('hidden', fcMode !== 'cheat');

  if (fcMode === 'drill') renderFcDrill();
  else renderFcCheat();
}

// 智能关键词挖空生成器：从一段话里挑出 2~4 个最核心的关键短词挖空
function buildClozeHtml(answerText) {
  const candidates = [];
  // 匹配优先级：【】内核心词、= 后短公式、冒号后的关键短语、连续中文专有名词或化学式
  const regex = /【([^】]{2,10})】|(?<=[：:=→]\s*)([A-Za-z0-9²³⁴⁺⁻₀₁₂₃₄₅₆₇₈₉\[\]()·\/]+|[\u4e00-\u9fa5]{2,7})/g;
  let match;
  while ((match = regex.exec(answerText)) !== null) {
    const raw = match[1] || match[2];
    if (!raw || raw.length < 2 || raw.length > 12) continue;
    if (/^(如|即|与|和|或|的|是|为|在|由|按|把|先|再|若|当|必须|注意|常见|标准)$/.test(raw)) continue;
    const start = match[1] ? match.index + 1 : match.index;
    const end = start + raw.length;
    if (candidates.some(c => !(end <= c.start || start >= c.end))) continue;
    candidates.push({ start, end, text: raw });
  }

  // 均匀挑选最多 4 个空位
  let chosen = [];
  if (candidates.length <= 4) {
    chosen = candidates;
  } else {
    const step = candidates.length / 4;
    for (let i = 0; i < 4; i++) {
      chosen.push(candidates[Math.floor(i * step)]);
    }
  }
  chosen.sort((a, b) => a.start - b.start);

  if (chosen.length === 0) {
    return { html: esc(answerText), blanks: [] };
  }

  let out = '';
  let cursor = 0;
  chosen.forEach((c, idx) => {
    out += esc(answerText.slice(cursor, c.start));
    const width = Math.max(76, Math.min(180, c.text.length * 16 + 22));
    out += `<input type="text" class="cloze-input" data-cloze-idx="${idx}" data-ans="${esc(c.text)}" style="width:${width}px;" placeholder="空${idx + 1}" onfocus="setActiveCloze(${idx})" onkeydown="handleClozeKey(event, ${idx}, ${chosen.length})" /><span class="cloze-ans-hint hidden" id="clozeHint_${idx}"></span>`;
    cursor = c.end;
  });
  out += esc(answerText.slice(cursor));
  return { html: out, blanks: chosen };
}

window.setActiveCloze = function(idx) {
  activeClozeIdx = idx;
};

function getActiveClozeInput() {
  return document.querySelector(`.cloze-input[data-cloze-idx="${activeClozeIdx}"]`)
    || document.querySelector('.cloze-input');
}

// 鼠标一键点词块直接填入当前空并自动跳到下一空
window.vkFillChip = function(val) {
  const inputs = Array.from(document.querySelectorAll('.cloze-input'));
  if (inputs.length === 0) return;
  let inp = inputs[activeClozeIdx] || inputs[0];
  inp.value = val;
  inp.focus();
  if (activeClozeIdx + 1 < inputs.length) {
    activeClozeIdx++;
    inputs[activeClozeIdx].focus();
  }
};

// 屏幕软键盘单字符点击输入
window.vkType = function(ch) {
  const inp = getActiveClozeInput();
  if (!inp) return;
  if (ch === 'BACK') inp.value = inp.value.slice(0, -1);
  else if (ch === 'CLR') inp.value = '';
  else inp.value += ch;
  inp.focus();
};

function buildVirtualKeyboardHtml(blanks) {
  if (!blanks || blanks.length === 0) return '';
  const chips = blanks.map(b => b.text);
  const distractors = ['0', '1', '2', 'H₂O', 'CO₂', 'NaOH', 'sinθ', 'cosθ', '反向', '减小'].filter(d => !chips.includes(d));
  const pool = [...chips, ...distractors.slice(0, 3)];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const numsSyms = ['0','1','2','3','4','5','6','7','8','9','+','-','=','/','(',')','·','²','³','√','π'];
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
  return `
    <div class="vk-panel">
      <div class="vk-row">
        <span style="font-size:12px; color:var(--text-muted); font-weight:500;">一键点选词块（免打字）：</span>
        ${pool.map(w => `<button type="button" class="vk-chip" onclick="vkFillChip('${esc(w).replace(/'/g, "\\'")}')">${esc(w)}</button>`).join('')}
      </div>
      <div class="vk-row">
        <span style="font-size:12px; color:var(--text-muted);">鼠标小键盘：</span>
        ${numsSyms.map(k => `<button type="button" class="vk-key" onclick="vkType('${k}')">${k}</button>`).join('')}
        <button type="button" class="vk-key fn" onclick="vkType('BACK')">⌫ 退格</button>
        <button type="button" class="vk-key fn" onclick="vkType('CLR')">清空</button>
      </div>
      <div class="vk-row">
        ${letters.map(k => `<button type="button" class="vk-key" onclick="vkType('${k}')">${k}</button>`).join('')}
      </div>
    </div>
  `;
}

function normalizeClozeStr(s) {
  return String(s || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/[，。；：、（）()【】\[\]]/g, '')
    .replace(/₀/g, '0').replace(/₁/g, '1').replace(/₂/g, '2').replace(/₃/g, '3').replace(/₄/g, '4')
    .replace(/²/g, '2').replace(/³/g, '3').replace(/⁺/g, '+').replace(/⁻/g, '-');
}

window.handleClozeKey = function(e, idx, total) {
  if (e.key === 'Enter') {
    e.preventDefault();
    if (idx + 1 < total) {
      const next = document.querySelector(`.cloze-input[data-cloze-idx="${idx + 1}"]`);
      if (next) next.focus();
    } else {
      checkFcCloze();
    }
  }
};

window.checkFcCloze = function() {
  const inputs = document.querySelectorAll('.cloze-input');
  let right = 0;
  inputs.forEach((inp, idx) => {
    const ans = inp.dataset.ans || '';
    const ok = normalizeClozeStr(inp.value) === normalizeClozeStr(ans);
    inp.classList.remove('ok', 'bad');
    inp.classList.add(ok ? 'ok' : 'bad');
    const hint = document.getElementById(`clozeHint_${idx}`);
    if (hint) {
      if (ok) {
        right++;
        hint.classList.add('hidden');
      } else {
        hint.textContent = `答案：${ans}`;
        hint.classList.remove('hidden');
      }
    }
  });
  fcClozeChecked = true;
  const resEl = document.getElementById('clozeResultMsg');
  if (resEl) {
    resEl.innerHTML = right === inputs.length
      ? `<span style="color:var(--success); font-weight:600;">全部 ${inputs.length} 个空正确</span>`
      : `<span style="color:var(--warning); font-weight:600;">答对 ${right} / ${inputs.length} 空，红色空旁已标出正确答案</span>`;
  }
  const actions = document.getElementById('clozeGradeBar');
  if (actions) actions.classList.remove('hidden');
};

window.selectFcSubject = function(sid) {
  fcSubject = sid;
  rebuildFcQueue(true);
  renderFlashcards();
};

function renderFcDrill() {
  const stage = document.getElementById('fcDrillStage');
  const validFiltered = getFilteredFlashcards();
  const validSet = new Set(validFiltered.map(c => c.id));
  if (fcQueue.length === 0 || fcQueue.some(id => !validSet.has(id))) {
    rebuildFcQueue(true);
  }

  if (fcQueue.length === 0) {
    stage.innerHTML = `
      <div class="drill-card" style="text-align:center; padding:36px;">
        <div style="font-size:15px; font-weight:600; margin-bottom:6px;">当前筛选条件下没有卡片</div>
        <div style="font-size:13px; color:var(--text-muted); margin-bottom:14px;">可切换“全部卡片”或换一个学科继续抽默。</div>
        <button class="btn btn-primary" onclick="resetFcFilters()">查看全部卡片</button>
      </div>
    `;
    return;
  }

  if (fcIndex >= fcQueue.length) {
    stage.innerHTML = `
      <div class="drill-card" style="text-align:center; padding:36px;">
        <div style="font-size:18px; font-weight:600; margin-bottom:6px;">本轮闭卷抽默完成</div>
        <div style="font-size:14px; color:var(--text-muted); margin-bottom:18px;">
          共抽默 <strong>${fcQueue.length}</strong> 张：
          <span style="color:var(--success); font-weight:600;">秒默 ${fcSessionPassed} 张</span> ·
          <span style="color:var(--danger); font-weight:600;">打叉 ${fcSessionMissed} 张</span>
        </div>
        <div style="display:flex; justify-content:center; gap:10px; flex-wrap:wrap;">
          ${fcSessionMissed > 0 ? `<button class="btn btn-danger" onclick="drillOnlyMissed()">立即清零打叉红卡</button>` : ''}
          <button class="btn btn-primary" onclick="restartFcDrill()">打乱再刷一轮</button>
          <button class="btn" onclick="switchFcMode('cheat')">切到速查一览表</button>
        </div>
      </div>
    `;
    return;
  }

  const cardId = fcQueue[fcIndex];
  const card = (store.flashcards || []).find(c => c.id === cardId);
  if (!card) return;
  const sm = SUBJECT_META[card.subject] || { name: card.subject, color: '#3b82f6' };
  const statusMap = {
    unseen: { label: '未抽默', bg: 'var(--bg)', col: 'var(--text-soft)' },
    missed: { label: '上次打叉', bg: 'var(--danger-soft)', col: 'var(--danger)' },
    known:  { label: '已秒默', bg: 'var(--success-soft)', col: 'var(--success)' }
  };
  const st = statusMap[card.status] || statusMap.unseen;
  const pct = Math.round(((fcIndex + 1) / fcQueue.length) * 100);

  stage.innerHTML = `
    <div class="drill-card">
      <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:8px;">
        <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
          <span class="tag" style="background:${sm.color}22; color:${sm.color};">${sm.name}</span>
          <span class="badge">${esc(card.category)}</span>
          <span class="tag" style="background:${st.bg}; color:${st.col};">${st.label}</span>
        </div>
        <span style="font-size:12.5px; font-weight:700; color:var(--text-muted); font-variant-numeric:tabular-nums;">
          第 ${fcIndex + 1} / ${fcQueue.length} 张
        </span>
      </div>

      <div class="progress-track" style="margin-bottom:12px;">
        <div class="progress-fill" style="width:${pct}%; background:${sm.color};"></div>
      </div>

      <div class="drill-prompt">${esc(card.prompt)}</div>

      ${!fcRevealed ? (() => {
        activeClozeIdx = 0;
        const cloze = buildClozeHtml(card.answer);
        return `
          <div class="cloze-box">${cloze.html}</div>
          ${buildVirtualKeyboardHtml(cloze.blanks)}
          <div style="display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:10px; padding-top:10px;">
            <span id="clozeResultMsg" style="font-size:12.5px; color:var(--text-soft);">点上方词块或鼠标小键盘就能直接填（不区分大小写与下标）</span>
            <div style="display:flex; gap:8px; flex-wrap:wrap;">
              ${cloze.blanks.length > 0 ? `<button class="btn btn-primary" onclick="checkFcCloze()">核对填空</button>` : ''}
              <button class="btn" onclick="revealFcCard()">直接看完整答案</button>
            </div>
          </div>
          <div id="clozeGradeBar" class="hidden" style="display:flex; flex-wrap:wrap; align-items:center; justify-content:flex-end; gap:10px; margin-top:12px; padding-top:10px; border-top:1px solid var(--border);">
            <button class="btn btn-danger" onclick="gradeFcCard(false)">没背熟（打叉）</button>
            <button class="btn btn-success" onclick="gradeFcCard(true)">已掌握，下一张 →</button>
          </div>
        `;
      })() : `
        <div class="drill-answer">${esc(card.answer)}</div>
        ${card.tip ? `<div class="callout callout-warning"><strong>阅卷红线 / 避坑：</strong>${esc(card.tip)}</div>` : ''}
        <div style="display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:10px; margin-top:16px;">
          <span style="font-size:12px; color:var(--text-soft);">核对无误？按 <span class="kbd">1</span> 打叉 / <span class="kbd">2</span> 秒默</span>
          <div style="display:flex; gap:10px;">
            <button class="btn btn-danger" onclick="gradeFcCard(false)">没背熟 / 写错了（打叉）</button>
            <button class="btn btn-success" onclick="gradeFcCard(true)">秒默无误（已熟）</button>
          </div>
        </div>
      `}
    </div>
  `;
}

function renderFcCheat() {
  const stage = document.getElementById('fcCheatStage');
  const list = getFilteredFlashcards();
  if (list.length === 0) {
    stage.innerHTML = `<div class="card" style="text-align:center; color:var(--text-muted); padding:32px;">没有匹配的记忆卡</div>`;
    return;
  }

  // 按学科+分类分组
  const groups = {};
  list.forEach(c => {
    const sm = SUBJECT_META[c.subject] || { name: c.subject, color: '#3b82f6' };
    const key = `${sm.name} · ${c.category}`;
    if (!groups[key]) groups[key] = { color: sm.color, items: [] };
    groups[key].items.push(c);
  });

  stage.innerHTML = Object.entries(groups).map(([gName, g]) => `
    <div style="margin-bottom:18px;">
      <div style="font-size:13.5px; font-weight:700; margin-bottom:8px; display:flex; align-items:center; gap:7px;">
        <span style="width:8px; height:8px; border-radius:999px; background:${g.color}; display:inline-block;"></span>
        <span>${esc(gName)}</span>
        <span class="badge">${g.items.length}</span>
      </div>
      <div class="cheat-grid">
        ${g.items.map(c => {
          const stMap = {
            unseen: { label: '未背', bg: 'var(--bg)', col: 'var(--text-soft)' },
            missed: { label: '打叉', bg: 'var(--danger-soft)', col: 'var(--danger)' },
            known:  { label: '已熟', bg: 'var(--success-soft)', col: 'var(--success)' }
          };
          const st = stMap[c.status] || stMap.unseen;
          const isMasked = fcMaskAll && !fcUnmaskedIds.has(c.id);
          const isCustom = !c.id.startsWith('fc_');
          return `
            <div class="cheat-card">
              <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px;">
                <div style="font-weight:700; font-size:13.5px; line-height:1.5;">${esc(c.prompt)}</div>
                <div style="display:flex; gap:4px; flex-shrink:0;">
                  <button class="tag" style="background:${st.bg}; color:${st.col}; cursor:pointer;" onclick="cycleFcStatus('${esc(c.id)}')" title="点击切换掌握状态">${st.label}</button>
                  ${isCustom ? `<button class="btn btn-danger btn-sm" style="padding:1px 6px;" onclick="deleteFcCard('${esc(c.id)}')">删</button>` : ''}
                </div>
              </div>
              <div class="cheat-ans ${isMasked ? 'masked' : ''}" onclick="toggleSingleMask('${esc(c.id)}')" title="${isMasked ? '点击揭晓答案' : ''}">${esc(c.answer)}</div>
              ${c.tip ? `<div style="font-size:12px; color:var(--warning);">${esc(c.tip)}</div>` : ''}
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `).join('');
}

window.revealFcCard = function() {
  fcRevealed = true;
  renderFcDrill();
};

window.gradeFcCard = async function(passed) {
  const cardId = fcQueue[fcIndex];
  const card = (store.flashcards || []).find(c => c.id === cardId);
  if (card) {
    card.status = passed ? 'known' : 'missed';
  }
  if (passed) {
    fcSessionPassed++;
    fcComboStreak++;
    playStudySfx(true, fcComboStreak);
  } else {
    fcSessionMissed++;
    fcComboStreak = 0;
    playStudySfx(false, 0);
  }
  fcIndex++;
  fcRevealed = false;
  renderFlashcards();
  renderSidebarBadges();
  await saveData();
};

window.restartFcDrill = function() {
  rebuildFcQueue(true);
  renderFlashcards();
};

window.drillOnlyMissed = function() {
  fcScope = 'missed';
  document.getElementById('fcScopeSelect').value = 'missed';
  rebuildFcQueue(true);
  renderFlashcards();
};

window.resetFcFilters = function() {
  fcSubject = 'all';
  fcScope = 'all';
  fcSearch = '';
  document.getElementById('fcScopeSelect').value = 'all';
  document.getElementById('fcSearchInput').value = '';
  rebuildFcQueue(true);
  renderFlashcards();
};

window.switchFcMode = function(mode) {
  fcMode = mode;
  renderFlashcards();
};

window.toggleSingleMask = function(id) {
  if (!fcMaskAll) return;
  if (fcUnmaskedIds.has(id)) fcUnmaskedIds.delete(id);
  else fcUnmaskedIds.add(id);
  renderFcCheat();
};

window.cycleFcStatus = async function(id) {
  const card = (store.flashcards || []).find(c => c.id === id);
  if (!card) return;
  const order = ['unseen', 'known', 'missed'];
  card.status = order[(order.indexOf(card.status || 'unseen') + 1) % order.length];
  renderFlashcards();
  renderSidebarBadges();
  await saveData();
};

window.deleteFcCard = async function(id) {
  if (!confirm('删除这张自定义卡片吗？')) return;
  store.flashcards = (store.flashcards || []).filter(c => c.id !== id);
  rebuildFcQueue(false);
  renderFlashcards();
  renderSidebarBadges();
  await saveData('已删除卡片');
};

// ======================== 6. 六科进度与周测成绩 ========================
function renderProgress() {
  renderInsights();
  recoveryG();
  const latest = getLatestTotalScore();
  const target = store.profile.targetTotal;
  const line = store.profile.undergradLine;
  el('adjustLine').onclick=async()=>{
    const raw=prompt('设置历史参考线（0 至 750 分）',line);
    if(raw===null)return;
    if(!raw.trim()||!Number.isFinite(Number(raw))||Number(raw)<0||Number(raw)>750)return showToast('请填写 0 至 750 之间的分数');
    store.profile.undergradLine=Number(raw);
    renderProgress();await saveData('参考线已更新');
  };
  document.getElementById('scoreGapSummary').textContent = `距参考线(${line}) ${Math.max(0, line - latest)} 分 · 距目标(${target}) ${Math.max(0, target - latest)} 分`;

  // 历次成绩表
  const tbody = document.getElementById('scoreTableBody');
  const list = [...(store.examScores || [])].reverse();
  tbody.innerHTML = list.map(sc => `
    <tr>
      <td style="font-variant-numeric:tabular-nums;">${esc(sc.date)}</td>
      <td>
        <div style="font-weight:600;">${esc(sc.name)}</div>${sc.note?`<details><summary>查看失分记录</summary>${esc(sc.note)}</details>`:""}
        <div style="font-size:11.5px; color:var(--text-soft);">语${sc.scores.chinese} 数${sc.scores.math} 英${sc.scores.english} 物${sc.scores.physics} 化${sc.scores.chemistry} 生${sc.scores.biology}</div>
      </td>
      <td style="font-weight:800; color:var(--primary); font-variant-numeric:tabular-nums;">${sc.total}</td>
      <td>
        ${sc.id !== 'sc_baseline' ? `<button class="btn btn-danger btn-sm" onclick="deleteScore('${esc(sc.id)}')">删</button>` : '<span class="badge">基线</span>'}
      </td>
    </tr>
  `).join('');

  drawScoreChart();

  // 六科进度卡片
  const grid = document.getElementById('subjectProgressGrid');
  grid.innerHTML = (store.subjects || []).map(subj => {
    const totalCh = subj.chapters.length;
    const doneCh = subj.chapters.filter(c => c.status === 'done').length;
    const chPct = totalCh ? Math.round((doneCh / totalCh) * 100) : 0;
    const scorePct = Math.min(100, Math.round((subj.current / subj.target) * 100));

    return `
      <div class="card">
        <div class="card-title">
          <div style="display:flex; align-items:center; gap:8px;">
            <span style="width:10px; height:10px; border-radius:999px; background:${subj.color}; display:inline-block;"></span>
            <span>${esc(subj.name)}</span>
            <span class="badge">${esc(subj.tutorHours)}</span>
          </div>
          <span style="font-variant-numeric:tabular-nums; font-weight:800; color:${subj.color};">
            ${subj.current} → ${subj.target} 分
          </span>
        </div>

        <div style="font-size:12px; color:var(--text-muted); margin-bottom:8px;">${esc(subj.strategy)}</div>

        <div style="display:flex; justify-content:space-between; font-size:11.5px; color:var(--text-soft); margin-bottom:4px;">
          <span>分数达成度 ${scorePct}%</span>
          <span>专题通关 ${doneCh}/${totalCh}（${chPct}%）</span>
        </div>
        <div class="progress-track" style="margin-bottom:10px;">
          <div class="progress-fill" style="width:${chPct}%; background:${subj.color};"></div>
        </div>

        <div>
          ${subj.chapters.map(ch => {
            const stMap = {
              todo: { label: '未开始', bg: 'var(--card)', col: 'var(--text-soft)' },
              in_progress: { label: '攻克中', bg: 'var(--warning-soft)', col: 'var(--warning)' },
              done: { label: '已过关', bg: 'var(--success-soft)', col: 'var(--success)' }
            };
            const st = stMap[ch.status] || stMap.todo;
            return `
              <div class="chapter-row" onclick="cycleChapter('${esc(subj.id)}', '${esc(ch.id)}')" title="点击切换状态">
                <span>${esc(ch.title)}</span>
                <span class="tag" style="background:${st.bg}; color:${st.col}; flex-shrink:0;">${st.label}</span>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }).join('');
}

window.cycleChapter = async function(subjId, chId) {
  const subj = store.subjects.find(s => s.id === subjId);
  if (!subj) return;
  const ch = subj.chapters.find(c => c.id === chId);
  if (!ch) return;
  const order = ['todo', 'in_progress', 'done'];
  ch.status = order[(order.indexOf(ch.status) + 1) % order.length];
  renderProgress();
  await saveData(`已更新「${ch.title}」进度`);
};

window.deleteScore = async function(id) {
  if (!confirm('删除这条成绩记录？')) return;
  store.examScores = store.examScores.filter(s => s.id !== id);
  // 同步回最新各科分
  const last = store.examScores[store.examScores.length - 1];
  if (last) {
    store.subjects.forEach(s => {
      if (last.scores[s.id] != null) s.current = last.scores[s.id];
    });
  }
  renderCurrentView();
  await saveData('已删除成绩记录');
};

function drawScoreChart() {
  const canvas = document.getElementById('scoreChartCanvas');
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  if (rect.width === 0) return;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(rect.width * dpr);
  canvas.height = Math.round(rect.height * dpr);
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);

  const W = rect.width, H = rect.height;
  const padL = 42, padR = 22, padT = 18, padB = 30;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const cs = getComputedStyle(document.documentElement);
  const colText = cs.getPropertyValue('--text-muted').trim() || '#5e554a';
  const colGrid = cs.getPropertyValue('--border').trim() || 'rgba(31,27,22,0.09)';
  const colLine = cs.getPropertyValue('--primary').trim() || '#24528a';
  const colCard = cs.getPropertyValue('--card').trim() || '#fdfbf7';
  const colPrimaryText = cs.getPropertyValue('--text').trim() || '#1f1b16';
  const colSuccess = cs.getPropertyValue('--success').trim() || '#2a7d56';
  const colWarning = cs.getPropertyValue('--warning').trim() || '#b36b19';

  const sid=el('chartSubject').value,subject=store.subjects.find(s=>s.id===sid);
  const line=Number(store.profile.undergradLine),target=Number(subject?.target??store.profile.targetTotal);
  const pts=store.examScores.map(s=>({...s,total:subject?s.scores[sid]:s.total})).filter(s=>Number.isFinite(s.total));
  const latest=pts.at(-1)?.total??0;
  el('scoreGapSummary').textContent=(subject?'':'参考线 '+line+'（'+(latest>=line?'超出 ':'还差 ')+Math.abs(line-latest)+' 分） · ')+(latest>=target?'已达目标 '+target:'距目标 '+target+' 还差 '+ +(target-latest).toFixed(1)+' 分');
  const values=[...(subject?[]:[line]),target,...pts.map(s=>s.total)];
  const step=subject?10:50, margin=step*.6;
  const minY=Math.max(0,Math.floor((Math.min(...values)-margin)/step)*step), maxY=Math.ceil((Math.max(...values)+margin)/step)*step;
  const yOf = val => padT + plotH * (1 - (val - minY) / (maxY - minY));

  ctx.clearRect(0, 0, W, H);

  // 网格
  ctx.strokeStyle = colGrid;
  ctx.fillStyle = colText;
  ctx.font = '11px system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  Array.from({length:(maxY-minY)/step+1},(_,i)=>minY+i*step).forEach(v => {
    const y = yOf(v);
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(W - padR, y);
    ctx.stroke();
    ctx.fillText(String(v), padL - 6, y);
  });

  if(!subject){
  const yUndergrad = yOf(line);
  ctx.save();
  ctx.strokeStyle = colWarning;
  ctx.setLineDash([5, 4]);
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(padL, yUndergrad);
  ctx.lineTo(W - padR, yUndergrad);
  ctx.stroke();
  ctx.fillStyle = colWarning;
  ctx.textAlign = 'left';
  ctx.fillText('参考线 '+line, padL + 6, yUndergrad - 8);
  ctx.restore();

  }
  const yTarget = yOf(target);
  ctx.save();
  ctx.strokeStyle = colSuccess;
  ctx.setLineDash([4, 4]);
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(padL, yTarget);
  ctx.lineTo(W - padR, yTarget);
  ctx.stroke();
  ctx.fillStyle = colSuccess;
  ctx.textAlign = 'left';
  ctx.fillText('目标 '+target, padL + 6, yTarget - 8);
  ctx.restore();

  
  if (pts.length === 0) return;

  const xOf = i => pts.length === 1 ? padL + plotW * 0.25 : padL + (plotW * i) / (pts.length - 1);

  // 折线
  ctx.save();
  ctx.strokeStyle = colLine;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  pts.forEach((p, i) => {
    const x = xOf(i), y = yOf(p.total);
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  });
  ctx.stroke();

  // 数据点与标签
  pts.forEach((p, i) => {
    const x = xOf(i), y = yOf(p.total);
    ctx.fillStyle = colLine;
    ctx.beginPath();
    ctx.arc(x, y, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = colCard;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = colPrimaryText;
    ctx.font = '600 12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(String(p.total), x, y - 12);

    ctx.fillStyle = colText;
    ctx.font = '11px system-ui, sans-serif';
    ctx.fillText(p.date.slice(5), x, H - 10);
  });
  ctx.restore();
}

// ======================== 专注计时器 ========================
function updateTimerDisplay() {
  const m = String(Math.floor(timerLeftSec / 60)).padStart(2, '0');
  const s = String(timerLeftSec % 60).padStart(2, '0');
  document.getElementById('timerDisplay').textContent = `${m}:${s}`;
  document.getElementById('btnTimerToggle').textContent = timerRunning ? '暂停' : '开始计时';
}

function bindEvents() {
  // 导航切换
  document.querySelectorAll('.nav-btn').forEach(btn => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });

  // 快捷按钮
  document.getElementById('btnQuickMistake').addEventListener('click', () => openMistakeModal(null));
  document.getElementById('btnNewMistake').addEventListener('click', () => openMistakeModal(null));
  document.getElementById('btnGoReview').addEventListener('click', () => switchView('review'));

  // 云端同步入口
  const btnCloud = document.getElementById('btnCloudSync');
  if (btnCloud) btnCloud.addEventListener('click', () => window.openCloudSyncModal());

  // 主题切换
  document.getElementById('btnTheme').addEventListener('click', () => {
    const isLight = document.documentElement.classList.toggle('light');
    localStorage.setItem('studyos_theme', isLight ? 'light' : 'dark');
    document.getElementById('themeLabel').textContent = isLight ? '切换深色护眼' : '切换浅色模式';
    const iframe = document.getElementById('modelIframe');
    if (iframe) syncIframeTheme(iframe);
    const embedIframe = document.getElementById('fcEmbedIframe');
    if (embedIframe) syncIframeTheme(embedIframe);
    if (currentView === 'progress') drawScoreChart();
  });

  // 打卡模式切换
  document.getElementById('btnModeNormal').addEventListener('click', async () => {
    getTodayLog().mode = 'normal';
    renderDashboard();
    renderSidebarBadges();
    await saveData('已切换为常规作战打卡卡');
  });
  document.getElementById('btnModeFallback').addEventListener('click', async () => {
    getTodayLog().mode = 'fallback';
    renderDashboard();
    renderSidebarBadges();
    await saveData('已切换为崩盘日 15 分钟保底模式（不归零！）');
  });

  // 每日复盘笔记防抖保存
  let noteTimer = null;
  document.getElementById('dailyNoteInput').addEventListener('input', (e) => {
    getTodayLog().note = e.target.value;
    clearTimeout(noteTimer);
    noteTimer = setTimeout(() => saveData(), 700);
  });

  // 错题搜索
  document.getElementById('mistakeSearch').addEventListener('input', (e) => {
    topicOnly=false;
    mistakeSearchQuery = e.target.value;
    renderMistakes();
  });

  // 错题原图选择与 Ctrl+V 粘贴上传
  const imgInput = document.getElementById('fImageInput');
  if (imgInput) {
    imgInput.addEventListener('change', async (e) => {
      const files = Array.from(e.target.files || []);
      for (const f of files) {
        try {
          const url = await uploadImageFile(f);
          editingMistakeImages.push(url);
          renderEditImagePreviews();
        } catch (err) {
          showToast('图片上传失败: ' + err.message);
        }
      }
      e.target.value = '';
    });
  }
  document.addEventListener('paste', async (e) => {
    const modal = document.getElementById('mistakeModal');
    if (!modal || !modal.classList.contains('open')) return;
    const items = Array.from((e.clipboardData && e.clipboardData.items) || []);
    for (const item of items) {
      if (item.type && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          try {
            const url = await uploadImageFile(file);
            editingMistakeImages.push(url);
            renderEditImagePreviews();
            showToast('已粘贴原题图片');
          } catch (err) {
            showToast('粘贴图片失败: ' + err.message);
          }
        }
      }
    }
  });

  // 保存错题
  document.getElementById('btnSaveMistake').addEventListener('click', async () => {
    const title = document.getElementById('fTitle').value.trim();
    if (!title) return showToast('请填写错题标题');
    const editId = document.getElementById('fMistakeId').value;
    const today = todayStr();

    const payload = {
      subject: document.getElementById('fSubject').value,
      chapter: document.getElementById('fChapter').value.trim() || '综合',
      title,
      source: document.getElementById('fSource').value.trim(),
      question: document.getElementById('fQuestion').value.trim(),
      myMistake: document.getElementById('fMistake').value.trim(),
      solution: document.getElementById('fSolution').value.trim(),
      pitfall: document.getElementById('fPitfall').value.trim(),
      variant: document.getElementById('fVariant').value.trim(),
      modelId: document.getElementById('fModelId').value,
      images: [...editingMistakeImages]
    };

    if (editId) {
      const target = store.mistakes.find(m => m.id === editId);
      if (target) Object.assign(target, payload);
    } else {
      store.mistakes.unshift({
        id: `m_${Date.now()}`,
        ...payload,
        createdAt: today,
        reviewStage: 0,
        nextReviewDate: addDays(today, 1),
        status: 'reviewing',
        history: []
      });
    }
    closeModal('mistakeModal');
    renderCurrentView();
    await saveData(editId ? '错题已更新' : '新错题已入库，明天启动第1轮遗忘曲线复习');
  });

  // 模型重载（兼容保留）
  const btnReload = document.getElementById('btnModelReload');
  if (btnReload) {
    btnReload.addEventListener('click', () => {
      const iframe = document.getElementById('modelIframe');
      if (iframe) iframe.src = iframe.src;
    });
  }

  // 录入成绩弹窗
  document.getElementById('btnNewScore').addEventListener('click', () => {
    document.getElementById('sDate').value = todayStr();
    document.getElementById('sName').value = '';
    document.getElementById('sNote').value = '';el('lossSubject').value='';
    store.subjects.forEach(s => {
      const cap = s.id.charAt(0).toUpperCase() + s.id.slice(1);
      const inp = document.getElementById('s' + cap);
      if (inp) inp.value = s.current;
    });
    document.getElementById('scoreModal').classList.add('open');
  });

  document.getElementById('btnSaveScore').addEventListener('click', async () => {
    const scores = {
      chinese: Number(document.getElementById('sChinese').value) || 0,
      math: Number(document.getElementById('sMath').value) || 0,
      english: Number(document.getElementById('sEnglish').value) || 0,
      physics: Number(document.getElementById('sPhysics').value) || 0,
      chemistry: Number(document.getElementById('sChemistry').value) || 0,
      biology: Number(document.getElementById('sBiology').value) || 0
    };
    for(const [key,value] of Object.entries(scores)){
      const field=el('s'+key[0].toUpperCase()+key.slice(1)),max=['chinese','english','math'].includes(key)?150:100;
      if(!field.value.trim()||value<0||value>max)return showToast(subjectName(key)+'分数应在 0 至 '+max+' 之间');
    }
    const total = +Object.values(scores).reduce((a, b) => a + b, 0).toFixed(2);
    const entry = {
      id: `sc_${Date.now()}`,
      date: document.getElementById('sDate').value || todayStr(),
      name: document.getElementById('sName').value.trim() || '周日真题限时周测',
      scores,
      total,
      lossSubject:el('lossSubject').value,note: document.getElementById('sNote').value.trim()
    };
    store.examScores.push(entry);
    store.examScores.sort((a, b) => a.date.localeCompare(b.date));
    store.subjects.forEach(s => {
      s.current=store.examScores.at(-1).scores[s.id]??s.current;
    });
    closeModal('scoreModal');
    renderCurrentView();
    await saveData(`已录入总分 ${total} 分，六科看板已同步更新！`);
  });

  // 背诵与刷卡中心事件绑定
  document.getElementById('btnFcModeAbcd').addEventListener('click', () => { fcMode = 'abcd'; renderFlashcards(); });
  document.getElementById('btnFcModeCheat').addEventListener('click', () => { fcMode = 'cheat'; renderFlashcards(); });
  document.getElementById('fcScopeSelect').addEventListener('change', (e) => {
    fcScope = e.target.value;
    rebuildFcQueue(true);
    renderFlashcards();
  });
  document.getElementById('fcSearchInput').addEventListener('input', (e) => {
    fcSearch = e.target.value;
    if (fcMode === 'drill') rebuildFcQueue(false);
    renderFlashcards();
  });
  document.getElementById('btnFcShuffle').addEventListener('click', () => {
    rebuildFcQueue(true);
    renderFlashcards();
    showToast('已重新乱序排列');
  });
  document.getElementById('btnFcMaskToggle').addEventListener('click', () => {
    fcMaskAll = !fcMaskAll;
    fcUnmaskedIds.clear();
    renderFlashcards();
  });

  // 新增自定义卡片
  document.getElementById('btnNewCard').addEventListener('click', () => {
    ['cCategory', 'cPrompt', 'cAnswer', 'cTip'].forEach(id => { document.getElementById(id).value = ''; });
    document.getElementById('cSubject').value = fcSubject !== 'all' ? fcSubject : 'chemistry';
    document.getElementById('cardModal').classList.add('open');
  });
  document.getElementById('btnSaveCard').addEventListener('click', async () => {
    const prompt = document.getElementById('cPrompt').value.trim();
    const answer = document.getElementById('cAnswer').value.trim();
    if (!prompt || !answer) return showToast('请填写正面提问和标准答案');
    if (!store.flashcards) store.flashcards = [];
    store.flashcards.unshift({
      id: `custom_${Date.now()}`,
      subject: document.getElementById('cSubject').value,
      category: document.getElementById('cCategory').value.trim() || '自定义重点',
      prompt,
      answer,
      tip: document.getElementById('cTip').value.trim(),
      status: 'unseen'
    });
    closeModal('cardModal');
    rebuildFcQueue(false);
    renderFlashcards();
    renderSidebarBadges();
    await saveData('新抽默卡已保存');
  });

  // 抽默模式键盘快捷键（聚焦输入框时不触发）
  window.addEventListener('keydown', (e) => {
    if (currentView !== 'flashcards' || fcMode !== 'drill') return;
    const tag = (document.activeElement && document.activeElement.tagName) || '';
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return;
    if (fcIndex >= fcQueue.length) return;
    if (e.code === 'Space' && !fcRevealed) {
      e.preventDefault();
      revealFcCard();
    } else if (e.key === '1' && fcRevealed) {
      gradeFcCard(false);
    } else if (e.key === '2' && fcRevealed) {
      gradeFcCard(true);
    }
  });

  window.addEventListener('resize', () => {
    if (currentView === 'progress') drawScoreChart();
  });
}

async function init() {
  // 默认浅色护眼，除非用户主动切过深色模式
  if (localStorage.getItem('studyos_theme') === 'dark') {
    document.documentElement.classList.remove('light');
    document.getElementById('themeLabel').textContent = '切换浅色护眼';
  } else {
    document.documentElement.classList.add('light');
    document.getElementById('themeLabel').textContent = '切换深色模式';
  }
  const validViews = new Set(['dashboard', 'review', 'flashcards', 'models', 'progress']);
  const qView = new URLSearchParams(location.search).get('view') || location.hash.replace(/^#/, '');
  const initialView = validViews.has(qView) ? qView : (window.innerWidth <= 768 ? 'flashcards' : 'dashboard');
  currentView = initialView;
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.view === initialView));
  document.querySelectorAll('.mobile-tab-btn').forEach(b => b.classList.toggle('active', b.dataset.view === initialView));
  document.querySelectorAll('.view-section').forEach(sec => sec.classList.toggle('hidden', sec.id !== `view-${initialView}`));
  bindEvents();
  switchDashPage('tasks');
  try {
    await loadData();
    celebrate();
    renderCurrentView();
    appInitialized = true;
    // 首屏已秒开，后台静默同步最新云端数据，不阻塞任何点击
    syncDataInBackground();
    if (getCloudKey()) {
      cloudSyncNow(false);
      setInterval(() => {
        if (document.visibilityState === 'visible') cloudSyncNow(false);
      }, CLOUD_POLL_MS);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') cloudSyncNow(false);
      });
      window.addEventListener('online', () => cloudSyncNow(false));
    }
  } catch (err) {
    showToast('无法连接本地服务，请先运行 启动学习系统.bat');
  }
}


const el=id=>document.getElementById(id);
const focusKey='sny-focus-1';
let run=null;
try{run=JSON.parse(localStorage.getItem(focusKey));}catch{}
function cacheRun(){
  try{localStorage.setItem(focusKey,JSON.stringify(run));}catch{showToast('无法保存计时，请保持页面打开');}
}
function remaining(){return run.end?Math.max(0,run.end-Date.now()):run.left;}
function tick(){
  if(!run)return;
  const n=Math.ceil(remaining()/1000);
  if(!n&&run.auto&&store&&appInitialized){
    run.auto=false;
    queueMicrotask(()=>{if(run&&!remaining())el('finishStudy').click()});
  }
  const time=[Math.floor(n/60),n%60].map(v=>String(v).padStart(2,'0')).join(':');
  el('studyTime').textContent=time;
  el('studyRing').style.setProperty('--arc',(1-remaining()/run.total)*360+'deg');
  el('pauseStudy').disabled=!n;
  el('pauseStudy').textContent=!n?'时间到':run.end?'暂停':'继续';
  el('studyStatus').textContent=!n?'本轮结束，确认完成后打卡':run.end?'专注中':'已暂停';
  if(el('resumeStudy'))el('resumeStudy').textContent=n?'返回专注 '+time:'确认完成';
}
function showFocus(){
  el('studyTitle').textContent=run.title+(run.auto?'（结束自动打卡）':'');
  tick();el('studyDialog').showModal();
}
function focusHome(tasks,log){
  const open=tasks.filter(t=>!log.completed.includes(t.id));
  const root=el('studyNext');
  root.innerHTML=`<div class="snyLine"><strong>今日专注 · ${Math.floor((log.focusSeconds||0)/60)} 分钟</strong><span>${open.length} 项待办</span></div>`;
  if(run){
    root.innerHTML+=`<p>${esc(run.title)}</p><button class="btn btn-primary" id="resumeStudy"></button>`;
    el('resumeStudy').onclick=showFocus;tick();
  }else if(open.length){
    root.innerHTML+=`<select aria-label="选择任务" id="studyPick" class="input">${open.map((t,i)=>`<option value="${i}">${esc(t.title)}</option>`).join('')}</select>
    <div class="snyLine"><select aria-label="专注时长" id="studyLength" class="input">${[5,10,15,20,25,30,40,45,50,60,90].map(n=>`<option value="${n}">${n} 分钟</option>`).join('')}</select><button class="btn btn-primary" id="startStudy">▶ 开始专注</button></div><label class="autoG"><input type="checkbox" id="autoStudy"> 倒计时结束时自动打卡</label>`;
    const pick=el('studyPick');
    pick.onchange=()=>{
      const m=open[pick.value].period?.match(/(\d+)\s*[′'分]/);
      el('studyLength').value=m?.[1]||25;
      if(!el('studyLength').value)el('studyLength').value=25;
    };
    pick.onchange();
    el('startStudy').onclick=(skip)=>{
      const t=open[pick.value],total=Number(el('studyLength').value)*60000;
      if(skip!==true&&Retest.remind(t))return;
      run={id:t.id,title:t.title,date:todayStr(),auto:el('autoStudy').checked,total,left:total,end:Date.now()+total};
      cacheRun();focusHome(tasks,log);showFocus();
    };
  }else root.innerHTML+='<p>今天的任务都完成了，休息一下吧。</p>';
}
function setupFocus(){
  document.body.insertAdjacentHTML('beforeend',`<dialog id="studyDialog" aria-label="专注学习">
  <div id="studyStatus"></div><h2 id="studyTitle"></h2>
  <div id="studyRing"><strong id="studyTime"></strong></div>
  <div class="studyActions"><button class="btn" id="pauseStudy"></button><button class="btn btn-primary" id="finishStudy">完成并打卡</button></div>
  <div class="studyActions"><button class="btn btn-sm" id="fullStudy">全屏</button><button class="btn btn-sm" id="hideStudy">收起计时</button><button class="btn btn-sm" id="dropStudy">放弃本轮</button></div></dialog>`);
  el('pauseStudy').onclick=()=>{
    if(run.end){run.left=remaining();run.end=null;}
    else run.end=Date.now()+run.left;
    cacheRun();tick();
  };
  el('hideStudy').onclick=()=>el('studyDialog').close();
  el('dropStudy').onclick=()=>{
    if(!confirm('放弃本轮计时？本轮不会打卡。'))return;
    run=null;cacheRun();el('studyDialog').close();renderCurrentView();
  };
  el('finishStudy').onclick=()=>{
    if(!run)return;
    const log=store.dailyLogs[run.date]??={completed:[],mode:'normal',note:''};
    if(!log.completed.includes(run.id))log.completed.push(run.id);
    log.focusSeconds=(log.focusSeconds||0)+Math.floor((run.total-remaining())/1000);
    run=null;cacheRun();el('studyDialog').close();
    renderCurrentView();renderSidebarBadges();saveData('本轮已记录，任务已打卡');
  };
  setInterval(tick,500);
  let dateAtRender=todayStr();
  setInterval(()=>{
    if(store&&todayStr()!==dateAtRender){
      dateAtRender=todayStr();selectedTaskWeekday=null;reportDate='';renderCurrentView();
    }
  },15000);
}
function reviewWeight(m){
  return daysBetween(m.nextReviewDate,todayStr())+(m.history||[]).slice(-3).filter(h=>h.passed===false).length*3;
}

function renderInsights(){
  const scores=store.examScores?.at(-1)?.scores||{};
  const rows=store.subjects.map(s=>{
    const value=Number(scores[s.id]??s.current);
    return {...s,value,gap:Math.max(0,Math.round(10*(s.target-value))/10)};
  }).sort((a,b)=>b.gap-a.gap);
  const topics=new Map();
  for(const m of store.mistakes||[]){
    if(m.status==='mastered')continue;
    const name=(m.chapter||'未分类').split('·')[0].trim(),key=m.subject+'|'+name;
    if(!topics.has(key))topics.set(key,{name,subject:m.subject,n:0,wrong:0,tries:0});
    const t=topics.get(key);t.n++;
    for(const h of m.history||[]){t.tries++;if(h.passed===false)t.wrong++;}
  }
  const hot=[...topics.values()].sort((a,b)=>b.n-a.n||b.wrong-a.wrong);
  const days=Array.from({length:28},(_,i)=>addDays(todayStr(),i-27));
  const count=d=>store.dailyLogs?.[d]?.completed?.length||0;
  const week=days.slice(-7);
  const leaders=rows.filter(s=>s.gap&&s.gap===rows[0].gap);
  const next=leaders.find(s=>s.id===store.examScores.at(-1)?.lossSubject)||leaders[0];
  const advice={physics:'先做一道基础实验题，核对读数和单位',math:'先练两道基础选填，订正第一处算错的步骤',english:'限时做一篇 A 篇阅读，圈出原文依据',biology:'默写三个教材关键词，再核对原句',chemistry:'练五道基础选择，写下错项理由',chinese:'先默写三句易错古诗文'};
  el('insights').innerHTML=`<div class="card"><div class="snyLine"><strong>六科提分空间</strong><span>当前 / 目标</span></div>
  <p class="snyHint">${next?esc(leaders.map(s=>s.name).join('、'))+'距目标'+(leaders.length>1?'均':'')+'差 '+next.gap+' 分。建议从'+esc(next.name)+'开始，'+(advice[next.id]||'复习基础题')+'。':'六科均已达到目标，保持复习节奏。'}</p>
  ${rows.map(s=>`<div class="gapRow"><b>${esc(s.name)}</b><i><u style="width:${Math.min(100,s.value/Math.max(1,s.target)*100)}%"></u></i><span>${s.value} / ${s.target}</span><b>${s.gap?'差 '+s.gap:'达标'}</b></div>`).join('')}</div>
  <div class="card"><div class="snyLine"><strong>知识点热力图</strong><span>未掌握题数 · 点击查看</span></div>
  <div id="heatTopics">${hot.map(t=>`<button style="--heat:${Math.min(32,6+t.n*5)}%" title="复习 ${t.tries} 次，其中未通过 ${t.wrong} 次">${esc(SUBJECT_META[t.subject]?.name||'')} · ${esc(t.name)} <b>${t.n}</b></button>`).join('')||'暂无待复习知识点'}</div>
  <div class="snyLine"><strong>近 28 天</strong><span>近 7 天完成 ${week.reduce((n,d)=>n+count(d),0)} 项 · 专注 ${Math.floor(week.reduce((n,d)=>n+(store.dailyLogs?.[d]?.focusSeconds||0),0)/60)} 分钟</span></div>
  <div class="studyDays">${days.map(d=>`<button data-day="${d}" aria-label="${d} · ${count(d)} 项" title="${d} · ${count(d)} 项" style="--active:${Math.min(100,12+count(d)*14)}%"></button>`).join('')}</div></div>`;
  el('heatTopics').querySelectorAll('button').forEach((b,i)=>b.onclick=()=>{
    mistakeFilterSubject=hot[i].subject;
    topicOnly=true;
    mistakeSearchQuery=hot[i].name;
    el('mistakeSearch').value=mistakeSearchQuery;
    switchView('mistakes');
  });
}


setupFocus();
installGrowth();
init();
window.addEventListener('message', (e) => {
  if (!e.data || e.data.type !== 'studyos-quiz-next') return;
  const floatNext = document.getElementById('fcFloatingNextBtn');
  if (!floatNext) return;
  const shouldShow = Boolean(e.data.show) && currentView === 'flashcards';
  floatNext.classList.toggle('hidden', !shouldShow);
  if (e.data.text) floatNext.textContent = e.data.text;
});
(function bindFloatingNext() {
  const floatNext = document.getElementById('fcFloatingNextBtn');
  if (!floatNext) return;
  floatNext.addEventListener('click', () => {
    const iframe = document.getElementById('fcEmbedIframe');
    floatNext.classList.add('hidden');
    try {
      if (iframe && iframe.contentWindow && typeof iframe.contentWindow.nextQuestion === 'function') {
        iframe.contentWindow.nextQuestion();
      }
    } catch (_) {}
  });
})();
setTimeout(() => {
  fetch('/models/model_vocab_chem_quiz.html?v=rise43').catch(() => {});
  fetch('/models/vocab300_data.js?v=rich1').catch(() => {});
}, 800);
