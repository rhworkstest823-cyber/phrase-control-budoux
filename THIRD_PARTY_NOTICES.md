# サードパーティコード

`src/phrase-control/parser.ts` は Google の BudouX 0.10.5 の
`javascript/src/parser.ts` に由来するコードを含みます。

- 原著作権表示: Copyright 2021 Google LLC
- ライセンス: Apache License, Version 2.0
- 原文: [licenses/BudouX-LICENSE.txt](licenses/BudouX-LICENSE.txt)
- 上流: https://github.com/google/budoux/tree/v0.10.5
- 変更: 境界判定を `score > 0` から `score > threshold` に変更し、
  境界解析用インターフェース、スコア取得、キャッシュを追加しています。
- 日本語モデルは npm パッケージ `budoux@0.10.5` から読み込みます。

この表記は BudouX 由来部分に関するものです。
独自実装部分の配布ライセンスはこのテンプレートでは指定していません。
