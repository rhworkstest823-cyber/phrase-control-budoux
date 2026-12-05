/**
 * カスタム辞書のコンパイルと、辞書ルール（protect / prohibit / allow / replace）による境界の上書き。
 * DOM と BudouX に依存せず、文字列と境界のオフセットだけを扱う。
 */

import type {
  BoundaryChange,
  CompiledRule,
  DictionaryConfig,
  DictionaryRule,
  ResolveResult,
  RuleMatch,
  RuleType,
} from "./types";

const RULE_TYPES: readonly RuleType[] = ["protect", "prohibit", "allow", "replace"];

export function compilePattern(pattern: string): { match: string; boundaries: number[] } {
  const parts = pattern.split("|");
  if (parts.some((part) => part.length === 0)) {
    throw new Error(`Invalid pattern: "${pattern}"`);
  }
  let offset = 0;
  const boundaries = parts.slice(0, -1).map((part) => {
    offset += part.length;
    return offset;
  });
  return { match: parts.join(""), boundaries };
}

function validateRuleShape(rule: DictionaryRule): string | undefined {
  if (!RULE_TYPES.includes(rule.type)) return `unknown rule type "${String(rule.type)}"`;
  if (typeof rule.match !== "string" || rule.match.length === 0) return "empty match";
  if (!Array.isArray(rule.boundaries)) return "boundaries must be an array";
  const invalid = rule.boundaries.filter(
    (b) => !Number.isInteger(b) || b <= 0 || b >= rule.match.length,
  );
  if (invalid.length)
    return `invalid boundary index ${invalid.join(", ")} (match length ${rule.match.length})`;
  if (rule.type === "protect" && rule.boundaries.length > 0)
    return "protect must not specify boundaries";
  if ((rule.type === "prohibit" || rule.type === "allow") && rule.boundaries.length === 0) {
    return `${rule.type} needs at least one boundary`;
  }
  return undefined;
}

export interface CompileSource {
  dictionary?: DictionaryConfig;
  rules?: DictionaryRule[];

  label: string;

  orderBase?: number;
}

export function compileDictionary(sources: CompileSource[]): {
  rules: CompiledRule[];
  warnings: string[];
} {
  const rules: CompiledRule[] = [];
  const warnings: string[] = [];
  let order = 0;

  for (const source of sources) {
    order = Math.max(order, source.orderBase ?? 0);
    for (const type of RULE_TYPES) {
      for (const [index, pattern] of (source.dictionary?.[type] ?? []).entries()) {
        const id = `${source.label}:${type}[${index}]`;
        try {
          const { match, boundaries } = compilePattern(pattern);
          const rule: DictionaryRule = { type, match, boundaries };
          const problem = validateRuleShape(rule);
          if (problem) {
            warnings.push(`${id} "${pattern}": ${problem}`);
            continue;
          }
          rules.push({ ...rule, id, priority: 0, order: order++ });
        } catch (error) {
          warnings.push(`${id}: ${(error as Error).message}`);
        }
      }
    }
    for (const [index, rule] of (source.rules ?? []).entries()) {
      const id = rule.id ?? `${source.label}:rules[${index}]`;
      const problem = validateRuleShape(rule);
      if (problem) {
        warnings.push(`${id} "${rule.match}": ${problem}`);
        continue;
      }
      if (rule.priority !== undefined && !Number.isFinite(rule.priority)) {
        warnings.push(`${id}: priority must be a finite number`);
        continue;
      }
      rules.push({
        ...rule,
        boundaries: [...rule.boundaries],
        id,
        priority: rule.priority ?? 0,
        order: order++,
      });
    }
  }

  const seen = new Map<string, string>();
  for (const rule of rules) {
    const key = `${rule.type}\u0000${rule.match}\u0000${rule.boundaries.join(",")}\u0000${rule.scope ?? ""}`;
    const prev = seen.get(key);
    if (prev) warnings.push(`${rule.id} duplicates ${prev}`);
    else seen.set(key, rule.id);
  }

  return { rules: sortRules(rules), warnings };
}

