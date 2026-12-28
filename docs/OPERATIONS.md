# Operations Guide（初期設定・運用・トラブルシューティング）

## 1. Antigravity の初期設定

1. ローカルに `LearnForge` と `knowledge-library` を並列配置します。
   ```text
   workspace/
   ├── LearnForge/
   └── knowledge-library/
   ```
2. Antigravity で両方のフォルダをマルチルートワークスペースとして開きます。
3. `config/library.local.example.json` をコピーして `config/library.local.json` を作成し、ご自身の環境に合わせて編集します（このファイルは `.gitignore` 済みです）。
   ```json
   {
     "learnForgePath": "../LearnForge",
     "learnForgeArticlesDir": "articles",
     "deployBranch": "main",
     "publicUrl": "https://knowledge-library.<your-subdomain>.workers.dev",
     "repositoryUrl": "https://github.com/<your-username>/knowledge-library"
   }
   ```
   ※ `LearnForge` が別の場所にある場合は `learnForgePath` または環境変数 `KL_LEARNFORGE_PATH` で指定できます。

---

## 2. GitHub（Private リポジトリ）の設定

1. GitHub 上で **`knowledge-library`** リポジトリを **Private** で作成します（既に作成済みの場合は Private 設定であることを Settings > General > Danger Zone で確認）。
2. リモートURLを確認します。
   ```powershell
   git remote -v
   ```
3. **初回プッシュの注意点**：
   Cloudflare Access の認証設定が完了するまでは、**非公開コンテンツ（記事データ）を含まない初期状態（0件）** で初回 push を行い、Cloudflare 側の接続とアクセス制御を先に検証してください。

---

## 3. Cloudflare Workers Static Assets & Builds の設定

独自ドメインを使わず、Cloudflare 無料枠で運用する手順です。

### 3.1 Workers Builds（GitHub 連携）の作成
1. Cloudflare Dashboard にログインし、**Compute (Workers) > Workers & Pages** を開きます。
2. **Create** > **Workers** > **Import a repository**（GitHub 連携）を選択します。
3. Private リポジトリ `knowledge-library` を選択し、以下の通り設定します：
   - **Project / Worker name**: `knowledge-library`（`wrangler.jsonc` の `"name"` と完全一致させる）
   - **Production branch**: `main`
   - **Build command**: `npm run build && npm run verify`
   - **Deploy command**: `npx wrangler deploy`
   - **Root directory**: `/`（デフォルト）
4. デプロイ完了後、`https://knowledge-library.<your-subdomain>.workers.dev` が発行されます。

> [!NOTE]
> `wrangler.jsonc` には `"main"` を指定せず `"assets": { "directory": "./public" }` のみを記述しているため、Worker ランタイムを起動しない純粋な Static Assets 配信となり、無料枠で帯域・リクエスト無制限（20,000ファイル / 1ファイル25MiBまで、Workers Builds は月3,000ビルド分）で運用できます。

### 3.2 Cloudflare Access によるアクセス制御（必須）
非公開コンテンツを登録する前に、必ず以下を設定してください。

1. Cloudflare Dashboard で **Zero Trust** を有効化します（Free プラン：最大50ユーザー無料）。
2. **Workers & Pages** > **`knowledge-library`** > **Settings** > **Domains & Routes** を開きます。
3. `workers.dev` ルートに対して **Cloudflare Access** を有効化します。
   - **Protect**: **All traffic**（本番トラフィック全体）を選択
   - **Policy**: ご自身のメールアドレス（One-time PIN または Google / GitHub IdP 連携）のみを **Allow** に設定
4. **プレビューURL迂回の防止**：
   - `wrangler.jsonc` で `"preview_urls": false` を明示設定済みです。
   - Cloudflare Dashboard 側の **Settings > Domains & Routes** でも **Preview URLs** が無効（Disabled）になっていることを確認してください。
5. **アクセス制御の実機確認**：
   - ブラウザのシークレットウィンドウ（未認証状態）およびスマートフォンから `https://knowledge-library.<your-subdomain>.workers.dev/` へアクセスし、Cloudflare Access のログイン画面が表示されること（未認証では閲覧できないこと）を確認します。
   - 自分のアカウントで認証すると Knowledge Library が表示されることを確認します。
6. 確認できたら、`config/library.local.json` の `publicUrl` にその URL を記入します。これで非公開記事の取り込み・公開準備が完了です。

---

## 4. 日常運用コマンド

### 新規記事の生成〜公開（推奨）
Antigravity に自然言語で指示します：
- 「この記事を解説してライブラリに登録して: `<URL>`」
- 「LearnForge で作成した未登録の記事をすべて取り込んで公開して」

### 手動での取り込み・更新・削除
```powershell
# 1. LearnForge の未登録記事を確認（dry-run）
node scripts/import-article.mjs --scan-learnforge --dry-run

# 2. 未登録記事を一括取り込み
node scripts/import-article.mjs --scan-learnforge

# 3. 単一記事の明示的更新（既存URL維持）
node scripts/import-article.mjs --source "../LearnForge/articles/2026-12-28_example" --update

# 4. 記事の削除
node scripts/remove-article.mjs --id "2026-12-28_example"

# 5. 整合性検証
node scripts/verify-library.mjs

# 6. 安全なコミット＆プッシュ
node scripts/publish.mjs --message "feat(library): update articles"
```

---

## 5. デプロイ結果の確認と復旧方法

- **デプロイ確認**：Cloudflare Dashboard > Workers & Pages > `knowledge-library` > **Deployments**（および GitHub Actions の `Verify Knowledge Library` ワークフロー）でビルド・検証・デプロイの成否を確認できます。
- **検証失敗時の挙動**：`npm run build && npm run verify` が失敗した場合、Workers Builds は自動的にデプロイを中断し、直前の正常バージョンが維持されます。
- **ロールバック方法**：
  - 即時復旧：Cloudflare Dashboard > **Deployments** から直前の正常バージョンを **Rollback** します。
  - Git での復旧：`git revert <commit-sha>` して `git push` すると、正常な状態へ自動再デプロイされます。

---

## 6. トラブルシューティング

| 症状 | 原因 | 対処法 |
| :--- | :--- | :--- |
| `npm` が PowerShell で実行できない（ExecutionPolicy エラー） | Windows PowerShell のスクリプト実行ポリシー | `node scripts/<name>.mjs` を直接実行するか、`npm.cmd run <script>` を使用 |
| `import-article.mjs` が `blocked_exists` で停止する | 同IDの記事がすでに存在し、中身が変更されている | 意図的な更新なら `--update` を付けて再実行。別記事なら `--id <new-id>` を指定 |
| `verify-library.mjs` が `contentHash mismatch` で失敗する | `public/articles/<id>/index.html` が直接編集された | `import-article.mjs --source ... --update` で正規に更新するか変更を戻す |
| `verify-library.mjs` が `Index file is out of date` で失敗する | `data/articles/*.json` 変更後にインデックス未生成 | `node scripts/build-index.mjs` を実行 |
| `publish.mjs` が `Unrelated uncommitted changes` で停止する | 記事以外の未コミット変更が作業ツリーにある | 先に別コミットするか、意図的なら `--allow-other-changes` を指定 |
| 記事内のツールチップや図解が表示されない | 配信HTMLの不整合 | LearnForge 側で `html-verify` を再実行し、`--update` で再取り込み |
