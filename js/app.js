'use strict';
/* ============================================================
   鳥とん レジ（タブレット単体版・合言葉ロックつき）
   静的HTML + Supabaseエッジ関数。全データ操作はcallRegi経由。
   ============================================================ */

const $ = (id) => document.getElementById(id);
const yen = (n) => '¥' + Number(n || 0).toLocaleString();
const DENOMS = [10000, 5000, 2000, 1000, 500, 100, 50, 10, 5, 1];
const KEYS = ['7','8','9','4','5','6','1','2','3','00','0','⌫'];

const S = {
  unlocked: false,
  shift: false,
  menu: [], cats: [], qr: [],
  cart: {},
  pay: 0, payMode: 'denom',
  grid: Number(localStorage.getItem('toriton_grid')) || 20,
  cashCounts: {}, cashSel: 10000,
  openCounts: {}, openSel: 10000,
  todaySales: { total: 0, count: 0 },
  todayOpen: null,
  salesVisible: false,
  pwChecking: false,
  editingMenu: null,
};

const GRID_STYLE = {
  15: { cols: 3, card: 'card-h-28' },
  20: { cols: 4, card: 'card-h-20' },
  25: { cols: 5, card: 'card-h-20' },
  30: { cols: 6, card: 'card-h-16' },
};

/* ── データ読み込み（全てエッジ関数経由） ── */
function startOfToday() {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).toISOString();
}
async function loadMaster() {
  const d = await callRegi('menu_list');
  S.menu = d.menu; S.cats = d.cats;
}
async function loadQr() {
  const d = await callRegi('qr_list');
  S.qr = d.qr;
}
async function loadTodaySales() {
  const d = await callRegi('sales_today', { start: startOfToday() });
  const rows = d.sales;
  S.todaySales = { total: rows.reduce((s, r) => s + r.total, 0), count: rows.length };
  renderSales();
}
async function loadTodayOpen() {
  const d = await callRegi('cash_today_open', { start: startOfToday() });
  S.todayOpen = d.open;
}

/* ── 画面切替 ── */
function show(id) { $(id).hidden = false; }
function hide(id) { $(id).hidden = true; }
function showScreen() {
  const locked = !S.unlocked;
  $('lock-screen').hidden = !locked;
  $('start-screen').hidden = locked || S.shift;
  $('register-screen').hidden = locked || !S.shift;
}

/* ── ロック解除 ── */
function proceedUnlock(target) {
  if (target === 'register') startShift();
  else if (target === 'cash-open') openOpenCash();
  else if (target) { show(target); openPanel(target); }
}
async function unlock(target) {
  if (S.pwChecking) return;
  if (S.unlocked) { proceedUnlock(target); return; } // ロック解除済みならそのまま開く
  const pw = $('pw-input').value;
  if (!pw.trim()) { $('pw-error').textContent = '合言葉を入力してください'; return; }
  S.pwChecking = true;
  $('pw-error').textContent = '';
  $('unlock-btn').textContent = '確認中…';
  try {
    const ok = await pingPw(pw);
    if (ok) {
      setPw(pw);
      S.unlocked = true;
      $('pw-input').value = '';
      showScreen();
      refreshAll();
      proceedUnlock(target);
    } else {
      $('pw-error').textContent = '合言葉が違います';
    }
  } catch {
    $('pw-error').textContent = 'サーバーに繋がりませんでした';
  } finally {
    S.pwChecking = false;
    $('unlock-btn').textContent = '開く';
  }
}
async function openPanel(id) {
  if (id === 'history') openHistory();
  else if (id === 'records') openRecords();
  else if (id === 'menu-mng') openMenuMng();
  else if (id === 'qr-mng') openQrMng();
}

/* ── セッション ── */
function startShift() {
  S.shift = true;
  sessionStorage.setItem('toriton_shift', '1');
  showScreen(); refreshAll();
}
async function finishShift() {
  const total = cashTotal(S.cashCounts);
  if (total > 0) await callRegi('cash_add', { type: 'close', total, counts: S.cashCounts });
  sessionStorage.removeItem('toriton_shift');
  S.shift = false; S.cart = {}; S.cashCounts = {};
  hide('cash-screen');
  showScreen();
}
function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  else document.documentElement.requestFullscreen().catch(() => alert('全画面にできませんでした'));
}

