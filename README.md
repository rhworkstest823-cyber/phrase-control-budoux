# phrase-control

BudouX の解析結果をカスタム辞書で調整し、HTML に `<wbr>` を挿入する日本語の改行制御テンプレートです。
特定のサイトやフレームワークに依存しない TypeScript と CSS で構成しています。

**辞書の登録語はすべてダミーです。利用前に `src/phrase-control/config.ts` を編集してください。**
npm 公開用のパッケージではなく、コードを読んで必要な部分を組み込むための参考実装です。

## 動かす

Node.js 22.12 以上と pnpm を用意します。

```sh
pnpm install
pnpm dev
```

ターミナルに表示されるローカル URL を開いてください。

```sh
pnpm typecheck
pnpm test
pnpm build
pnpm preview
```

ブラウザテストを実行する場合は、Chromium をインストールしてから実行します。

```sh
pnpm exec playwright install chromium
pnpm build
pnpm test:browser
```

BudouX は `0.10.5` に固定しています。その他の直接依存も `package.json` に固定しています。
ロックファイルは同梱していません。初回インストールで生成した `pnpm-lock.yaml` をプロジェクトで管理してください。

## ファイル構成と役割

| ファイル                                | 役割                                                                  |
| --------------------------------------- | --------------------------------------------------------------------- |
| `src/phrase-control/index.ts`           | 公開 API。初期化、設定の合成、解析→辞書→検証→DOM反映をまとめる        |
| `src/phrase-control/config.ts`          | 適用対象、除外対象、ダミー辞書、プリセット、表示モード、デバッグ設定  |
| `src/phrase-control/types.ts`           | 設定、辞書ルール、解析結果などの型                                    |
| `src/phrase-control/parser.ts`          | 日本語モデルで境界を解析。threshold を調整できる BudouX 由来の Parser |
| `src/phrase-control/dictionary.ts`      | 辞書記法の変換、文字列検索、境界の追加・削除・置換、競合の記録        |
| `src/phrase-control/boundary.ts`        | 書記素クラスタ、空白、既存の改行候補、除外範囲を考慮して境界を検証    |
| `src/phrase-control/dom.ts`             | テキストの収集、wbr 挿入、strict 用 span の生成、元の DOM への復元    |
| `src/phrase-control/debug.ts`           | console 出力と境界の可視化。可視化レイヤーは本文の外側に配置          |
| `src/phrase-control/phrase-control.css` | 処理済み要素、除外要素、strict、可視化のスタイル                      |
| `src/styles.d.ts`                       | CSS の副作用 import を許可する型宣言                                  |
| `src/main.ts`                           | デモの初期化と適用・復元ボタン。組み込み先には不要                    |
| `src/demo.css`                          | デモの見た目。組み込み先には不要                                      |
| `index.html`                            | ダミー語を使った最小デモ                                              |
| `tests/core.test.ts`                    | 辞書、境界検証、公式 Parser との一致を確認する単体テスト              |
| `tests/browser.mjs`                     | ビルド後のデモで DOM・CSS・復元などを確認する Chromium テスト         |
| `package.json`                          | 依存関係と開発・検証コマンド                                          |
| `tsconfig.json`                         | ブラウザ向け TypeScript の型検査設定                                  |
| `THIRD_PARTY_NOTICES.md`                | BudouX 由来コードの出典と変更内容                                     |
| `licenses/BudouX-LICENSE.txt`           | BudouX の Apache-2.0 ライセンス原文                                   |

## HTML に適用する

```html
<html lang="ja">
  <body>
    <article data-phrase="on">
      <p>ダミー商品名について説明します。</p>
      <p>ダミー<strong>複合語</strong>サンプルも処理できます。</p>
      <p data-phrase="off">この段落は処理しません。</p>
    </article>
  </body>
</html>
```

DOM が用意された後に、クライアント側で実行します。TypeScript・CSS を読み込めるバンドラーを前提としています。

```ts
import "./phrase-control/phrase-control.css";
import { initPhraseControl } from "./phrase-control";

initPhraseControl();
```

`data-phrase="on"` の入れ子は外側を起点に一度だけ処理します。
動的に追加された DOM の自動監視は行いません。追加・画面遷移後に再度初期化してください。

### Astro / Markdown での組み込み例

`src/phrase-control/` をコピーし、Markdown を描画するコンポーネントで本文を囲みます。
次の例は `src/components/PhraseBody.astro` に置く場合です。

