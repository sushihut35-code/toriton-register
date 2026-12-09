'use strict';
/* レジ・台帳共通: 合言葉認証つきAPIラッパー（regi-action エッジ関数経由） */

const REGI_API = CONFIG.SUPABASE_URL + '/functions/v1/regi-action';

// 合言葉の保存場所（タブを閉じたら再ロック）
const PW_KEY = 'toriton_regi_pw';
function getPw() { return sessionStorage.getItem(PW_KEY) || ''; }
function setPw(pw) { sessionStorage.setItem(PW_KEY, pw); }
function clearPw() { sessionStorage.removeItem(PW_KEY); }

// 全アクションの共通入口
async function callRegi(action, payload) {
  const res = await fetch(REGI_API, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: CONFIG.SUPABASE_ANON_KEY,
      Authorization: 'Bearer ' + CONFIG.SUPABASE_ANON_KEY,
    },
    body: JSON.stringify({ password: getPw(), action, payload: payload || {} }),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) {
    clearPw();
    throw new Error('AUTH');
  }
  if (!res.ok) throw new Error(data.error || '通信エラー');
  return data;
}

// 合言葉確認（ロック解除用）
async function pingPw(pw) {
  const res = await fetch(REGI_API, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: CONFIG.SUPABASE_ANON_KEY,
      Authorization: 'Bearer ' + CONFIG.SUPABASE_ANON_KEY,
    },
    body: JSON.stringify({ password: pw, action: 'ping' }),
  });
  return res.ok;
}