/* ── 描画 ── */
async function refreshAll() {
  try {
    await Promise.all([loadMaster(), loadQr(), loadTodaySales(), loadTodayOpen()]);
    renderMenuGrid(); renderCart(); renderGridPresets();
  } catch (e) {
    if (e.message === 'AUTH') { S.unlocked = false; showScreen(); }
  }
}
function renderSales() {
  $('sales-amount').textContent = yen(S.todaySales.total);
  $('sales-count').textContent = `(${S.todaySales.count}件)`;
  $('sales-display').hidden = !S.salesVisible;
}
function renderMenuGrid() {
  const area = $('menu-area');
  const gs = GRID_STYLE[S.grid] || GRID_STYLE[20];
  if (S.menu.length === 0) {
    area.innerHTML = '<div class="menu-empty">メニューが未登録です（📝メニュー管理で追加できます）</div>';
    return;
  }
  const order = {}; S.cats.forEach((c, i) => order[c.name] = i);
  const groups = new Map();
  for (const m of S.menu) {
    if (!groups.has(m.category)) groups.set(m.category, []);
    groups.get(m.category).push(m);
  }
  const sorted = [...groups.entries()].sort((a, b) =>
    (order[a[0]] ?? 99) - (order[b[0]] ?? 99) || a[0].localeCompare(b[0], 'ja'));
  area.innerHTML = sorted.map(([cat, items]) => `
    <div class="menu-cat"><h2>【${esc(cat)}】</h2>
      <div class="menu-grid cols-${gs.cols}">
        ${items.map(m => {
          const inCart = Object.values(S.cart).filter(c => c.srcId === m.id).reduce((s, c) => s + c.qty, 0);
          return `
          <button class="menu-item ${gs.card} ${m.available ? '' : 'soldout'}" data-id="${m.id}" ${m.available ? '' : 'disabled'}>
            <div class="m-name">${esc(m.name)}</div>
            <div class="m-price">${yen(m.price)}</div>
            ${m.available ? '' : '<span class="soldout-badge">売り切れ</span>'}
            ${inCart > 0 ? `<span class="qty-badge">×${inCart}</span>` : ''}
          </button>`;
        }).join('')}
      </div>
    </div>`).join('');
  area.querySelectorAll('.menu-item').forEach(btn => {
    btn.addEventListener('click', () => {
      const m = S.menu.find(x => x.id === Number(btn.dataset.id));
      if (m) addToCart(m);
    });
  });
}
function renderCart() {
  const box = $('cart-items');
  const items = Object.values(S.cart);
  box.innerHTML = items.length === 0
    ? '<div class="cart-empty">↓ 商品をタップすると入ります</div>'
    : items.map(c => `
      <div class="cart-item">
        <div class="name">${esc(c.name)}<div class="price">${yen(c.price)}</div></div>
        <div class="qty">
          <button data-dec="${c.key}">−</button><span>${c.qty}</span><button data-inc="${c.key}">＋</button>
        </div>
        <div class="sum">${yen(c.price * c.qty)}</div>
      </div>`).join('');
  box.querySelectorAll('[data-dec]').forEach(b => b.addEventListener('click', () => changeQty(b.dataset.dec, -1)));
  box.querySelectorAll('[data-inc]').forEach(b => b.addEventListener('click', () => changeQty(b.dataset.inc, +1)));
  $('cart-total').textContent = yen(cartTotal());
  $('btn-checkout').disabled = items.length === 0;
}
function addToCart(m) {
  const key = String(m.id);
  const c = S.cart[key];
  if (c) c.qty++;
  else S.cart[key] = { key, name: m.name, price: m.price, qty: 1, srcId: m.id };
  renderCart(); renderMenuGrid();
}
function changeQty(key, d) {
  const c = S.cart[key]; if (!c) return;
  c.qty += d;
  if (c.qty <= 0) delete S.cart[key];
  renderCart(); renderMenuGrid();
}
function cartTotal() { return Object.values(S.cart).reduce((s, c) => s + c.price * c.qty, 0); }
function cartQty() { return Object.values(S.cart).reduce((s, c) => s + c.qty, 0); }
function clearCart() {
  if (Object.keys(S.cart).length === 0) return;
  if (confirm('カートを空にしますか？')) { S.cart = {}; renderCart(); renderMenuGrid(); }
}
function renderGridPresets() {
  $('grid-presets').querySelectorAll('button').forEach(b => {
    b.style.cssText = Number(b.dataset.grid) === S.grid
      ? 'height:40px;border-radius:999px;background:#4A9BA8;color:#fff;font-weight:bold;'
      : 'height:40px;border-radius:999px;background:#f3f4f6;color:#4b5563;font-weight:bold;';
  });
}

