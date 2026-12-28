# Knowledge Library エージェント運用ルール

## 役割と責務の分離
Knowledge Library は、LearnForge などで生成した自己完結型学習HTMLを蓄積・検索・閲覧・公開するための個人向けナレッジポータルである。

- **依存方向は一方向（Knowledge Library → LearnForge）**：LearnForge は独立した汎用HTML生成システムとして扱う。
- **LearnForge 不変更原則**：本リポジトリの作業において、LearnForge 側のファイル・スキル・設計規約（`DESIGN.md` / `LEARNER_PROFILE.md`）・出力仕様・Git履歴を一切変更しない。LearnForge の生成物ディレクトリ（`articles/`）を削除・移動もしない。
- **二重管理の禁止**：LearnForge のスキル手順やデザイン規約を本リポジトリにコピーしない。HTML生成時は常に LearnForge の `AGENTS.md` および `.agents/skills/` を正として実行する。

## 指示のルーティング規則
ユーザーの自然言語指示を以下のように明確に振り分ける。

| ユーザーの意図（例） | 実行する処理 | 公開・push |
| :--- | :--- | :--- |
| 「この記事を解説してHTML化して」「〇〇を調べてまとめて」 | LearnForge の既存パイプラインのみ実行 | **実行しない** |
| 「〜を調べて公開」「〜をまとめて公開」「この記事を解説してライブラリに登録して」「学習用HTMLを作成して公開して」（英語の `Knowledge Library` 表記なしでも「公開」「登録」の意図があれば対象） | `learn-and-publish` スキルを実行 | 実行する（検証通過後） |
| 「このHTMLをライブラリに登録して」「LearnForgeの未登録記事を取り込んで」「記事を更新して」 | `library-import` スキルを実行 | 指示に応じて実行 |
| 「ライブラリのトップページを改善して」 | `public/` のポータルUIを改修し、テスト＋ブラウザ検証 | 指示に応じて実行 |

> [!IMPORTANT]
> **HTML生成のみの指示では、Knowledge Library への取り込みや Git push を絶対に実行しないこと。**

## マルチルートワークスペースにおけるパス解決
Antigravity で `LearnForge` と `knowledge-library` をマルチルートワークスペースとして同時に開いている場合：

1. LearnForge の既存スキル（`article-ingest` / `concept-architect` / `html-visual-forge` / `html-verify`）が参照する相対パス（`docs/DESIGN.md`、`docs/LEARNER_PROFILE.md`、`articles/YYYY-MM-DD_<slug>/...`）は、すべて **LearnForge リポジトリルート基準** で解決する。
2. Knowledge Library のスクリプト・設定・出力先（`config/`、`scripts/`、`data/articles/`、`public/`）は、すべて **knowledge-library リポジトリルート基準** で解決する。
3. LearnForge のパスはハードコードせず、`config/library.config.json`（および gitignore された `config/library.local.json`）から解決する。

## AI判断と決定論的処理の分離
- **AIが担当**：ユーザー意図の解釈、LearnForge によるHTML生成、タイトル・概要・カテゴリ・タグの補完判断、意味的重複の確認、エラー分析。
- **スクリプトが担当**：ファイルコピー、SHA-256ハッシュ計算、スキーマ検証、重複・孤立検出、`public/articles.json` 生成、安全な Git commit / push。
- **トップページ HTML を記事追加のたびに直接編集しない**：必ず `data/articles/<id>.json` を正本とし、`node scripts/build-index.mjs` で `public/articles.json` を再生成する。

## セキュリティ・安全原則
- `source.md`、`plan.md`、`LEARNER_PROFILE.md`、`config/library.local.json`、認証情報を `public/` や Git に含めない。
- 登録済みHTMLの無断上書きや `git push --force` を実行しない。
- `node scripts/verify-library.mjs` に失敗した場合は公開（commit / push）を停止する。
- Cloudflare Access によるアクセス制御が確認できるまで、非公開コンテンツをリモートへ push しないようユーザーに注意喚起する。