```astro
---
import '../phrase-control/phrase-control.css'
---

<div data-phrase="on">
  <slot />
</div>

<script>
  import { initPhraseControl } from '../phrase-control'
  initPhraseControl()
</script>
```

`<PhraseBody><Content /></PhraseBody>` のように本文を渡します。
Astro のクライアントルーティングを使う場合は、画面遷移後にも初期化するよう組み込み先で対応してください。

## 処理の流れ

1. 表示上のブロック要素と `br` を区切りとして、テキストを収集する。
2. インライン要素をまたいだ文章を BudouX のモデルで解析する。
3. 辞書で改行候補を補正する。
4. 書記素クラスタ・空白・既存 wbr・除外範囲を検証する。
5. `<wbr data-phrase-generated>` を挿入し、処理済み属性と CSS を適用する。

境界は **UTF-16 オフセット**で扱います。文字列自体にゼロ幅スペースを追加せず、
`Text.splitText()` と DOM 要素の挿入で反映します。最終的な行の折り返しはブラウザが決めます。

## 辞書を編集する

`src/phrase-control/config.ts` の例は、すべて置き換え用のダミーです。

```ts
dictionary: {
  protect: ['ダミー商品名', 'Dummy Brand'],
  prohibit: ['ダミー|禁止例'],
  allow: ['ダミー|追加例'],
  replace: ['ダミー|複合語|サンプル'],
},
```

| 種類       | 動作                                           |
| ---------- | ---------------------------------------------- |
| `protect`  | 一致した文字列の内部にある改行候補をすべて削除 |
| `prohibit` | `                                              | ` の位置にある候補だけを削除 |
| `allow`    | 元の候補を残し、`                              | ` の位置にも追加             |
| `replace`  | 内部の候補を削除し、`                          | ` の位置に置き換え           |

- `|` は登録用の記号であり、本文には挿入されません。エスケープ記法はありません。
- 不要な種類は空配列 `[]` にします。空文字や、先頭・末尾・連続する `|` は不正です。
- 大小文字・全半角を区別する文字列検索です。正規化や正規表現は使いません。
- 複数回出現する語や、重なる一致にも適用します。長い語が自動で優先される仕組みではありません。
- 簡易記法は `protect → prohibit → allow → replace`、続いて詳細ルールの順で展開します。
- `protect` / `replace` は一致範囲の直前・直後の候補を削除しません。
- 元から HTML にある `br` / `wbr` / ゼロ幅スペースは削除しません。

### 優先度・適用範囲を指定する

```ts
rules: [
  {
    id: 'dummy-rule',
    type: 'allow',
    match: 'ダミー商品名',
    boundaries: [3],
    priority: 10,
    scope: '.dummy-scope',
  },
],
```

`boundaries` は一致文字列の先頭からの UTF-16 オフセットです。
`priority` が大きいルールを後で適用し、同じ値では定義順の後勝ちです。既定値は `0` です。
`scope` は解析対象の段落要素が `closest()` で一致する場合に適用します。
不正なルールは除外され、結果の `warnings` に理由が記録されます。デバッグを有効にすると console でも確認できます。

### プリセット

```ts
presets: {
  heading: { parser: { threshold: 0 }, layout: { mode: 'strict' } },
},
```

```html
<h2 data-phrase="on" data-phrase-preset="heading">ダミー商品名</h2>
```

最も近い `data-phrase-preset` を参照します。Parser と layout は上書き、辞書と rules はグローバル設定に追加します。
辞書は設定オブジェクトごとにキャッシュするため、実行中に変更する場合は新しい設定オブジェクトを作って渡してください。

## soft / strict と CSS

既定の `soft` は次の指定です。

```css
[data-phrase-processed] {
  word-break: keep-all;
  overflow-wrap: anywhere;
  line-break: strict;
  hyphens: none;
}
```

- **soft**: 日本語の文字間の改行を抑え、wbr を改行候補にします。空白や幅不足による緊急改行は許容します。
- **strict**: soft に加え、`protect` の一致箇所を `white-space: nowrap` の span で包みます。
  単一テキストノード内の一致だけが対象で、長い語ははみ出す可能性があります。

例えば `Dummy Brand` は、soft ではスペースで折り返せます。
strict はそのスペースも含めて保護します。文字拡大・文字間隔変更・狭い画面でも確認してください。
`line-break: strict` は禁則処理の CSS 値であり、このテンプレートの strict モードとは別です。

## 除外