/* ── お会計 ── */
function openCheckout() {
  if (Object.keys(S.cart).length === 0) return;
  S.pay = 0; S.payMode = 'denom';
  renderCheckout();
  show('checkout-screen');
}
function closeCheckout() { hide('checkout-screen'); }
function renderCheckout() {
  const items = Object.values(S.cart);
  $('pay-items').innerHTML = items.map(c =>
    `<div class="row"><span>${esc(c.name)}</span><span>× ${c.qty}</span></div>`).join('');
  $('pay-count').textContent = `${cartQty()} 点`;
  const total = cartTotal();
  $('pay-total').textContent = yen(total);
  $('pay-paid').textContent = yen(S.pay);
  const chEl = $('pay-change');
  const change = S.pay - total;
  if (S.pay === 0 || change < 0) {
    chEl.textContent = '-¥' + Math.abs(change).toLocaleString();
    chEl.className = 'v big red';
  } else {
    chEl.textContent = yen(change);
    chEl.className = 'v big';
  }
  $('checkout-done').disabled = S.pay <= 0 || change < 0;

  const center = $('pay-center');
  if (S.payMode === 'denom') {
    center.innerHTML = `
      <div class="denom-keys">
        ${[10000,500,5,5000,100,1,2000,50,'EXACT',1000,10,'CLEAR'].map((d) =>
          `<button class="${d === 'CLEAR' ? 'clear-key' : d === 'EXACT' ? 'exact-key' : ''}" data-denom="${d}">${d === 'CLEAR' ? 'CLEAR' : d === 'EXACT' ? 'ピッタリ' : d.toLocaleString()}</button>`
        ).join('')}
      </div>`;
  } else {
    center.innerHTML = `
      <div class="denom-keys">
        ${KEYS.map(k => `<button class="${k === '⌫' ? 'clear-key' : ''}" data-key="${k}">${k}</button>`).join('')}
      </div>
      <div class="keypad-extra"><button class="exact-btn" id="pay-exact">ピッタリ</button><button class="c-btn" id="pay-c">CLEAR</button></div>`;
  }

  center.querySelectorAll('[data-denom]').forEach(b => b.addEventListener('click', () => {
    const d = b.dataset.denom;
    if (d === 'CLEAR') S.pay = 0;
    else if (d === 'EXACT') S.pay = cartTotal();
    else S.pay += Number(d);
    renderCheckout();
  }));
  center.querySelectorAll('[data-key]').forEach(b => b.addEventListener('click', () => {
    S.pay = applyKey(S.pay, b.dataset.key);
    renderCheckout();
  }));
  const exact = center.querySelector('#pay-exact');
  if (exact) exact.addEventListener('click', () => { S.pay = cartTotal(); renderCheckout(); });
  const payC = center.querySelector('#pay-c');
  if (payC) payC.addEventListener('click', () => { S.pay = 0; renderCheckout(); });

  $('mode-denom').className = S.payMode === 'denom' ? 'active' : '';
  $('mode-keypad').className = S.payMode === 'keypad' ? 'active' : '';
}
function applyKey(cur, k) {
  let n = cur;
  if (k === '⌫') n = Math.floor(cur / 10);
  else if (k === '00') n = cur * 100;
  else n = cur * 10 + Number(k);
  return Math.max(0, Math.min(99999999, n));
}

async function completeSale() {
  const total = cartTotal();
  const change = S.pay - total;
  if (S.pay <= 0 || change < 0) return;
  const items = Object.values(S.cart).map(c => ({ name: c.name, price: c.price, qty: c.qty }));
  try {
    await callRegi('sale_add', { items, total, payment: S.pay, change });
  } catch (e) {
    alert(e.message === 'AUTH' ? '認証が切れました。画面を再読み込みしてください' : '会計の記録に失敗しました: ' + e.message);
    return;
  }
  closeCheckout();
  const match = S.qr.find(q => total >= q.min_amount && (q.max_amount === null || total < q.max_amount) && q.image_data);
  if (match) {
    $('qr-change').textContent = yen(change);
    $('qr-img').src = match.image_data;
    $('qr-text').innerHTML = `${esc(match.label)}のQRです<br>お客様にスマホでスキャンしてもらってください`;
    show('qr-overlay');
  } else {
    $('toast-change').textContent = yen(change);
    show('change-toast');
    setTimeout(() => hide('change-toast'), 2500);
  }
  S.cart = {}; renderCart(); renderMenuGrid();
  loadTodaySales();
}

