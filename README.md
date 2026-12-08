# OFFSHORE

傭兵が海上に独立国家を築く、ドット絵の基地経営シム。ベータ M1（基地が動く）。

## 動かす

```bash
npm install
npm run dev       # 開発サーバー
npm test          # コアロジックのテスト
npm run build     # dist/ に PWA をビルド
npm run preview   # ビルド結果を確認
```

スマホにインストールするには、`dist/` を HTTPS で配信できる場所（GitHub Pages、Cloudflare Pages、Vercel など）に置き、
ブラウザの「ホーム画面に追加」を使う。Service Worker で端末内にキャッシュされ、オフラインでも遊べる。

## 構成

| 場所 | 中身 |
| --- | --- |
| `src/data/*.json` | 資源と施設の定義（数値調整はここ） |
| `src/core/` | ゲームのルール。描画に依存しない純粋な TypeScript。`game.test.ts` でテスト |
| `src/game/BaseScene.ts` | Phaser で六角形の基地マップを描く。タップで選択、ドラッグで移動 |
| `src/ui/` | React の UI（資源バー、右パネル、タブ） |
| `src/store.ts` | ゲーム状態の保持、250ms ごとの進行、5秒ごとのセーブ |

- 内部解像度は高さ 360px 固定、幅 640〜820px（横長の端末ほど広がる）。UI も同じ倍率で拡大する
- セーブは localStorage（`offshore-save-v1`）。オフライン中の進行は最大12時間ぶん
- 右パネル「テスト用」の早送りボタンで時間を進められる

## M1 のルール（仮の数値）

- 司令部のレベルが、他の施設のレベル上限と甲板の枚数（4 + 2×Lv）を決める
- 甲板を増設してから、その上に施設を1つ建てる。工事は同時に2件まで
- 強化コストは 1.5倍/Lv、工期は 1.7倍/Lv
- 採掘リグ＝燃料、養殖プラント＝食料、司令部＝資金と鋼材、兵器工廠＝鋼材と電子部品から弾薬
- 傭兵は1人あたり毎時2の食料を消費する

## ライセンス

フォント DotGothic16 は SIL Open Font License 1.1（`public/licenses/`）。fontsource 配布のサブセットを1ファイルに結合して同梱している。
