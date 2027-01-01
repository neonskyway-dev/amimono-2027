# 公開の手順

`dist/` を置くだけの静的サイトです。サーバーもデータベースも要りません。

## GitHub Pages

1. リポジトリを作る（無料プランでは Public）
2. **先に** Settings → Pages → Build and deployment → Source を **GitHub Actions** にする（「Deploy from a branch」のままだと、組み立て前のファイルが公開されて白い画面になります）
3. `main` に push する。`.github/workflows/deploy.yml` がテスト・ビルド・公開まで行う

## ほかのサービス

Cloudflare Pages / Netlify / Vercel: ビルドコマンド `npm run build`、出力先 `dist`。独自ドメインなら `VITE_SITE_URL` に公開 URL を入れる。

## 公開前後のチェックリスト

- [ ] `npm test` と `npm run e2e` が通る
- [ ] 公開 URL を iPhone の Safari と LINE のアプリ内ブラウザで開き、音が出る
- [ ] 自分宛てに LINE で送り、プレビュー画像が出る
- [ ] 届いた URL を開くと、入れた名前で始まる
