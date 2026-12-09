'use strict';
/* 日次台帳（Supabaseのregi_sales_logから直接集計・PC・タブレットどこでも開ける） */

const SUPA = supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY);
const $ = (id) => document.getElementById(id);
const yen = (n) => '¥' + Number(n || 0).toLocaleString();

let allEntries = [];   // {date, total, count, items}
let from = '', to = '';

async function loadAll() {
  $('btn-reload').textContent = '読み込み中…';
  const { data, error } = await SUPA.from('regi_sales_log')
    .select('total, items, created_at').order('created_at', { ascending: true });
  $('btn-reload').textContent = '🔄 読み込む';
  if (error) { alert('読み込みに失敗しました: ' + error.message); return; }

  // 日付ごとに集計
  const m = new Map();
  for (const r of data || []) {
    const d = new Date(r.created_at);
    const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const cur = m.get(date) || { total: 0, count: 0, items: 0 };
    cur.total += r.total;
    cur.count += 1;
    // 売上個数（手羽先総数換算行は存在しない生データなのでそのまま合計）
    for (const it of (r.items || [])) cur.items += it.qty;
    m.set(date, cur);
  }
  allEntries = [...m.entries()].map(([date, v]) => ({ date, ...v })).sort((a, b) => a.date.localeCompare(b.date));
  render();
}

function filtered() {
  return allEntries.filter(e => (!from || e.date >= from) && (!to || e.date <= to));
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

  // 月別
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

  // 日次表
  $('daily-body').innerHTML = es.map(e => `
    <tr>
      <td style="font-weight:500;">${e.date}</td>
      <td class="num" style="font-weight:bold;color:#15803d;">${yen(e.total)}</td>
      <td class="num">${e.count}回</td>
      <td class="num">${e.items}個</td>
    </tr>`).join('') + (es.length ? `
    <tr style="border-top:2px solid #d1d5db;background:#f9fafb;font-weight:bold;">
      <td>合計</td><td class="num" style="color:#15803d;">${yen(gT)}</td>
      <td class="num">${gC}回</td><td class="num">${gI}個</td>
    </tr>` : '');

  // Excel出力ボタン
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
  $('range-from').addEventListener('change', e => { from = e.target.value; render(); });
  $('range-to').addEventListener('change', e => { to = e.target.value; render(); });
  $('range-clear').addEventListener('click', () => { from = ''; to = ''; $('range-from').value = ''; $('range-to').value = ''; render(); });
  $('btn-reload').addEventListener('click', loadAll);
  loadAll();
});