`data-phrase="off"`、`pre`、`code`、`kbd`、`samp`、`ruby`、編集可能領域を既定で除外します。
子要素の `white-space: nowrap/pre` も除外します。

- 除外インライン要素のテキストは解析文脈に含めますが、内部へ wbr を追加しません。
- 除外ブロックは内容ごと処理しません。
- 除外範囲と重なる辞書ルールは適用しません。
- `script` / `style` / フォーム部品 / SVG などは解析文脈からも除きます。
- 子要素の `display: none` はスキップします。
- 除外インライン要素では、親の keep-all の継承を処理前の段落設定へ戻します。要素自身の CSS 指定は優先されます。

## API

```ts
import {
  applyPhraseControl,
  initPhraseControl,
  resetPhraseControl,
  phraseConfig,
} from "./phrase-control";

// 設定 selector に一致する要素をページ全体から検索する
const results = initPhraseControl(phraseConfig);

// 個別の要素へ直接適用する
const target = document.querySelector<HTMLElement>('[data-phrase="on"]')!;
applyPhraseControl(target, { config: phraseConfig, mode: "custom" });

// このスクリプトが生成した wbr / span / 属性を除去する
resetPhraseControl(target);
```

`initPhraseControl` は `enabled` と URL の表示モードを参照し、対象ごとの処理失敗時に復元します。
`applyPhraseControl` は対象へ直接適用する低レベル API で、`enabled` や selector は参照せず、例外も呼び出し側で扱います。
再適用では生成済み要素を除去してから処理します。

戻り値には `originalBoundaries`（解析結果）、`dictionaryBoundaries`（辞書適用後）、
`resolvedBoundaries`（実際に挿入できた境界）、`changes`、`matches`、`warnings` が含まれます。

## デバッグ・比較

| URL パラメータ             | 動作                                                          |
| -------------------------- | ------------------------------------------------------------- |
| `?phrase-mode=normal`      | 生成物を除去し、通常の改行に戻す                              |
| `?phrase-mode=auto-phrase` | CSS の auto-phrase を指定。非対応ブラウザでの代替処理はしない |
| `?phrase-mode=budoux`      | 辞書を使わず解析結果を反映する                                |
| `?phrase-mode=custom`      | 辞書を適用する。既定値                                        |
| `?phrase-debug`            | console と `window.__phraseControl` に結果を公開する          |
| `?phrase-visualize`        | 青で解析由来、橙で辞書が追加した境界を表示する                |

`config.debug.enabled` は既定で `false` です。
`debug.ts` の `visualizeBoundaries()` は後片付け関数を返します。
可視化を繰り返し初期化する用途では、直接呼び出して後片付け関数を管理してください。
本文の `resetPhraseControl()` は可視化の observer を解除する API ではありません。

## Parser と移植時の注意

`threshold: 0` を標準とし、値を下げると候補が増え、上げると減ります。
この調整は辞書の代わりにはなりません。

`parser.ts` は BudouX 0.10.5 の解析処理を移植したものです。
公式のパッケージ入口から HTMLProcessor の依存を取り込まないよう、日本語モデルだけを
`../../node_modules/budoux/module/data/models/ja.js` から参照しています。

**この相対パスは `src/phrase-control/parser.ts` という配置と BudouX の内部構成に依存します。**
別の場所へコピーする場合は import の相対パスを変更してください。
BudouX を更新する場合はモデルのパス・形式と、標準 Parser との一致を確認してください。

## 制約と検証範囲

- クライアント側で処理するため、初回表示後に折り返しが変わる可能性があります。
- JavaScript 無効時は処理済み属性が付かず、通常の折り返しになります。
- DOM の差分更新を行うフレームワークでは、所有する DOM との競合を組み込み先で確認してください。
- 書記素クラスタの検証には `Intl.Segmenter` を使用します。非対応時の簡易フォールバックは同等の保証ではありません。
- `dictionary-only` / `adaptive` / 正規表現辞書 / Trie 検索は実装していません。
- 表示結果は画面幅・フォント・ブラウザに依存し、同じ位置での改行を保証しません。
- 自動テストは上記ファイルに定義した範囲のみです。実機、読み上げ、検索・コピー、文字間隔変更などの確認は別途必要です。

## ライセンスと出典

BudouX 由来部分の著作権表示を `parser.ts` に残しています。
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) と [ライセンス原文](licenses/BudouX-LICENSE.txt) を参照してください。
独自実装部分の配布ライセンスは未指定です。公開者の方針に合わせて設定してください。

- BudouX: https://github.com/google/budoux