/* ── 清算・入金 ── */
function cashTotal(counts) {
  return DENOMS.reduce((s, d) => s + d * (counts[d] || 0), 0);
}
function renderDenomList(elId, counts, sel, onPick) {
  const el = $(elId);
  el.innerHTML = DENOMS.map(d => `
    <button class="denom-row ${sel === d ? 'selected' : ''}" data-d="${d}">
      <span class="d-label">${d.toLocaleString()}円</span>
      <span class="d-qty">${counts[d] || 0}</span><span class="d-unit">枚</span>
      <span class="d-sum">${yen(d * (counts[d] || 0))}</span>
    </button>`).join('');
  el.querySelectorAll('[data-d]').forEach(b => b.addEventListener('click', () => onPick(Number(b.dataset.d))));
}
function renderKeypad(elId, counts, sel, onChange) {
  const el = $(elId);
  el.innerHTML = KEYS.map(k => `<button class="${k === '⌫' ? 'back-key' : ''}" data-k="${k}">${k}</button>`).join('');
  el.querySelectorAll('[data-k]').forEach(b => b.addEventListener('click', () => {
    const cur = counts[sel] || 0;
    counts[sel] = applyKey(cur, b.dataset.k);
    onChange();
  }));
}
function openCashScreen() {
  S.cashCounts = {}; S.cashSel = 10000;
  renderCashScreen();
  show('cash-screen');
}
function renderCashScreen() {
  renderDenomList('cash-denoms', S.cashCounts, S.cashSel, d => { S.cashSel = d; renderCashScreen(); });
  renderKeypad('cash-keypad', S.cashCounts, S.cashSel, renderCashScreen);
  const total = cashTotal(S.cashCounts);
  $('cash-total').textContent = yen(total);
  $('cash-sales').textContent = yen(S.todaySales.total);
  $('cash-open').textContent = S.todayOpen !== null ? yen(S.todayOpen) : '未記録';
  const diffEl = $('cash-diff');
  if (S.todayOpen === null) {
    diffEl.textContent = '入金未記録'; diffEl.className = 'v';
  } else {
    const diff = total - S.todayOpen - S.todaySales.total;
    if (diff === 0) { diffEl.textContent = '✔ ¥0（合っています）'; diffEl.className = 'v green'; }
    else if (diff > 0) { diffEl.textContent = `+¥${diff.toLocaleString()}（多い）`; diffEl.className = 'v red'; }
    else { diffEl.textContent = `-¥${Math.abs(diff).toLocaleString()}（足りない）`; diffEl.className = 'v red'; }
  }
}
async function saveCashRecord() {
  const total = cashTotal(S.cashCounts);
  if (total === 0) { alert('0円では記録できません'); return; }
  try {
    await callRegi('cash_add', { type: 'close', total, counts: S.cashCounts });
    alert('清算を記録しました');
  } catch (e) { alert('記録に失敗しました: ' + e.message); }
}
function openOpenCash() {
  S.openCounts = {}; S.openSel = 10000;
  renderOpenCash();
  show('open-cash-screen');
}
function renderOpenCash() {
  renderDenomList('open-cash-denoms', S.openCounts, S.openSel, d => { S.openSel = d; renderOpenCash(); });
  renderKeypad('open-cash-keypad', S.openCounts, S.openSel, renderOpenCash);
  $('open-cash-total').textContent = yen(cashTotal(S.openCounts));
}
async function saveOpenCash() {
  const total = cashTotal(S.openCounts);
  if (total === 0) { alert('0円では記録できません'); return; }
  try {
    await callRegi('cash_add', { type: 'open', total, counts: S.openCounts });
    alert('入金（釣銭準備）を記録しました');
    hide('open-cash-screen');
    loadTodayOpen();
  } catch (e) { alert('記録に失敗しました: ' + e.message); }
}

/* ── 販売履歴 ── */
async function openHistory() {
  const body = $('history-body');
  body.innerHTML = '<p style="color:#9ca3af;text-align:center;padding:32px 0;">読み込み中…</p>';
  let data;
  try {
    data = (await callRegi('sales_today', { start: startOfToday(), desc: true })).sales;
  } catch (e) { body.innerHTML = '<p style="color:#dc2626;">取得に失敗しました</p>'; return; }
  if (data.length === 0) {
    body.innerHTML = '<p style="color:#9ca3af;text-align:center;padding:32px 0;">本日の会計はまだありません</p>';
    return;
  }
  const total = data.reduce((s, r) => s + r.total, 0);
  body.innerHTML = `
    <div style="background:#f0fdf4;border-radius:12px;padding:12px 16px;margin-bottom:12px;display:flex;justify-content:space-between;">
      <span style="font-size:13px;color:#6b7280;">本日 ${data.length}件</span>
      <span style="font-size:20px;font-weight:bold;color:#15803d;">${yen(total)}</span>
    </div>
    ${data.map(s => `
      <div style="border:1px solid #e5e7eb;border-radius:12px;padding:12px 16px;margin-bottom:8px;">
        <div style="display:flex;justify-content:space-between;align-items:baseline;">
          <span style="font-weight:bold;color:#6b7280;">${new Date(s.created_at).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' })}</span>
          <span style="display:flex;gap:8px;align-items:center;">
            <span style="font-size:17px;font-weight:bold;">${yen(s.total)}</span>
            <button data-del="${s.id}" style="font-size:12px;padding:4px 8px;border-radius:8px;background:#f3f4f6;">🗑</button>
          </span>
        </div>
        <div style="font-size:13px;color:#6b7280;margin-top:4px;">
          ${(s.items || []).map(it => `${esc(it.name)}${it.qty > 1 ? ' ×' + it.qty : ''}`).join('、')}
        </div>
      </div>`).join('')}
    <button id="del-all-sales" style="width:100%;padding:12px;border-radius:12px;border:1px solid #fecaca;color:#dc2626;font-weight:bold;font-size:13px;margin-top:8px;">
      🗑 本日の記録をすべて削除（${data.length}件・${yen(total)}）
    </button>`;
  body.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', async () => {
    if (!confirm('この会計を削除しますか？')) return;
    await callRegi('sale_delete', { id: Number(b.dataset.del) });
    openHistory(); loadTodaySales();
  }));
  $('del-all-sales').addEventListener('click', async () => {
    if (!confirm(`本日の会計記録を ${data.length}件（${yen(total)}）すべて削除します。\n本当に削除してもよろしいですか？`)) return;
    await callRegi('sales_delete_all_today', { start: startOfToday() });
    openHistory(); loadTodaySales();
  });
}

