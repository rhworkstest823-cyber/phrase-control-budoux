/**
 * BudouX の日本語モデルによる、threshold 付きの文節境界解析。
 * threshold を扱うため BudouX の parseBoundaries() と書記素クラスタ判定を移植している。
 * モデルは node_modules の ja.js を相対パスで直接読み込むため、BudouX の更新時はパスと形式を確認する。
 *
 * Portions of this file are derived from BudouX (javascript/src/parser.ts, v0.10.5).
 * Copyright 2021 Google LLC
 * Licensed under the Apache License, Version 2.0 (http://www.apache.org/licenses/LICENSE-2.0).
 * Changes: the boundary condition `score > 0` is replaced by `score > threshold`,
 * and the parser is exposed through the PhraseParser interface.
 */

import { model as jaModel } from "../../node_modules/budoux/module/data/models/ja.js";
import type { ParserConfig, PhraseModel, PhraseParser } from "./types";

const INVISIBLE_FORMAT_CHARS = new Set(["​"]);
const COMBINING_MARK = /^\p{M}$/u;
const ZWJ = "‍";
const EXTEND_NOT_MARK = new Set([0x200c, 0x0e33, 0x0eb3, 0xff9e, 0xff9f]);

const isRegionalIndicator = (cp: number): boolean => cp >= 0x1f1e6 && cp <= 0x1f1ff;

const continuesCluster = (chars: string[], offsets: number[], i: number): boolean => {
  if (offsets[i - 1] + chars[i - 1].length !== offsets[i]) return false;
  const ch = chars[i];
  if (ch === ZWJ || chars[i - 1] === ZWJ) return true;
  const cp = ch.codePointAt(0) ?? 0;
  if (isRegionalIndicator(cp)) {
    let j = i - 1;
    while (
      j >= 0 &&
      isRegionalIndicator(chars[j].codePointAt(0) ?? 0) &&
      offsets[j] + chars[j].length === offsets[j + 1]
    ) {
      j--;
    }
    return (i - j) % 2 === 0;
  }
  if (cp < 0x300) return ch === "\n" && chars[i - 1] === "\r";
  if (cp >= 0x4e00 && cp <= 0x9fff) return false;
  if (
    (cp >= 0x1f3fb && cp <= 0x1f3ff) ||
    (cp >= 0xe0020 && cp <= 0xe007f) ||
    EXTEND_NOT_MARK.has(cp)
  ) {
    return true;
  }
  return COMBINING_MARK.test(ch);
};

type FeatureMap = Map<string, number>;

export class ScoringParser implements PhraseParser {
  private readonly model: Map<string, FeatureMap>;
  private readonly totalScore: number;
  readonly threshold: number;

  constructor(model: PhraseModel, threshold = 0) {
    this.model = new Map(Object.entries(model).map(([k, v]) => [k, new Map(Object.entries(v))]));
    this.totalScore = [...this.model.values()]
      .flatMap((group) => [...group.values()])
      .reduce((prev, curr) => prev + curr, 0);
    this.threshold = threshold;
  }

  // oxlint-disable-next-line complexity -- BudouX の parseBoundaries を差分最小で移植しているため分割しない
  scoreBoundaries(sentence: string): { offset: number; score: number; cluster: boolean }[] {
    const scores: { offset: number; score: number; cluster: boolean }[] = [];
    if (sentence === "") return scores;
    const m = (key: string) => this.model.get(key);
    const uw1 = m("UW1");
    const uw2 = m("UW2");
    const uw3 = m("UW3");
    const uw4 = m("UW4");
    const uw5 = m("UW5");
    const uw6 = m("UW6");
    const bw1 = m("BW1");
    const bw2 = m("BW2");
    const bw3 = m("BW3");
    const tw1 = m("TW1");
    const tw2 = m("TW2");
    const tw3 = m("TW3");
    const tw4 = m("TW4");

    const chars: string[] = [];
    const offsets: number[] = [];
    let utf16Offset = 0;
    for (const ch of sentence) {
      if (INVISIBLE_FORMAT_CHARS.has(ch)) {
        utf16Offset += ch.length;
        continue;
      }
      chars.push(ch);
      offsets.push(utf16Offset);
      utf16Offset += ch.length;
    }

    for (let i = 1; i < chars.length; i++) {
      let score = -this.totalScore;
      if (i > 2) {
        score += 2 * (uw1?.get(chars[i - 3]) ?? 0);
        score += 2 * (tw1?.get(chars[i - 3] + chars[i - 2] + chars[i - 1]) ?? 0);
      }
      if (i > 1) {
        score += 2 * (uw2?.get(chars[i - 2]) ?? 0);
        score += 2 * (bw1?.get(chars[i - 2] + chars[i - 1]) ?? 0);
        score += 2 * (tw2?.get(chars[i - 2] + chars[i - 1] + chars[i]) ?? 0);
      }
      score += 2 * (uw3?.get(chars[i - 1]) ?? 0);
      score += 2 * (uw4?.get(chars[i]) ?? 0);
      score += 2 * (bw2?.get(chars[i - 1] + chars[i]) ?? 0);
      if (i + 1 < chars.length) {
        score += 2 * (uw5?.get(chars[i + 1]) ?? 0);
        score += 2 * (bw3?.get(chars[i] + chars[i + 1]) ?? 0);
        score += 2 * (tw3?.get(chars[i - 1] + chars[i] + chars[i + 1]) ?? 0);
      }
      if (i + 2 < chars.length) {
        score += 2 * (uw6?.get(chars[i + 2]) ?? 0);
        score += 2 * (tw4?.get(chars[i] + chars[i + 1] + chars[i + 2]) ?? 0);
      }
      scores.push({ offset: offsets[i], score, cluster: continuesCluster(chars, offsets, i) });
    }
    return scores;
  }

  parseBoundaries(sentence: string): number[] {
    return this.scoreBoundaries(sentence)
      .filter(({ score, cluster }) => score > this.threshold && !cluster)
      .map(({ offset }) => offset);
  }
}

const parserCache = new Map<string, ScoringParser>();

export function createParser(config: ParserConfig): ScoringParser {
  if (!Number.isFinite(config.threshold)) {
    throw new Error(
      `[phrase-control] parser.threshold must be a finite number: ${config.threshold}`,
    );
  }
  if (config.model !== "default") return new ScoringParser(config.model, config.threshold);
  const key = String(config.threshold);
  let parser = parserCache.get(key);
  if (!parser) {
    parser = new ScoringParser(jaModel, config.threshold);
    parserCache.set(key, parser);
  }
  return parser;
}
