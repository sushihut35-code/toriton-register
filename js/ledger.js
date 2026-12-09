'use strict';
/* 日次台帳（合言葉ゲート＋エッジ関数経由でSupabaseのデータにアクセス） */

const $ = (id) => document.getElementById(id);
const yen = (n) => '¥' + Number(n || 0).toLocaleString();

let allEntries = [];
let from = '', to = '';
const selected = new Set();
let authed = false;

/* ── 合言葉ゲート ── */
async function tryAuth() {
  const pw = $('ledger-pw-input').value;
  if (!pw.trim()) { $('ledger-pw-error').textContent = '合言葉を入力してください'; return; }
  $('ledger-pw-error').textContent = '';
  $('ledger-pw-btn').textContent = '確認中…';
  try {
    const ok = await pingPw(pw);
    if (ok) {
      setPw(pw);
      authed = true;
      $('ledger-gate').hidden = true;
      $('ledger-main').hidden = false;
      loadAll();
    } else {
      $('ledger-pw-error').textContent = '合言葉が違います';
    }
  } catch {
    $('ledger-pw-error').textContent = 'サーバーに繋がりませんでした';
  } finally {
    $('ledger-pw-btn').textContent = '開く';
  }
}

/* ── データ読み込み ── */
async function loadAll() {
  $('btn-reload').textContent = '読み込み中…';
  try {
    const { sales } = await callRegi('sales_all');
    const m = new Map();
    for (const r of sales) {
      const d = new Date(r.created_at);
      const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const cur = m.get(date) || { total: 0, count: 0, items: 0 };
      cur.total += r.total; cur.count += 1;
      for (const it of (r.items || [])) cur.items += it.qty;
      m.set(date, cur);
    }
    allEntries = [...m.entries()].map(([date, v]) => ({ date, ...v })).sort((a, b) => a.date.localeCompare(b.date));
    render();
  } catch (e) {
    if (e.message === 'AUTH') {
      authed = false;
      $('ledger-gate').hidden = false;
      $('ledger-main').hidden = true;
    } else {
      alert('読み込みに失敗しました: ' + e.message);
    }
  } finally {
    $('btn-reload').textContent = '🔄 読み込む';
  }
}

function filtered() {
  return allEntries.filter(e => (!from || e.date >= from) && (!to || e.date <= to));
}

function updateDeleteButtons(es) {
  const btn = $('btn-del-selected');
  if (btn) {
    btn.textContent = selected.size > 0
      ? `🗑 選択した日付を削除（${selected.size}日）`
      : '🗑 選択した日付を削除';
    btn.disabled = selected.size === 0;
  }
}

async function deleteDays(dates) {
  await callRegi('sales_delete_days', { dates });
  selected.clear();
  await loadAll();
}

