---
name: learn-and-publish
description: >-
  ユーザーから渡された記事（URL・本文テキスト・画像・テーマ）をLearnForgeの既存パイプラインで
  検証済み解説HTMLに変換し、そのままKnowledge Libraryへ登録・検証・公開（Git push）までを
  一貫実行する上位オーケストレーションスキル。
---

# Learn and Publish Skill

LearnForge による学習用HTML生成から、Knowledge Library への取り込み・品質検証・GitHub/Cloudflare への公開までを一気通貫で実行する。

> [!IMPORTANT]
> 本スキルは **「ライブラリに登録して」「公開して」等の明示的な登録・公開意図がある場合** にのみ使用する。
> 単なる「記事をHTML化して」という指示では本スキルを起動せず、LearnForge の既存パイプラインのみを実行すること。

## 設計原則
- **LearnForge の既存パイプラインをそのまま使う**：LearnForge の各工程（`article-ingest` / `concept-architect` / `html-visual-forge` / `html-verify`）の詳細手順をここに重複定義せず、LearnForge リポジトリの `AGENTS.md` および `.agents/skills/` を正として実行する。
- **LearnForge を変更しない**：LearnForge 側のスキル・設計規約・設定・Git管理対象ファイルを一切変更しない。
- **品質検証を省略しない**：LearnForge 側の `html-verify` による実機検証が完了し、問題が解消されるまで Knowledge Library への取り込みへ進まない。

## 実行手順

### 1. 入力と設定の確認
- ユーザーから渡された対象（URL、本文テキスト、画像、またはテーマ）と、カテゴリ/タグ等の追加要望を整理する。
- `knowledge-library` の設定（`config/library.config.json` / `config/library.local.json`）から LearnForge リポジトリのパスを確認する（マルチルートワークスペースで並列配置されている場合は `../LearnForge`）。

### 2. LearnForge パイプラインの実行（生成＋品質検証）
1. LearnForge リポジトリの `AGENTS.md` に定義された標準ワークフローに従い、以下を順守して実行する：
   - すべての相対パス参照（`docs/LEARNER_PROFILE.md`、`docs/DESIGN.md`、`articles/YYYY-MM-DD_<slug>/...`）は **LearnForge リポジトリルート基準** で扱う。
   - 最終ステップの品質検証ゲート（`html-verify`）まで必ず完了させ、レイアウト崩れ・JSエラー・UI操作不良がない状態にする。
2. 生成された成果物ディレクトリ（`<LearnForgeRoot>/articles/YYYY-MM-DD_<slug>/`）と `index.html` の存在を確認する。
3. 途中で失敗した（元記事が取得不可、または品質検証を通過できない等）場合は、**ここで処理を停止**し、不完全なHTMLを Knowledge Library へ取り込まない。

### 3. Knowledge Library への取り込み（`library-import` へ引き渡し）
生成・検証が完了した成果物ディレクトリを **`library-import` スキル** の手順に従って Knowledge Library へ取り込む：
- `source.md` / `plan.md` / `index.html` から機械抽出した情報をもとに、必要に応じてカテゴリ・タグ・概要を整理する（事実を捏造しない）。
- `node scripts/import-article.mjs --source "<LearnForgeArticleDir>" ...` を実行する。
- `node scripts/verify-library.mjs` が PASS することを確認する。

### 4. Git 公開とデプロイ確認
- ユーザーが公開停止（ローカル登録のみ）を指示していない限り、`node scripts/publish.mjs --message "feat(library): add <article-id>"` で安全に commit & push する。
- 事前確認：`publicUrl` が設定されており、Cloudflare Access が有効化済みであることを前提とする。初回未設定の場合は `--no-push` でローカルコミットまでにとどめるか、ユーザーに Cloudflare Access 設定後の push を案内する。

### 5. 完了報告
ユーザーへ以下をまとめて提示する：
1. 生成した解説HTMLの概要（タイトル、選定された LearnForge テーマ、検証結果）
2. Knowledge Library への登録結果（記事ID、カテゴリ、タグ、格納パス）
3. 公開結果（Git commit SHA、push先ブランチ、閲覧用URL `<publicUrl>/articles/<id>/` およびポータルトップ `<publicUrl>/`）
4. Cloudflare Workers Builds による自動デプロイが開始された旨（push 実行時）
