/**
 * 改行候補の安全性検証と、HTML 側の指定（wbr・ZWSP・除外要素）との競合解決。
 * 優先順位は Unicode・書記素クラスタの安全性 > HTML の指定 > 辞書 > BudouX。
 */

import type { BoundaryChange } from "./types";

const SPACE = /^[\s　]$/u;
const ZWSP = "​";

type Segmenter = { segment(input: string): Iterable<{ index: number }> };

function createGraphemeSegmenter(): Segmenter | undefined {
  const Ctor = (
    Intl as unknown as { Segmenter?: new (locale: string, options: object) => Segmenter }
  ).Segmenter;
  return Ctor ? new Ctor("ja", { granularity: "grapheme" }) : undefined;
}

const segmenter = createGraphemeSegmenter();

const COMBINING_MARK = /^\p{M}$/u;
const EXTEND_NOT_MARK = new Set([0x200c, 0x200d, 0xff9e, 0xff9f]);
const continuesCluster = (cp: number, ch: string): boolean =>
  EXTEND_NOT_MARK.has(cp) ||
  (cp >= 0x1f3fb && cp <= 0x1f3ff) ||
  (cp >= 0xe0020 && cp <= 0xe007f) ||
  COMBINING_MARK.test(ch);

export function graphemeStarts(text: string): Set<number> {
  const starts = new Set<number>([text.length]);
  if (segmenter) {
    for (const { index } of segmenter.segment(text)) starts.add(index);
    return starts;
  }
  let prevWasZwj = false;
  for (let i = 0; i < text.length;) {
    const cp = text.codePointAt(i) ?? 0;
    const ch = String.fromCodePoint(cp);
    if (i === 0 || !(prevWasZwj || continuesCluster(cp, ch))) starts.add(i);
    prevWasZwj = ch === "‍";
    i += ch.length;
  }
  return starts;
}

const codePointBefore = (text: string, i: number): string => {
  const low = text.charCodeAt(i - 1);
  if (i >= 2 && low >= 0xdc00 && low <= 0xdfff) return text.slice(i - 2, i);
  return text.charAt(i - 1);
};

export interface ValidateContext {
  forcedOpportunities?: number[];

  excludedRanges?: [number, number][];
}

export function validateBoundaries(
  text: string,
  boundaries: number[],
  context: ValidateContext = {},
): { boundaries: number[]; changes: BoundaryChange[]; warnings: string[] } {
  const changes: BoundaryChange[] = [];
  const warnings: string[] = [];
  const starts = graphemeStarts(text);
  const forced = new Set(context.forcedOpportunities ?? []);
  const excluded = context.excludedRanges ?? [];
  const result: number[] = [];

  const remove = (offset: number, ruleType: BoundaryChange["ruleType"]) =>
    changes.push({ action: "remove", offset, ruleType });

  for (const offset of [...new Set(boundaries)].sort((a, b) => a - b)) {
    if (!Number.isInteger(offset) || offset <= 0 || offset >= text.length) {
      warnings.push(`invalid boundary ${offset} (text length ${text.length})`);
      remove(offset, "unicode");
      continue;
    }
    if (!starts.has(offset)) {
      warnings.push(
        `boundary ${offset} splits a grapheme cluster around "${text.slice(Math.max(0, offset - 2), offset + 2)}"`,
      );
      remove(offset, "unicode");
      continue;
    }

    if (
      SPACE.test(codePointBefore(text, offset)) ||
      SPACE.test(String.fromCodePoint(text.codePointAt(offset) ?? 0))
    ) {
      remove(offset, "whitespace");
      continue;
    }

    if (forced.has(offset) || text[offset - 1] === ZWSP || text[offset] === ZWSP) {
      remove(offset, "html");
      continue;
    }

    const inside = excluded.some(([s, e]) => s < offset && offset < e);
    const between = excluded.some(([, e]) => e === offset) && excluded.some(([s]) => s === offset);
    if (inside || between) {
      remove(offset, "exclude");
      continue;
    }
    result.push(offset);
  }
  return { boundaries: result, changes, warnings };
}