/* ── 記録管理（本日分・商品別） ── */
const gramsOf = (name) => {
  const kg = name.match(/(\d+(?:\.\d+)?)\s*k(?:g)?\b/i);
  if (kg) return Math.round(parseFloat(kg[1]) * 1000);
  const g = name.match(/(\d+(?:\.\d+)?)\s*g\b/i);
  if (g) return parseFloat(g[1]);
  return 500;
};
function todayStr() { return new Date().toISOString().slice(0, 10); }
async function openRecords() {
  const body = $('records-body');
  body.innerHTML = '<p style="color:#9ca3af;text-align:center;padding:32px 0;">読み込み中…</p>';
  let sales;
  try {
    sales = (await callRegi('sales_today', { start: startOfToday() })).sales;
  } catch (e) { body.innerHTML = '<p style="color:#dc2626;">取得に失敗しました</p>'; return; }
  if (sales.length === 0) {
    body.innerHTML = '<p style="color:#9ca3af;text-align:center;padding:32px 0;">本日の会計はまだありません</p>';
    return;
  }
  const m = new Map();
  for (const s of sales) for (const it of (s.items || [])) {
    const c = m.get(it.name) || { qty: 0 };
    c.qty += it.qty; m.set(it.name, c);
  }
  const order = {}; S.menu.forEach((mi, i) => order[mi.name] = i);
  const sorted = [...m.entries()].map(([name, v]) => ({ name, qty: v.qty }))
    .sort((a, b) => (order[a.name] ?? 99999) - (order[b.name] ?? 99999) || a.name.localeCompare(b.name, 'ja'));
  let grams = 0, found = false;
  for (const it of sorted) if (it.name.includes('手羽先')) { grams += gramsOf(it.name) * it.qty; found = true; }
  const teba = found ? Math.round((grams / 500) * 10) / 10 : null;
  const rows = []; let pending = false;
  for (const it of sorted) {
    rows.push({ name: it.name, qty: it.qty });
    if (it.name.includes('手羽先')) pending = true;
    else if (pending && teba !== null) { rows.push({ name: '手羽先総数（500g換算）', qty: teba, total: true }); pending = false; }
  }
  if (pending && teba !== null) rows.push({ name: '手羽先総数（500g換算）', qty: teba, total: true });
  const total = sales.reduce((s, r) => s + r.total, 0);

  body.innerHTML = `
    <div style="background:#f0fdf4;border-radius:12px;padding:12px 16px;margin-bottom:14px;display:flex;justify-content:space-between;">
      <span style="font-size:13px;color:#6b7280;">本日 ${sales.length}件</span>
      <span style="font-size:20px;font-weight:bold;color:#15803d;">${yen(total)}</span>
    </div>
    <h3>売り上げ総数（商品ごとの個数）</h3>
    <table class="list" style="margin-bottom:16px;">
      <tr><th>商品名</th><th class="num">個数</th></tr>
      ${rows.map(r => `<tr style="${r.total ? 'background:#fff7ed;' : ''}">
        <td style="${r.total ? 'font-weight:bold;color:#c2410c;' : ''}">${esc(r.name)}</td>
        <td class="num" style="${r.total ? 'font-weight:bold;color:#c2410c;' : ''}">${r.qty}</td></tr>`).join('')}
    </table>
    <h3>💾 Excelで保存</h3>
    <p style="font-size:12px;color:#9ca3af;margin-bottom:10px;">その日の分だけを1ファイルにまとめます。</p>
    <button class="btn" style="width:100%;background:#16a34a;color:#fff;padding:14px;" id="btn-excel">
      📊 Excelで保存（toriton_売り上げ総数_日付.xlsx）
    </button>`;
  $('btn-excel').addEventListener('click', () => {
    const aoa = [[`売り上げ総数（${todayStr()}）`], [], ['商品名', '個数']];
    for (const r of rows) aoa.push([r.name, r.qty]);
    aoa.push([], ['会計件数', sales.length], ['本日の売上（円）', total]);
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = [{ wch: 26 }, { wch: 10 }];
    XLSX.utils.book_append_sheet(wb, ws, '売り上げ総数');
    XLSX.writeFile(wb, `toriton_売り上げ総数_${todayStr()}.xlsx`);
  });
}

