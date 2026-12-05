/**
 * 文節改行制御のエントリポイント。
 * BudouX による解析（parser）→ カスタム辞書による補正（dictionary）→ wbr と CSS による反映（dom）の順に処理し、
 * 最終的な行分割はブラウザに任せる。
 */

import { graphemeStarts, validateBoundaries } from "./boundary";
import { phraseConfig } from "./config";
import { logResults, visualizeBoundaries } from "./debug";
import { compileDictionary, resolveBoundaries } from "./dictionary";
import {
  collectParagraphs,
  excludedRanges,
  markProcessed,
  renderBoundaries,
  resetDom,
  snapshotStyle,
  wrapProtected,
} from "./dom";
import { createParser } from "./parser";
import type {
  CompiledRule,
  LayoutMode,
  ParserConfig,
  PhraseConfig,
  PhraseDebugResult,
  ResolveResult,
} from "./types";

export type { PhraseConfig, PhraseDebugResult } from "./types";
export { phraseConfig } from "./config";

export type CompareMode = "normal" | "auto-phrase" | "budoux" | "custom";
const COMPARE_MODES: readonly CompareMode[] = ["normal", "auto-phrase", "budoux", "custom"];
const COMPARE_ATTR = "data-phrase-compare";

export interface ApplyOptions {
  config?: PhraseConfig;

  mode?: "budoux" | "custom";
}

interface ResolvedSettings {
  parser: ParserConfig;
  rules: CompiledRule[];
  layoutMode: LayoutMode;
  warnings: string[];
}

const KNOWN_KEYS: Record<string, readonly string[]> = {
  root: [
    "enabled",
    "locale",
    "selector",
    "exclude",
    "parser",
    "dictionary",
    "rules",
    "presets",
    "layout",
    "debug",
  ],
  parser: ["model", "threshold"],
  dictionary: ["protect", "prohibit", "allow", "replace"],
  layout: ["mode"],
  debug: ["enabled", "logBoundaries", "visualizeBoundaries", "warnConflicts"],
  preset: ["parser", "dictionary", "rules", "layout"],
};

export function validateConfig(config: PhraseConfig): string[] {
  const warnings: string[] = [];
  const check = (value: unknown, kind: string, path: string) => {
    if (!value || typeof value !== "object") return;
    for (const key of Object.keys(value)) {
      if (!KNOWN_KEYS[kind].includes(key))
        warnings.push(`[phrase-control] unsupported config "${path}${key}" is ignored`);
    }
  };
  check(config, "root", "");
  check(config.parser, "parser", "parser.");
  check(config.dictionary, "dictionary", "dictionary.");
  check(config.layout, "layout", "layout.");
  check(config.debug, "debug", "debug.");
  for (const [name, preset] of Object.entries(config.presets)) {
    check(preset, "preset", `presets.${name}.`);
    check(preset.parser, "parser", `presets.${name}.parser.`);
    check(preset.layout, "layout", `presets.${name}.layout.`);
  }
  if (config.locale !== "ja")
    warnings.push(
      `[phrase-control] locale "${String(config.locale as string)}" is not supported (ja only)`,
    );
  const modes = [config.layout.mode, ...Object.values(config.presets).map((p) => p.layout?.mode)];
  for (const mode of modes) {
    if (mode !== undefined && mode !== "soft" && mode !== "strict") {
      warnings.push(
        `[phrase-control] layout.mode "${String(mode)}" is not supported (soft | strict)`,
      );
    }
  }
  return warnings;
}

const settingsCache = new WeakMap<PhraseConfig, Map<string, ResolvedSettings>>();

function resolveSettings(config: PhraseConfig, presetName: string | undefined): ResolvedSettings {
  let cache = settingsCache.get(config);
  if (!cache) {
    cache = new Map();
    settingsCache.set(config, cache);
  }
  const key = presetName ?? "";
  const cached = cache.get(key);
  if (cached) return cached;

  const preset = presetName ? config.presets[presetName] : undefined;
  const warnings: string[] = [];
  if (presetName && !preset)
    warnings.push(`[phrase-control] unknown preset "${presetName}"; global settings are used`);
  const compiled = compileDictionary([
    { label: "global", dictionary: config.dictionary, rules: config.rules },
    ...(preset?.dictionary || preset?.rules
      ? [{ label: `preset:${presetName}`, dictionary: preset.dictionary, rules: preset.rules }]
      : []),
  ]);
  const settings: ResolvedSettings = {
    parser: { ...config.parser, ...preset?.parser },
    rules: compiled.rules,
    layoutMode: preset?.layout?.mode ?? config.layout.mode,
    warnings: [...warnings, ...compiled.warnings.map((w) => `[phrase-control] ${w}`)],
  };
  cache.set(key, settings);
  return settings;
}

const safeClosest = (element: Element, selector: string): boolean => {
  try {
    return element.closest(selector) !== null;
  } catch {
    return false;
  }
};

