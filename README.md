# Knowledge Library

LearnForge などで生成した自己完結型の学習用HTMLコンテンツを蓄積・検索・閲覧・公開するための、個人向けナレッジポータルです。

PC やスマートフォンからいつでも閲覧でき、Google Antigravity 上で「記事の生成 → 品質検証 → ライブラリ登録 → 自動公開」までを一貫して実行できます。

## 主な特徴

- **LearnForge との疎結合連携**：LearnForge 本体のコード・スキル・設計規約・生成物を一切変更せず、独立したエージェントシステムとしてそのまま利用します。
- **ゼロ依存・決定論的パイプライン**：メタデータ管理、SHA-256 重複・改ざん検出、インデックス生成（`public/articles.json`）、整合性検証を Node.js 標準ライブラリのみで実装しています。
- **快適なポータルUI**：キーワード検索（タイトル・概要・カテゴリ・タグ）、カテゴリ／タグ絞り込み、並び替え、新着表示、カード／リスト切替、ライト／ダークモード、スマートフォン片手操作に対応しています。
- **無料枠でのセキュアな自動配信**：GitHub Private リポジトリ ＋ Cloudflare Workers Static Assets ＋ Workers Builds ＋ Cloudflare Access により、PC を起動していなくてもスマートフォンから安全に閲覧できます。

## リポジトリ構成

```text
knowledge-library/
├── README.md                          # 本ドキュメント
├── AGENTS.md                          # Knowledge Library 固有のエージェント運用ルール
├── package.json                       # npm スクリプト定義（依存パッケージなし）
├── wrangler.jsonc                     # Cloudflare Workers Static Assets 配信設定
├── .github/workflows/ci.yml           # GitHub Actions 品質検証ワークフロー
├── .agents/
│   └── skills/
│       ├── learn-and-publish/SKILL.md # LearnForge生成〜登録・公開オーケストレーション
│       └── library-import/SKILL.md    # 既存HTMLの取り込み・メタデータ補完・検証・公開
├── config/
│   ├── library.config.json            # 共通設定（相対パスベース）
│   └── library.local.example.json     # 環境固有設定のテンプレート
├── data/
│   └── articles/                      # メタデータ正本（SSOT: <id>.json）
├── docs/
│   ├── ARCHITECTURE.md                # アーキテクチャ・責務分担・データ設計
│   └── OPERATIONS.md                  # 初期設定・Cloudflare設定・日常運用・復旧手順
├── public/                            # Cloudflare Workers Static Assets 配信対象
│   ├── index.html                     # ポータルトップページ
│   ├── 404.html                       # 404ページ
│   ├── _headers                       # セキュリティ・キャッシュヘッダー
│   ├── articles.json                  # 自動生成インデックス（手動編集禁止）
│   ├── articles/                      # 取り込み済み学習HTML（<id>/index.html）
│   └── assets/                        # ポータル用 CSS / JS / アイコン
├── scripts/
│   ├── lib/                           # 設定・スキーマ検証・抽出ユーティリティ
│   ├── import-article.mjs             # 記事取り込み・一括スキャン・更新CLI
│   ├── remove-article.mjs             # 明示的削除CLI
│   ├── build-index.mjs                # インデックス決定論的生成CLI
│   ├── verify-library.mjs             # 総合整合性検証ゲート
│   ├── publish.mjs                    # 安全な Git commit & push CLI
│   └── dev-server.mjs                 # ローカル動作確認用HTTPサーバー
└── tests/
    └── library.test.mjs               # 自動テストスイート（node:test）
```

## クイックスタート

### 1. 前提環境
- Node.js 20 以上（推奨: v22）
- Git
- Google Antigravity（`LearnForge` と `knowledge-library` をマルチルートワークスペースとして並列配置で開く構成を推奨）

```text
workspace/
├── LearnForge/
└── knowledge-library/
```

### 2. 環境固有設定の作成
`config/library.local.example.json` を `config/library.local.json` にコピーし、公開URLやリポジトリURLを設定します（`library.local.json` は `.gitignore` 対象）。

### 3. ローカルでの動作確認・テスト

```powershell
# 自動テストの実行
node --test tests/library.test.mjs

# インデックス生成と整合性検証
node scripts/build-index.mjs
node scripts/verify-library.mjs

# ローカルプレビューサーバー起動 (http://127.0.0.1:4173)
node scripts/dev-server.mjs
```

## 日常的な利用方法（Antigravity 自然言語指示）

| やりたいこと | 指示の例 | 実行される処理 |
| :--- | :--- | :--- |
| HTML化だけ行う（非公開） | 「この記事を解説してHTML化して」 | LearnForge パイプラインのみ実行（登録・push しない） |
| 生成〜ライブラリ公開まで一貫実行 | 「この記事を解説してライブラリに登録して」 | `learn-and-publish` スキルを実行 |
| 既存HTMLを1件登録 | 「このHTMLをライブラリに登録して」 | `library-import` スキルを実行 |
| LearnForge の未登録記事を一括登録 | 「LearnForgeで作成した未登録の記事をすべて取り込んで」 | `library-import`（`--scan-learnforge`）を実行 |
| 登録済み記事を更新 | 「以前登録した記事を更新して」 | `library-import`（`--update`）を実行 |
| ポータル画面を改善 | 「ライブラリのトップページを改善して」 | `public/` 改修 ＋ テスト・ブラウザ検証 |

## CLI リファレンス（手動実行用）

```powershell
# 事前確認（dry-run）
node scripts/import-article.mjs --scan-learnforge --dry-run

# 特定のLearnForge記事またはHTMLファイルを取り込む
node scripts/import-article.mjs --source "../LearnForge/articles/2026-12-28_example" --category "AIエージェント" --tags "設計,検証"

# 既存記事を明示的に更新（URL・作成日・登録日は維持）
node scripts/import-article.mjs --source "../LearnForge/articles/2026-12-28_example" --update

# 記事を明示的に削除
node scripts/remove-article.mjs --id "2026-12-28_example"

# 安全な公開（検証通過後に commit & push）
node scripts/publish.mjs --message "feat(library): add 2026-12-28_example"
```

## 詳細ドキュメント

- アーキテクチャ・設計方針・スキーマ仕様：[docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)
- GitHub / Cloudflare 初期設定・運用・トラブルシューティング：[docs/OPERATIONS.md](./docs/OPERATIONS.md)

## 将来的な拡張方針
- 記事本文のクライアントサイド全文検索インデックス（ビルド時生成）
- 既読管理・ブックマーク（ブラウザ `localStorage` または Cloudflare KV 連携）
- RSS / Atom フィード生成
- 関連記事レコメンド（タグ共起ベース）
