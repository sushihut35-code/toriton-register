-- ============================================
-- 鳥とんレジ セキュリティロック（B案）
-- このSQLを実行すると、anon からの直接アクセスができなくなり、
//  エッジ関数（regi-action）経由のみになる
-- ============================================

-- anonの全許可ポリシーを撤去
drop policy if exists "regi full access" on public.regi_categories;
drop policy if exists "regi full access" on public.regi_menu_items;
drop policy if exists "regi full access" on public.regi_sales_log;
drop policy if exists "regi full access" on public.regi_qr_settings;
drop policy if exists "regi full access" on public.regi_cash_counts;

-- （RLSは有効のまま＝ポリシーが無いのでanonは何もできない状態）