/* ── メニュー管理 ── */
async function openMenuMng() {
  const body = $('menu-mng-body');
  await loadMaster();
  body.innerHTML = `
    <h3>品目の編集</h3>
    ${S.menu.map(m => m.id === S.editingMenu ? `
      <div class="form-grid" style="background:#fff7ed;border-radius:12px;padding:10px;margin-bottom:6px;">
        <select id="edit-cat">${S.cats.map(c => `<option value="${esc(c.name)}" ${c.name === m.category ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
        <input id="edit-name" value="${esc(m.name)}" placeholder="品名 *">
        <input id="edit-price" type="number" value="${m.price}" placeholder="価格（円）*">
        <input id="edit-sort" type="number" value="${m.sort_no}" placeholder="表示順">
        <div class="full" style="display:flex;gap:8px;">
          <button class="btn btn-primary" data-save-menu="${m.id}" style="flex:1;padding:10px;">保存</button>
          <button class="btn btn-gray" data-cancel-menu="1" style="flex:1;padding:10px;">キャンセル</button>
        </div>
      </div>` : `
      <div class="mng-row">
        <div class="name" data-edit-menu="${m.id}" style="cursor:pointer;text-decoration:underline dotted #fdba74;">✏️ ${esc(m.name)}<div class="cat">${esc(m.category)}</div></div>
        <input type="number" value="${m.price}" data-price="${m.id}">
        <button class="toggle ${m.available ? 'on' : 'off'}" data-avail="${m.id}">${m.available ? '販売中' : '売り切れ'}</button>
        <button class="del" data-del-menu="${m.id}">🗑</button>
      </div>`).join('') || '<p style="color:#9ca3af;font-size:13px;">メニューがありません</p>'}
    <h3 style="margin-top:18px;">品目の追加</h3>
    <div class="form-grid">
      <select id="new-cat">${S.cats.map(c => `<option value="${esc(c.name)}">${esc(c.name)}</option>`).join('')}</select>
      <input id="new-name" placeholder="品名 *">
      <input id="new-price" type="number" placeholder="価格（円）*">
      <input id="new-sort" type="number" placeholder="表示順（空欄で最後）">
    </div>
    <button class="btn btn-primary" style="margin-top:10px;" id="btn-add-menu">追加する</button>
    <h3 style="margin-top:18px;">🏷 カテゴリの追加</h3>
    <p style="font-size:11px;color:#9ca3af;margin-bottom:6px;">現在: ${S.cats.map(c => c.name).join('・') || 'なし'}</p>
    <div style="display:flex;gap:8px;">
      <input id="new-category" placeholder="新しいカテゴリ名" style="flex:1;border:1px solid #d1d5db;border-radius:10px;padding:10px 12px;font-size:14px;">
      <button class="btn btn-primary" id="btn-add-cat">追加</button>
    </div>`;
  body.querySelectorAll('[data-edit-menu]').forEach(el => el.addEventListener('click', () => {
    S.editingMenu = Number(el.dataset.editMenu);
    openMenuMng();
  }));
  body.querySelectorAll('[data-cancel-menu]').forEach(b => b.addEventListener('click', () => {
    S.editingMenu = null;
    openMenuMng();
  }));
  body.querySelectorAll('[data-save-menu]').forEach(b => b.addEventListener('click', async () => {
    const id = Number(b.dataset.saveMenu);
    const name = $('edit-name').value.trim();
    const price = Number($('edit-price').value);
    const sort = $('edit-sort').value ? Number($('edit-sort').value) : 999;
    if (!name) { alert('品名を入力してください'); return; }
    if (isNaN(price) || price < 0) { alert('価格は0以上の数値で'); return; }
    const r = await callRegi('menu_update', { id, category: $('edit-cat').value, name, price, sort_no: sort });
    if (r.error) { alert(r.error.includes('duplicate') ? '同じカテゴリに同じ品名が既にあります' : '保存に失敗: ' + r.error); return; }
    S.editingMenu = null;
    openMenuMng(); renderMenuGrid();
  }));
  body.querySelectorAll('[data-price]').forEach(inp => inp.addEventListener('change', async () => {
    const v = Number(inp.value);
    if (isNaN(v) || v < 0) { alert('0以上の数値で'); return; }
    await callRegi('menu_update', { id: Number(inp.dataset.price), price: v });
    openMenuMng();
  }));
  body.querySelectorAll('[data-avail]').forEach(b => b.addEventListener('click', async () => {
    const m = S.menu.find(x => x.id === Number(b.dataset.avail));
    await callRegi('menu_update', { id: m.id, available: !m.available });
    openMenuMng();
  }));
  body.querySelectorAll('[data-del-menu]').forEach(b => b.addEventListener('click', async () => {
    const m = S.menu.find(x => x.id === Number(b.dataset.delMenu));
    if (!confirm(`「${m.name}」を削除しますか？`)) return;
    await callRegi('menu_delete', { id: m.id });
    openMenuMng(); renderMenuGrid();
  }));
  $('btn-add-menu').addEventListener('click', async () => {
    const name = $('new-name').value.trim();
    const price = Number($('new-price').value);
    if (!name) { alert('品名を入力'); return; }
    if (isNaN(price) || price < 0) { alert('価格は0以上'); return; }
    const sort = $('new-sort').value ? Number($('new-sort').value) : 999;
    const r = await callRegi('menu_add', { category: $('new-cat').value, name, price, sort_no: sort });
    if (r.error) { alert(r.error.includes('duplicate') ? '同じ品名が既にあります' : '追加に失敗: ' + r.error); return; }
    openMenuMng(); renderMenuGrid();
  });
  $('btn-add-cat').addEventListener('click', async () => {
    const name = $('new-category').value.trim();
    if (!name) { alert('カテゴリ名を入力'); return; }
    const last = S.cats.length ? Math.max(...S.cats.map(c => c.sort_no)) : 0;
    const r = await callRegi('cat_add', { name, sort_no: last + 1 });
    if (r.error) { alert('追加に失敗: ' + r.error); return; }
    openMenuMng();
  });
}

/* ── QR設定 ── */
async function openQrMng() {
  const body = $('qr-mng-body');
  await loadQr();
  const rangeText = (q) => q.max_amount === null ? `${yen(q.min_amount)}以上` : `${yen(q.min_amount)}〜${yen(q.max_amount - 1)}`;
  body.innerHTML = `
    <p style="font-size:12px;color:#6b7280;line-height:1.5;margin-bottom:12px;">
      会計が完了したとき、お会計金額が当てはまる帯のQRコードを表示します。</p>
    <h3>登録済みのQR</h3>
    ${S.qr.map(q => `
      <div class="mng-row">
        ${q.image_data
          ? `<img src="${q.image_data}" alt="">`
          : `<div class="no-img">画像<br>未設定</div>`}
        <div class="name">${esc(q.label)}${q.image_data ? '' : ' <span style="font-size:10px;background:#ffedd5;color:#c2410c;padding:1px 6px;border-radius:999px;">枠のみ</span>'}<div class="cat">${rangeText(q)}の会計で表示</div></div>
        <label class="set-img ${q.image_data ? 'has' : ''}" style="cursor:pointer;">${q.image_data ? '🖼 差替' : '🖼 設定'}
          <input type="file" accept="image/*" data-img="${q.id}" hidden>
        </label>
        <button class="del" data-del-qr="${q.id}">🗑</button>
      </div>`).join('') || '<p style="color:#9ca3af;font-size:13px;">登録がありません</p>'}
    <h3 style="margin-top:18px;">QRの追加</h3>
    <div class="form-grid">
      <input id="qr-label" placeholder="ラベル（例: 1000円台）*">
      <input id="qr-sort" type="number" placeholder="表示順（空欄で最後）">
      <input id="qr-min" type="number" placeholder="下限金額 * 例: 1000">
      <input id="qr-max" type="number" placeholder="上限金額（空欄=なし）">
      <div class="full"><label class="file-label">📄 QRコード画像を選ぶ
        <input type="file" id="qr-file" accept="image/*" hidden></label>
        <div id="qr-preview" style="margin-top:6px;"></div>
      </div>
    </div>
    <button class="btn btn-primary" style="margin-top:10px;" id="btn-add-qr">追加する</button>`;
  let qrImageData = null;
  $('qr-file').addEventListener('change', (e) => {
    const f = e.target.files[0]; if (!f) return;
    if (f.size > 3 * 1024 * 1024) { alert('3MBまで'); return; }
    const r = new FileReader();
    r.onload = () => {
      qrImageData = String(r.result);
      $('qr-preview').innerHTML = `<img src="${qrImageData}" style="width:72px;height:72px;object-fit:contain;border-radius:8px;background:#f9fafb;">`;
    };
    r.readAsDataURL(f);
  });
  body.querySelectorAll('[data-img]').forEach(inp => inp.addEventListener('change', (e) => {
    const f = e.target.files[0]; if (!f) return;
    const r = new FileReader();
    r.onload = async () => {
      await callRegi('qr_update', { id: Number(inp.dataset.img), image_data: String(r.result) });
      openQrMng();
    };
    r.readAsDataURL(f);
  }));
  body.querySelectorAll('[data-del-qr]').forEach(b => b.addEventListener('click', async () => {
    const q = S.qr.find(x => x.id === Number(b.dataset.delQr));
    if (!confirm(`「${q.label}」を削除しますか？`)) return;
    await callRegi('qr_delete', { id: q.id });
    openQrMng();
  }));
  $('btn-add-qr').addEventListener('click', async () => {
    const label = $('qr-label').value.trim();
    const min = Number($('qr-min').value);
    const maxRaw = $('qr-max').value;
    if (!label) { alert('ラベルを入力'); return; }
    if (isNaN(min) || min < 0) { alert('下限金額を0以上で'); return; }
    if (!qrImageData) { alert('画像を選んでください'); return; }
    const max = maxRaw === '' ? null : Number(maxRaw);
    if (max !== null && max <= min) { alert('上限は下限より大きく'); return; }
    const sort = $('qr-sort').value ? Number($('qr-sort').value) : 999;
    const r = await callRegi('qr_add', { label, min_amount: min, max_amount: max, image_data: qrImageData, sort_no: sort });
    if (r.error) { alert('追加に失敗: ' + r.error); return; }
    openQrMng();
  });
}

/* ── ユーティリティ ── */
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/* ── 起動 ── */
document.addEventListener('DOMContentLoaded', () => {
  if (getPw()) S.unlocked = true;
  if (sessionStorage.getItem('toriton_shift') === '1') S.shift = true;
  showScreen();
  if (S.unlocked) refreshAll();

  $('unlock-btn').addEventListener('click', () => unlock('register'));
  $('pw-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') unlock('register'); });
  document.querySelectorAll('[data-unlock]').forEach(b =>
    b.addEventListener('click', () => unlock(b.dataset.unlock)));

  $('btn-start-shift').addEventListener('click', startShift);
  $('btn-start-fullscreen').addEventListener('click', toggleFullscreen);
  $('btn-fullscreen').addEventListener('click', toggleFullscreen);
  $('btn-reload').addEventListener('click', () => location.reload());

  $('sales-toggle').addEventListener('click', () => { S.salesVisible = !S.salesVisible; renderSales(); });

  $('btn-burger').addEventListener('click', () => show('menu-overlay'));
  $('btn-clear-cart').addEventListener('click', clearCart);
  $('btn-checkout').addEventListener('click', openCheckout);
  $('checkout-close').addEventListener('click', closeCheckout);
  $('checkout-back').addEventListener('click', closeCheckout);
  $('checkout-done').addEventListener('click', completeSale);
  $('mode-denom').addEventListener('click', () => { S.payMode = 'denom'; S.pay = 0; renderCheckout(); });
  $('mode-keypad').addEventListener('click', () => { S.payMode = 'keypad'; S.pay = 0; renderCheckout(); });
  // （お会計のテンキーは中央に統合済み・参照なし）

  $('qr-close').addEventListener('click', () => hide('qr-overlay'));

  $('btn-end-shift').addEventListener('click', () => { hide('menu-overlay'); openCashScreen(); });
  $('cash-back').addEventListener('click', () => hide('cash-screen'));
  $('cash-save').addEventListener('click', saveCashRecord);
  $('cash-end').addEventListener('click', async () => {
    if (!confirm('販売を終了しますか？\n（本日の記録はそのまま残ります）')) return;
    await finishShift();
  });

  $('open-cash-close').addEventListener('click', () => hide('open-cash-screen'));
  $('open-cash-back').addEventListener('click', () => hide('open-cash-screen'));
  $('open-cash-save').addEventListener('click', saveOpenCash);
  $('open-cash-keypad-c').addEventListener('click', () => { S.openCounts[S.openSel] = 0; renderOpenCash(); });
  $('open-cash-keypad-ok').addEventListener('click', () => {
    const i = DENOMS.indexOf(S.openSel);
    if (i < DENOMS.length - 1) { S.openSel = DENOMS[i + 1]; renderOpenCash(); }
  });

  document.querySelectorAll('[data-open]').forEach(b => b.addEventListener('click', () => {
    hide('menu-overlay');
    openPanel(b.dataset.open);
    show(b.dataset.open);
  }));
  document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => hide(b.dataset.close)));

  $('grid-presets').querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
    S.grid = Number(b.dataset.grid);
    localStorage.setItem('toriton_grid', String(S.grid));
    renderGridPresets(); renderMenuGrid();
  }));
});
