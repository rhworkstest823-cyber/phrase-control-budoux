import assert from "node:assert/strict";
import { test } from "node:test";
import { loadDefaultJapaneseParser } from "budoux";
import {
  compileDictionary,
  compilePattern,
  resolveBoundaries,
} from "../src/phrase-control/dictionary";
import { validateBoundaries } from "../src/phrase-control/boundary";
import { createParser } from "../src/phrase-control/parser";

const compile = (dictionary: Parameters<typeof compileDictionary>[0][number]["dictionary"]) =>
  compileDictionary([{ label: "dummy", dictionary }]).rules;

test("protect は内部だけを削除し、語の前後を残す", () => {
  const text = "前ダミー商品名後";
  assert.deepEqual(
    resolveBoundaries(text, [1, 2, 4, 7], compile({ protect: ["ダミー商品名"] })).boundaries,
    [1, 7],
  );
});
test("replace は既存候補を削除して指定位置を追加する", () => {
  assert.deepEqual(
    resolveBoundaries(
      "ダミー複合語サンプル",
      [1, 4, 8],
      compile({ replace: ["ダミー|複合語|サンプル"] }),
    ).boundaries,
    [3, 6],
  );
});
test("allow と prohibit は指定位置だけを操作する", () => {
  assert.deepEqual(
    resolveBoundaries("ダミー追加例", [1], compile({ allow: ["ダミー|追加例"] })).boundaries,
    [1, 3],
  );
  assert.deepEqual(
    resolveBoundaries("ダミー禁止例", [1, 3], compile({ prohibit: ["ダミー|禁止例"] })).boundaries,
    [1],
  );
});
test("複数の出現に辞書を適用する", () => {
  assert.deepEqual(
    resolveBoundaries("ダミー例ダミー例", [], compile({ allow: ["ダミー|例"] })).boundaries,
    [3, 7],
  );
});
test("高い priority と scope の条件を反映する", () => {
  const { rules } = compileDictionary([
    {
      label: "dummy",
      dictionary: { protect: ["ダミー例"] },
      rules: [{ type: "allow", match: "ダミー例", boundaries: [3], priority: 10, scope: ".dummy" }],
    },
  ]);
  assert.deepEqual(
    resolveBoundaries("ダミー例", [1], rules, { scopeMatches: () => true }).boundaries,
    [3],
  );
  assert.deepEqual(
    resolveBoundaries("ダミー例", [1], rules, { scopeMatches: () => false }).boundaries,
    [],
  );
});
test("除外範囲と重なるルールは適用しない", () => {
  assert.deepEqual(
    resolveBoundaries("ダミー商品名", [3], compile({ protect: ["ダミー商品名"] }), {
      excludedRanges: [[3, 6]],
    }).boundaries,
    [3],
  );
});
test("空文字と不正な境界を拒否する", () => {
  assert.throws(() => compilePattern(""));
  assert.throws(() => compilePattern("ダミー||例"));
  const { rules, warnings } = compileDictionary([
    { label: "dummy", dictionary: { protect: [""], allow: ["ダミー例"] } },
  ]);
  assert.equal(rules.length, 0);
  assert.equal(warnings.length, 2);
});
test("UTF-16 オフセットと書記素クラスタを扱う", () => {
  assert.deepEqual(compilePattern("👩‍💻|ダミー").boundaries, [5]);
  assert.deepEqual(validateBoundaries("👩‍💻ダミー", [1, 2, 3, 4, 5]).boundaries, [5]);
});
test("空白と既存 wbr に重ねて挿入しない", () => {
  assert.deepEqual(
    validateBoundaries("仮 A仮", [1, 2, 3], { forcedOpportunities: [3] }).boundaries,
    [],
  );
});
test("threshold 0 は公式 Parser と一致する", () => {
  const ours = createParser({ model: "default", threshold: 0 });
  const official = loadDefaultJapaneseParser();
  for (const text of [
    "",
    "ダミー商品名を紹介します。",
    "ダミー複合語サンプル",
    "Dummy Brand",
    "家族👨‍👩‍👧‍👦と👍🏽、が、🇯🇵",
  ]) {
    assert.deepEqual(ours.parseBoundaries(text), official.parseBoundaries(text), text);
  }
});
test("threshold を上げると候補集合は増えない", () => {
  const text = "ダミー文章を使って改行位置を確認します。";
  const base = createParser({ model: "default", threshold: 0 }).parseBoundaries(text);
  const fewer = createParser({ model: "default", threshold: 1000 }).parseBoundaries(text);
  assert.ok(fewer.every((b) => base.includes(b)));
  assert.throws(() => createParser({ model: "default", threshold: NaN }));
});
