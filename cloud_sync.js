/**
 * 三年之约 · Supabase 云端数据库实时同步模块
 * 手机端、电脑端、AI 本地同步共用同一云端表 public.studyos_kv
 */
(function () {
  const SUPABASE_URL = 'https://ixvcajhxjrwjuzsghrwa.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_oa2Wp9FeFkNZf9PLzeT1EA_fR-58qSs';
  const ENDPOINT = `${SUPABASE_URL}/rest/v1/studyos_kv`;

  function headers(extra) {
    return Object.assign({
      'apikey': SUPABASE_KEY,
      'Authorization': `Bearer ${SUPABASE_KEY}`,
      'Content-Type': 'application/json'
    }, extra || {});
  }

  async function pull(id) {
    const res = await fetch(`${ENDPOINT}?id=eq.${encodeURIComponent(id)}&select=payload,updated_at`, {
      method: 'GET',
      headers: headers(),
      cache: 'no-store'
    });
    if (!res.ok) throw new Error('Cloud pull HTTP ' + res.status);
    const rows = await res.json();
    if (!Array.isArray(rows) || rows.length === 0) return null;
    return rows[0];
  }

  async function push(id, payload) {
    const body = {
      id,
      payload,
      updated_at: new Date().toISOString()
    };
    const res = await fetch(`${ENDPOINT}?on_conflict=id`, {
      method: 'POST',
      headers: headers({ 'Prefer': 'resolution=merge-duplicates,return=minimal' }),
      body: JSON.stringify(body)
    });
    if (!res.ok) throw new Error('Cloud push HTTP ' + res.status);
    return true;
  }

  window.StudyCloud = { pull, push };
})();
