/**
 * 文節改行制御の設定・辞書・プリセット。
 * 実装を変更せず、このファイルだけで挙動を調整する。
 */

import type { PhraseConfig } from "./types";

export const phraseConfig: PhraseConfig = {
  enabled: true,

  locale: "ja",

  selector: '[data-phrase="on"]',

  exclude: [
    '[data-phrase="off"]',
    "pre",
    "code",
    "kbd",
    "samp",
    "ruby",
    '[contenteditable]:not([contenteditable="false"])',
  ],

  parser: {
    model: "default",

    threshold: 0,
  },

  // 以下は記法を示すダミーです。実際に使う語へ置き換えてください。
  dictionary: {
    protect: ["ダミー商品名", "Dummy Brand"],
    prohibit: ["ダミー|禁止例"],
    allow: ["ダミー|追加例"],
    replace: ["ダミー|複合語|サンプル"],
  },

  rules: [],

  presets: {
    heading: { parser: { threshold: 0 } },
    body: { parser: { threshold: 0 } },
    caption: { parser: { threshold: 0 } },
  },

  layout: {
    mode: "soft",
  },

  debug: {
    enabled: false,
    logBoundaries: true,

    visualizeBoundaries: false,
    warnConflicts: true,
  },
};
