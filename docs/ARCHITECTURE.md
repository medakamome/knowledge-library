# Architecture & Design（アーキテクチャ設計書）

## 1. 基本思想と責務分離

Knowledge Library は、学習用HTML生成システムである **LearnForge** を変更せずに利用する「利用側アプリケーション」として設計しています。

| コンポーネント | 責務 | 変更可否 |
| :--- | :--- | :--- |
| **Antigravity** | AIエージェントの実行環境（マルチルートワークスペース対応） | プラットフォーム |
| **LearnForge** | 記事の解析、構成設計、単一HTML生成、ブラウザ実機検証 | **変更しない（独立リポジトリ）** |
| **Knowledge Library（スキル層）** | ユーザー意図の解釈、LearnForge呼び出し、メタデータ補完判断 | 本リポジトリ管理 |
| **Knowledge Library（スクリプト層）** | コピー、ハッシュ計算、スキーマ検証、インデックス生成、安全なGit操作 | 本リポジトリ管理 |
| **Knowledge Library（ポータル層）** | 静的HTML/CSS/JSによる検索・絞り込み・閲覧UI | 本リポジトリ管理 |
| **GitHub（Private）** | コンテンツとメタデータ正本のバージョン管理 | 外部サービス |
| **Cloudflare Workers + Access** | Static Assets 配信、Workers Builds CI/CD、Zero Trust 認証 | 外部サービス |

### 依存方向
```text
Knowledge Library ──(参照・呼び出し)──▶ LearnForge
```
LearnForge は Knowledge Library の存在を一切認識しません。

---

## 2. Antigravity における LearnForge 連携方式

### 採用方式：マルチルートワークスペース + 一方向スキルオーケストレーション
Antigravity のワークスペースに `LearnForge` と `knowledge-library` の2リポジトリを並列で開く構成を採用しています。

- **自動認識**：Antigravity は各ワークスペースルートの `AGENTS.md` および `.agents/skills/*/SKILL.md` を自動発見・重複排除します。
- **二重管理の排除**：`knowledge-library` 側に LearnForge のスキルや `DESIGN.md` / `LEARNER_PROFILE.md` をコピーしません。
- **相対パスの整合性**：LearnForge のスキル内に書かれた相対パス（`docs/DESIGN.md`, `articles/...`）は LearnForge リポジトリルート基準で解釈し、`knowledge-library` の設定・スクリプトは `knowledge-library` ルート基準で解釈します。
- **意図の明確なルーティング**：`knowledge-library/AGENTS.md` により、「HTML化のみ」と「ライブラリ登録・公開」を厳密に分離し、意図しない公開を防止します。

---

## 3. コンテンツ生成から公開までの処理フロー

```text
ユーザー（「この記事を解説してライブラリに登録して」）
  │
  ▼
Antigravity（knowledge-library/AGENTS.md で learn-and-publish へルーティング）
  │
  ▼
LearnForge 既存4段階パイプライン（article-ingest → concept-architect → html-visual-forge → html-verify）
  │  ※ html-verify 品質ゲート通過まで次へ進まない
  ▼
library-import スキル
  ├─ 1. import-article.mjs --dry-run で機械抽出＆重複確認
  ├─ 2. 必要に応じて AI がカテゴリ・タグ・概要を補完（事実捏造なし）
  ├─ 3. import-article.mjs 実行（HTMLを無改変コピー、data/articles/<id>.json 保存、articles.json 生成）
  ├─ 4. verify-library.mjs 実行（スキーマ・ハッシュ・孤立・禁止ファイル検査）
  └─ 5. publish.mjs 実行（検証通過後、対象ファイルのみ commit & push）
  │
  ▼
GitHub (Private) ──▶ Cloudflare Workers Builds（npm run build && npm run verify → deploy）
  │
  ▼
Cloudflare Workers Static Assets（Cloudflare Access で保護された *.workers.dev）
  │
  ▼
PC / スマートフォンから閲覧
```

---

## 4. AI判断と決定論的処理の分離

| 処理 | 担当 | 理由 |
| :--- | :--- | :--- |
| ユーザー意図の解釈・LearnForge生成 | AI | 自然言語理解とコンテンツ設計が必要 |
| タイトル・概要・カテゴリ・タグの補完 | AI | 文脈に応じた分類と要約が有効 |
| 意味的な重複判断・エラー原因分析 | AI | 文脈比較や判断が必要 |
| ファイル探索・コピー・アセット抽出 | スクリプト（Node.js） | 再現性とパス安全性（トラバーサル防止）を保証 |
| SHA-256ハッシュ計算・重複検出 | スクリプト（Node.js） | バイト単位の厳密一致判定 |
| メタデータスキーマ検証・インデックス生成 | スクリプト（Node.js） | 100%決定論的（同一入力→同一出力） |
| Git commit / push・検証ゲート | スクリプト（Node.js） | 無関係ファイルの巻き込みや force push を機械的に防止 |

---

## 5. データ設計（Single Source of Truth）

### 正本と派生物
- **正本（SSOT）**：`data/articles/<id>.json`（1記事1JSONファイル）
- **配信HTML**：`public/articles/<id>/index.html`（LearnForge の生成物を無改変コピー）
- **派生インデックス**：`public/articles.json`（`scripts/build-index.mjs` により決定論的に生成。タイムスタンプを含めず、同一入力から常にバイト一致するJSONを生成）

### メタデータスキーマ（`schemaVersion: 1`）

```json
{
  "schemaVersion": 1,
  "id": "2026-12-28_software-factory-architecture-80",
  "title": "ソフトウェアファクトリー構築の80%はアーキテクチャで決まる",
  "summary": "AIエージェントによるソフトウェアファクトリー構築の80%はアーキテクチャ（技術選定）で決まる...",
  "category": "AIエージェント活用",
  "tags": ["AIエージェント", "アーキテクチャ", "検証パイプライン"],
  "createdAt": "2026-12-28",
  "updatedAt": "2026-12-28",
  "registeredAt": "2026-12-28T12:00:00.000Z",
  "path": "articles/2026-12-28_software-factory-architecture-80/index.html",
  "sourceUrl": "https://example.com/article",
  "sourceAuthor": "Author Name",
  "theme": "blueprint",
  "origin": "learnforge",
  "sourceRef": "2026-12-28_software-factory-architecture-80",
  "contentHash": "<64-char-sha256-hex>",
  "assets": []
}
```

### 更新・重複・削除のルール
- **重複防止**：同一IDかつ同一 `contentHash` は冪等にスキップ。別IDでも同一 `contentHash` なら重複としてスキップ。
- **意図しない上書き防止**：同一IDで `contentHash` が異なる場合、`--update` オプションがない限りブロック（終了コード 2）。
- **URL不変性**：`--update` 実行時は既存の `id`・`path`・`createdAt`・`registeredAt` を維持し、`updatedAt` と `contentHash` のみ更新。
- **アトミック性**：取り込み途中で検証に失敗した場合、バックアップからロールバックし中途半端な状態を残さない。
- **削除の独立性**：LearnForge 側で生成物を削除しても Knowledge Library 側へは伝播させず、`scripts/remove-article.mjs --id <id>` による明示的操作のみで削除する。
