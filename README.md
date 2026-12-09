# 鳥とん レジ（toriton-register）

タブレット単体で動くレジアプリ。静的HTML + Supabase（クラウドDB）。
PCは不要（電源すら入っていなくてよい）。タブレットとネットがあれば営業できる。

## ページ

| URL | 用途 |
|---|---|
| `/` | レジ本体（販売開始〜商品タップ〜お会計〜清算〜終了） |
| `/ledger.html` | 日次台帳（売上は自動でクラウドに蓄積・期間指定・月別集計・Excel出力） |

## 仕組み

- ビルド不要の完全静的サイト（GitHub PagesでHTTPS配信）
- データは Supabase の `regi_*` テーブルに保存（toriton-takeoutと同じプロジェクト）
- 販売終了のたびに手作業なし——売上は会計のたびにクラウドへ即保存される
- PWA対応（HTTPSなので本物の「ホーム画面追加→常時全画面起動」ができる）

## セットアップ

1. Supabase SQLエディタでテーブル作成SQLを実行（regi_categories / regi_menu_items / regi_sales_log / regi_qr_settings / regi_cash_counts）
2. GitHub Pages を main ブランチ / ルートで有効化
3. タブレットで `https://sushihut35-code.github.io/toriton-register/` を開いて「ホーム画面に追加」