export function sortRules<T extends { priority?: number; order?: number }>(rules: T[]): T[] {
  return [...rules].sort(
    (a, b) => (a.priority ?? 0) - (b.priority ?? 0) || (a.order ?? 0) - (b.order ?? 0),
  );
}

export interface ResolveOptions {
  scopeMatches?: (scope: string) => boolean;

  excludedRanges?: [number, number][];
  warnConflicts?: boolean;
}

export function findAll(text: string, match: string): number[] {
  const starts: number[] = [];
  if (!match) return starts;
  let start = text.indexOf(match);
  while (start !== -1) {
    starts.push(start);
    start = text.indexOf(match, start + 1);
  }
  return starts;
}

export function resolveBoundaries(
  text: string,
  originalBoundaries: number[],
  rules: (DictionaryRule | CompiledRule)[],
  options: ResolveOptions = {},
): ResolveResult {
  const boundaries = new Set(
    originalBoundaries.filter((b) => Number.isInteger(b) && b > 0 && b < text.length),
  );
  const changes: BoundaryChange[] = [];
  const matches: RuleMatch[] = [];
  const warnings: string[] = [];

  const touchedBy = new Map<number, { ruleId: string; action: "add" | "remove" }>();

  const clearInside = (
    start: number,
    end: number,
    keep: number[],
    rule: DictionaryRule,
    ruleId: string,
  ) => {
    for (const boundary of boundaries) {
      if (start < boundary && boundary < end && !keep.includes(boundary))
        touch(boundary, "remove", rule, ruleId);
    }

    for (let offset = start + 1; offset < end; offset++) {
      if (keep.includes(offset)) continue;
      const prev = touchedBy.get(offset);
      if (prev?.action === "add" && prev.ruleId !== ruleId) touch(offset, "remove", rule, ruleId);
    }
  };

  const ordered = sortRules(rules.map((rule, index) => ({ order: index, ...rule })));

  const touch = (
    offset: number,
    action: "add" | "remove",
    rule: DictionaryRule,
    ruleId: string,
  ) => {
    const prev = touchedBy.get(offset);
    if (options.warnConflicts && prev && prev.ruleId !== ruleId && prev.action !== action) {
      warnings.push(
        `conflict at ${offset}: ${ruleId} (${action}) overrides ${prev.ruleId} (${prev.action})`,
      );
    }
    touchedBy.set(offset, { ruleId, action });
    const has = boundaries.has(offset);
    if (action === "add" && !has) {
      boundaries.add(offset);
      changes.push({ action, offset, ruleId, ruleType: rule.type });
    } else if (action === "remove" && has) {
      boundaries.delete(offset);
      changes.push({ action, offset, ruleId, ruleType: rule.type });
    }
  };

  for (const [index, rule] of ordered.entries()) {
    const ruleId = rule.id ?? `rule[${index}]`;
    if (!rule.match) continue;
    if (rule.scope && !(options.scopeMatches?.(rule.scope) ?? false)) continue;

    for (const start of findAll(text, rule.match)) {
      const end = start + rule.match.length;
      const crossesExcluded = options.excludedRanges?.some(([s, e]) => s < end && start < e);
      if (crossesExcluded) {
        warnings.push(`${ruleId} skipped at ${start}: match overlaps an excluded element`);
        continue;
      }
      matches.push({ ruleId, ruleType: rule.type, start, end });

      const positions = rule.boundaries
        .filter((offset) => Number.isInteger(offset) && offset > 0 && offset < rule.match.length)
        .map((offset) => start + offset);

      switch (rule.type) {
        case "protect":
        case "replace": {
          clearInside(start, end, rule.type === "replace" ? positions : [], rule, ruleId);
          if (rule.type === "replace") positions.forEach((p) => touch(p, "add", rule, ruleId));
          break;
        }
        case "prohibit":
          positions.forEach((p) => touch(p, "remove", rule, ruleId));
          break;
        case "allow":
          positions.forEach((p) => touch(p, "add", rule, ruleId));
          break;
      }
    }
  }

  return { boundaries: [...boundaries].sort((a, b) => a - b), changes, matches, warnings };
}
