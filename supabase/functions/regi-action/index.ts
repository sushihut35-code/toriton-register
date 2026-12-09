// 鳥とんレジ 統合アクション（合言葉認証つき）
// anon からの直接アクセスを禁止した regi_* テーブルの唯一の入口。
// リクエスト: { password, action, payload }
// Secrets に REGI_PASSWORD を登録しておくこと。

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const CORS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Content-Type': 'application/json',
};

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: CORS });
}

// "2026-12-09" → 日本時間その日の0時〜翌0時（ISO）
function jstDayRange(d: string): { start: string; end: string } {
  const start = new Date(d + 'T00:00:00+09:00');
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return { start: start.toISOString(), end: end.toISOString() };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });

  try {
    const { password, action, payload } = await req.json();
    const expected = Deno.env.get('REGI_PASSWORD');
    if (!expected) return json({ error: 'REGI_PASSWORD未設定' }, 500);
    if (password !== expected) return json({ error: '合言葉が違います' }, 401);

    const supa = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    );
    const p = payload || {};
    const T = {
      cat: 'regi_categories', menu: 'regi_menu_items',
      sales: 'regi_sales_log', qr: 'regi_qr_settings', cash: 'regi_cash_counts',
    };

    switch (action) {
      case 'ping':
        return json({ ok: true });

      case 'menu_list': {
        const [cats, menu] = await Promise.all([
          supa.from(T.cat).select('*').order('sort_no').order('id'),
          supa.from(T.menu).select('*').order('sort_no').order('id'),
        ]);
        return json({ cats: cats.data || [], menu: menu.data || [] });
      }
      case 'menu_update': {
        const { id, ...fields } = p;
        const r = await supa.from(T.menu).update(fields).eq('id', id);
        return json({ ok: !r.error, error: r.error?.message });
      }
      case 'menu_add': {
        const r = await supa.from(T.menu).insert(p);
        return json({ ok: !r.error, error: r.error?.message });
      }
      case 'menu_delete': {
        const r = await supa.from(T.menu).delete().eq('id', p.id);
        return json({ ok: !r.error });
      }
      case 'cat_add': {
        const r = await supa.from(T.cat).insert(p);
        return json({ ok: !r.error, error: r.error?.message });
      }

      case 'sale_add': {
        const r = await supa.from(T.sales).insert(p);
        return json({ ok: !r.error, error: r.error?.message });
      }
      case 'sales_today': {
        const r = await supa.from(T.sales).select('*')
          .gte('created_at', p.start).order('created_at', { ascending: p.desc ? false : true });
        return json({ sales: r.data || [] });
      }
      case 'sale_delete': {
        const r = await supa.from(T.sales).delete().eq('id', p.id);
        return json({ ok: !r.error });
      }
      case 'sales_delete_all_today': {
        const r = await supa.from(T.sales).delete().gte('created_at', p.start);
        return json({ ok: !r.error });
      }

      // ── 台帳 ──
      case 'sales_all': {
        const r = await supa.from(T.sales).select('total, items, created_at')
          .order('created_at', { ascending: true });
        return json({ sales: r.data || [] });
      }
      case 'sales_delete_days': {
        for (const d of p.dates as string[]) {
          const { start, end } = jstDayRange(d);
          await supa.from(T.sales).delete().gte('created_at', start).lt('created_at', end);
        }
        return json({ ok: true });
      }
      case 'sales_delete_all': {
        const r = await supa.from(T.sales).delete().gte('id', 0);
        return json({ ok: !r.error });
      }

      // ── QR ──
      case 'qr_list': {
        const r = await supa.from(T.qr).select('*').order('sort_no').order('min_amount');
        return json({ qr: r.data || [] });
      }
      case 'qr_update': {
        const { id, ...fields } = p;
        const r = await supa.from(T.qr).update(fields).eq('id', id);
        return json({ ok: !r.error });
      }
      case 'qr_add': {
        const r = await supa.from(T.qr).insert(p);
        return json({ ok: !r.error, error: r.error?.message });
      }
      case 'qr_delete': {
        const r = await supa.from(T.qr).delete().eq('id', p.id);
        return json({ ok: !r.error });
      }

      // ── 現金 ──
      case 'cash_add': {
        const r = await supa.from(T.cash).insert(p);
        return json({ ok: !r.error });
      }
      case 'cash_today_open': {
        const r = await supa.from(T.cash).select('total')
          .eq('type', 'open').gte('created_at', p.start)
          .order('created_at', { ascending: false }).limit(1);
        return json({ open: r.data && r.data.length ? r.data[0].total : null });
      }

      default:
        return json({ error: '不明なアクション: ' + action }, 400);
    }
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