export function applyPhraseControl(
  element: HTMLElement,
  options: ApplyOptions = {},
): PhraseDebugResult[] {
  const config = options.config ?? phraseConfig;
  const mode = options.mode ?? "custom";
  resetPhraseControl(element);

  const unsupported: string[] = [];
  const paragraphs = collectParagraphs(element, {
    exclude: config.exclude,
    onUnsupported: (_el, message) => unsupported.push(`[phrase-control] ${message}`),
  });

  const snapshots = new Map(paragraphs.map((p) => [p.element, snapshotStyle(p.element)]));

  const results: PhraseDebugResult[] = [];
  for (const paragraph of paragraphs) {
    const presetName =
      paragraph.element.closest("[data-phrase-preset]")?.getAttribute("data-phrase-preset") ??
      undefined;
    const settings = resolveSettings(config, presetName);
    const parser = createParser(settings.parser);
    const ranges = excludedRanges(paragraph);

    const originalBoundaries = parser.parseBoundaries(paragraph.text);
    const resolved: ResolveResult =
      mode === "budoux"
        ? { boundaries: originalBoundaries, changes: [], matches: [], warnings: [] }
        : resolveBoundaries(paragraph.text, originalBoundaries, settings.rules, {
            scopeMatches: (scope) => safeClosest(paragraph.element, scope),
            excludedRanges: ranges,
            warnConflicts: config.debug.warnConflicts,
          });
    const validated = validateBoundaries(paragraph.text, resolved.boundaries, {
      forcedOpportunities: paragraph.forcedOpportunities,
      excludedRanges: ranges,
    });

    const sources = new Map<number, string>();
    for (const change of resolved.changes) {
      if (change.action === "add") sources.set(change.offset, "dictionary");
    }

    if (settings.layoutMode === "strict" && mode === "custom") {
      const starts = graphemeStarts(paragraph.text);
      const protectedRanges = resolved.matches
        .filter((m) => starts.has(m.start) && starts.has(m.end))
        .filter((m) => m.ruleType === "protect")
        .filter((m) => !validated.boundaries.some((b) => m.start < b && b < m.end))
        .map((m): [number, number] => [m.start, m.end]);
      wrapProtected(paragraph, protectedRanges);
    }

    const skipped = new Set(renderBoundaries(paragraph, validated.boundaries, sources));
    markProcessed(
      paragraph.element,
      settings.layoutMode,
      snapshots.get(paragraph.element) ?? snapshotStyle(paragraph.element),
    );

    results.push({
      element: paragraph.element,
      preset: presetName,
      text: paragraph.text,
      originalBoundaries,
      dictionaryBoundaries: resolved.boundaries,
      resolvedBoundaries: validated.boundaries.filter((b) => !skipped.has(b)),
      changes: [...resolved.changes, ...validated.changes],
      matches: resolved.matches,
      warnings: [
        ...settings.warnings,
        ...resolved.warnings,
        ...validated.warnings,
        ...[...skipped].map((b) => `boundary ${b} could not be rendered`),
      ],
    });
  }
  if (unsupported.length && results[0]) results[0].warnings.push(...unsupported);
  else if (unsupported.length) unsupported.forEach((w) => console.warn(w));
  return results;
}

export function resetPhraseControl(element: HTMLElement): void {
  resetDom(element);
  if (element.getAttribute(COMPARE_ATTR)?.endsWith(":generated"))
    element.removeAttribute(COMPARE_ATTR);
}

function readCompareMode(): CompareMode {
  const value = new URLSearchParams(location.search).get("phrase-mode");
  return COMPARE_MODES.includes(value as CompareMode) ? (value as CompareMode) : "custom";
}

declare global {
  interface Window {
    __phraseControl?: {
      results: PhraseDebugResult[];
      apply: typeof applyPhraseControl;
      reset: typeof resetPhraseControl;
      config: PhraseConfig;
    };
  }
}

export function initPhraseControl(config: PhraseConfig = phraseConfig): PhraseDebugResult[] {
  if (!config.enabled) return [];
  const params = new URLSearchParams(location.search);
  const debugEnabled = config.debug.enabled || params.has("phrase-debug");
  const globalWarnings = validateConfig(config);
  const started = performance.now();

  const roots = [...document.querySelectorAll<HTMLElement>(config.selector)].filter(
    (root) => !root.parentElement?.closest(config.selector),
  );
  const mode = readCompareMode();
  const results: PhraseDebugResult[] = [];

  for (const root of roots) {
    try {
      resetPhraseControl(root);
      if (mode === "normal") continue;
      if (mode === "auto-phrase") {
        root.setAttribute(COMPARE_ATTR, "auto-phrase:generated");
        continue;
      }
      results.push(...applyPhraseControl(root, { config, mode }));
    } catch (error) {
      resetPhraseControl(root);
      console.error("[phrase-control] failed; the original HTML is kept", error);
    }
  }

  if (debugEnabled) {
    logResults(results, globalWarnings, performance.now() - started, config.debug);
    window.__phraseControl = {
      results,
      apply: applyPhraseControl,
      reset: resetPhraseControl,
      config,
    };
  } else {
    globalWarnings.forEach((w) => console.warn(w));
  }
  if (config.debug.visualizeBoundaries || params.has("phrase-visualize"))
    visualizeBoundaries(roots);
  return results;
}
