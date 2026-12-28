---
name: library-import
description: >-
  既存の学習用HTML（LearnForge生成物ディレクトリまたは単一HTMLファイル）を
  Knowledge Libraryへ安全に取り込み、メタデータ補完・インデックス再生成・整合性検証・
  必要に応じたGit公開までを実行するスキル。未登録記事の一括取り込みや更新、dry-runにも対応する。
---

# Library Import Skill

LearnForge による新規生成を伴わず、既存の HTML コンテンツを Knowledge Library へ取り込むための標準手順。

## 対応する登録モード
1. **特定の記事ディレクトリまたはHTMLファイルの登録**：`--source <path>`
2. **LearnForge 未登録記事の一括取り込み**：`--scan-learnforge`
3. **更新された記事の差分取り込み／明示的更新**：`--update` を併用
4. **事前確認（dry-run）**：`--dry-run` を併用

## 実行手順

### 1. 対象の特定と安全確認
- 対象が LearnForge 成果物ディレクトリの場合、`index.html` が存在することを確認する。
- `index.html` が存在しない、または現在生成・検証中と推測されるディレクトリは取り込まない。
- LearnForge 側の元ファイルは **読み取り専用** とし、変更・移動・削除しない。

### 2. 事前確認（dry-run）とメタデータ抽出
まず `--dry-run --json` で実行し、機械抽出されたメタデータと処理判定（`dry_run_create` / `dry_run_update` / `skipped_unchanged` / `skipped_duplicate` / `blocked_exists`）を確認する。

```powershell
node scripts/import-article.mjs --source "<path>" --dry-run --json
# または一括スキャン
node scripts/import-article.mjs --scan-learnforge --dry-run --json
```

### 3. AIによるメタデータ補完（必要な場合のみ）
機械抽出の結果を確認し、以下が不足・粗い場合のみ AI が適切な値を補完して CLI オプションで渡す：
- `--title`: 記事の内容を端的に表す日本語タイトル（LearnForge HTML の `<title>` が十分ならそのまま利用）
- `--summary`: 2〜3文程度の簡潔な概要（元記事にない事実を捏造しない）
- `--category`: 既存のカテゴリ体系と一貫性のある1カテゴリ（例：`AIエージェント`, `ソフトウェア設計`, `プロンプト設計`, `開発ツール` など）
- `--tags`: カンマ区切りで3〜6個程度の検索しやすいタグ

**禁止事項**：
- 存在しない `sourceUrl` や `createdAt` などの事実情報を捏造しない。
- LearnForge が生成した `index.html` の中身・デザインを書き換えない。
- 既存記事と同じテーマでも別記事の場合は、既存IDを上書きせず別IDを割り当てる。

### 4. 本取り込みの実行
```powershell
node scripts/import-article.mjs --source "<path>" --category "<cat>" --tags "<t1,t2,t3>"
# 更新時は --update を明示
node scripts/import-article.mjs --source "<path>" --update
```

このスクリプトは決定論的に以下を実行する：
- パス安全性検証および SHA-256 ハッシュ計算
- `public/articles/<id>/index.html`（および必要なローカル相対アセットのみ）のコピー（`source.md` / `plan.md` は除外）
- `data/articles/<id>.json` の保存（更新時は既存ID・URL・`createdAt`・`registeredAt` を維持）
- `public/articles.json` の決定論的再生成（失敗時は自動ロールバック）

### 5. 品質検証ゲート（必須）
取り込み後、必ず整合性検証を実行する。

```powershell
node scripts/verify-library.mjs
```

エラーが出た場合は原因を特定して修正し、PASS するまで次へ進まない。

### 6. Git 公開（ユーザーが登録・公開を指示した場合）
公開（Git commit & push）が必要な場合は、決定論的公開スクリプトを使用する（まず `--dry-run` で対象ファイルを確認可）。

```powershell
node scripts/publish.mjs --message "feat(library): add <article-id>"
```

- 未関係な未コミット変更がある場合は自動停止するため、巻き込んでコミットしない。
- `git push --force` は絶対に行わない。
- ローカル登録のみ（push 不要）と指示された場合は `--no-push` を使うか、手順5で終了する。

### 7. 完了報告
以下をユーザーへ簡潔に報告する：
- 登録・更新した記事の ID、タイトル、カテゴリ、タグ、ステータス（新規 / 更新 / スキップ）
- 格納先相対パス（`articles/<id>/index.html`）
- 公開URL（`config/library.local.json` の `publicUrl` が設定されていれば `<publicUrl>/articles/<id>/` を提示。未設定ならその旨を案内）
- `verify-library.mjs` の検証結果および Git commit SHA（公開した場合）