function render() {
  const es = filtered();
  const gT = es.reduce((s, e) => s + e.total, 0);
  const gC = es.reduce((s, e) => s + e.count, 0);
  const gI = es.reduce((s, e) => s + e.items, 0);

  $('stat-days').textContent = es.length;
  $('stat-total').textContent = yen(gT);
  $('stat-count').textContent = gC + '回';
  $('stat-items').textContent = gI + '個';
  $('stat-avg').textContent = yen(Math.round(gT / Math.max(1, es.length)));

  const mm = new Map();
  for (const e of es) {
    const mo = e.date.slice(0, 7);
    const cur = mm.get(mo) || { total: 0, count: 0, items: 0, days: 0 };
    cur.total += e.total; cur.count += e.count; cur.items += e.items; cur.days += 1;
    mm.set(mo, cur);
  }
  const monthly = [...mm.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  const maxT = Math.max(1, ...monthly.map(x => x[1].total));
  $('monthly-bars').innerHTML = monthly.map(([mo, v]) => `
    <div class="month-bar-row">
      <span class="m">${mo}</span>
      <div class="bar"><div style="width:${(v.total / maxT) * 100}%"></div></div>
      <span class="amt">${yen(v.total)}</span>
      <span class="sub">${v.days}日・${v.items}個</span>
    </div>`).join('') || '<p style="color:#9ca3af;font-size:13px;">データがありません</p>';

  $('daily-body').innerHTML = es.map(e => `
    <tr>
      <td style="width:32px;"><input type="checkbox" data-check="${e.date}" ${selected.has(e.date) ? 'checked' : ''}></td>
      <td style="font-weight:500;">${e.date}</td>
      <td class="num" style="font-weight:bold;color:#15803d;">${yen(e.total)}</td>
      <td class="num">${e.count}回</td>
      <td class="num">${e.items}個</td>
      <td style="width:40px;"><button data-delday="${e.date}" title="${e.date}を削除" style="font-size:12px;padding:4px 8px;border-radius:8px;background:#f3f4f6;">🗑</button></td>
    </tr>`).join('') + (es.length ? `
    <tr style="border-top:2px solid #d1d5db;background:#f9fafb;font-weight:bold;">
      <td></td><td>合計</td><td class="num" style="color:#15803d;">${yen(gT)}</td>
      <td class="num">${gC}回</td><td class="num">${gI}個</td><td></td>
    </tr>` : '');

  document.querySelectorAll('[data-check]').forEach(cb => cb.addEventListener('change', () => {
    if (cb.checked) selected.add(cb.dataset.check);
    else selected.delete(cb.dataset.check);
    updateDeleteButtons(es);
  }));
  document.querySelectorAll('[data-delday]').forEach(b => b.addEventListener('click', async () => {
    const d = b.dataset.delday;
    const e = es.find(x => x.date === d);
    if (!confirm(`${d} の記録（${e.count}件・${yen(e.total)}）を削除しますか？`)) return;
    await deleteDays([d]);
  }));

  if (!$('delete-controls')) {
    const div = document.createElement('div');
    div.id = 'delete-controls';
    div.style.cssText = 'display:flex;gap:8px;margin-top:10px;';
    div.innerHTML = `
      <button id="btn-del-selected" class="btn" style="flex:1;background:#f3f4f6;color:#374151;font-size:13px;">🗑 選択した日付を削除</button>
      <button id="btn-del-all" class="btn" style="flex:1;background:#fef2f2;color:#dc2626;border:1px solid #fecaca;font-size:13px;">🗑 すべての記録を削除</button>`;
    $('btn-excel').before(div);
    $('btn-del-selected').addEventListener('click', async () => {
      if (selected.size === 0) { alert('日付にチェックを入れてください'); return; }
      const days = [...selected];
      if (!confirm(`選択した ${days.length}日分（${days.join('、')}）の記録を削除しますか？`)) return;
      await deleteDays(days);
    });
    $('btn-del-all').addEventListener('click', async () => {
      if (!confirm(`【注意】クラウドに保存されている全ての会計記録（${allEntries.length}日分）を削除します。\n本当に削除してもよろしいですか？`)) return;
      if (!confirm('本当に全削除しますか？この操作は取り消せません。')) return;
      await callRegi('sales_delete_all');
      selected.clear();
      await loadAll();
    });
  }
  updateDeleteButtons(es);

  $('btn-excel').onclick = () => {
    const wb = XLSX.utils.book_new();
    const daily = [['日付', '売上金額（円）', '会計回数', '売上個数']];
    for (const e of es) daily.push([e.date, e.total, e.count, e.items]);
    daily.push([], ['合計', gT, gC, gI]);
    const ws1 = XLSX.utils.aoa_to_sheet(daily);
    ws1['!cols'] = [{ wch: 14 }, { wch: 14 }, { wch: 10 }, { wch: 10 }];
    XLSX.utils.book_append_sheet(wb, ws1, '日次台帳');
    const mo = [['年月', '売上金額（円）', '会計回数', '売上個数', '営業日数', '1日平均売上（円）']];
    for (const [k, v] of monthly) mo.push([k, v.total, v.count, v.items, v.days, Math.round(v.total / v.days)]);
    mo.push([], ['合計', gT, gC, gI, es.length, Math.round(gT / Math.max(1, es.length))]);
    const ws2 = XLSX.utils.aoa_to_sheet(mo);
    ws2['!cols'] = [{ wch: 10 }, { wch: 14 }, { wch: 10 }, { wch: 10 }, { wch: 10 }, { wch: 16 }];
    XLSX.utils.book_append_sheet(wb, ws2, '月別集計');
    XLSX.writeFile(wb, 'toriton_日次台帳.xlsx');
  };
}

document.addEventListener('DOMContentLoaded', () => {
  $('ledger-pw-btn').addEventListener('click', tryAuth);
  $('ledger-pw-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') tryAuth(); });

  // 既に合言葉がある（同一タブで再訪）場合はそのまま開く
  if (getPw()) {
    authed = true;
    $('ledger-gate').hidden = true;
    $('ledger-main').hidden = false;
    loadAll();
  }

  $('range-from').addEventListener('change', e => { from = e.target.value; if (authed) render(); });
  $('range-to').addEventListener('change', e => { to = e.target.value; if (authed) render(); });
  $('range-clear').addEventListener('click', () => { from = ''; to = ''; $('range-from').value = ''; $('range-to').value = ''; if (authed) render(); });
  $('btn-reload').addEventListener('click', () => { if (authed) loadAll(); });
});
