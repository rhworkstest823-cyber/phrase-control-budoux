/** 文節改行制御（phrase-control）の型定義。 */

export type PhraseModel = Record<string, Record<string, number>>;

export type RuleType = "protect" | "prohibit" | "allow" | "replace";

export interface DictionaryRule {
  id?: string;
  type: RuleType;

  match: string;

  boundaries: number[];

  priority?: number;

  scope?: string;
}

export interface DictionaryConfig {
  protect?: string[];
  prohibit?: string[];
  allow?: string[];
  replace?: string[];
}

export interface ParserConfig {
  model: "default" | PhraseModel;

  threshold: number;
}

export type LayoutMode = "soft" | "strict";

export interface PresetConfig {
  parser?: Partial<ParserConfig>;
  dictionary?: DictionaryConfig;
  rules?: DictionaryRule[];
  layout?: { mode?: LayoutMode };
}

export interface DebugConfig {
  enabled: boolean;
  logBoundaries: boolean;
  visualizeBoundaries: boolean;
  warnConflicts: boolean;
}

export interface PhraseConfig {
  enabled: boolean;
  locale: "ja";
  selector: string;

  exclude: string[];
  parser: ParserConfig;
  dictionary: DictionaryConfig;
  rules: DictionaryRule[];
  presets: Record<string, PresetConfig>;
  layout: { mode: LayoutMode };
  debug: DebugConfig;
}

export interface PhraseParser {
  parseBoundaries(text: string): number[];
}

export interface CompiledRule extends DictionaryRule {
  id: string;
  priority: number;

  order: number;
}

export interface BoundaryChange {
  action: "add" | "remove";
  offset: number;
  ruleId?: string;
  ruleType: RuleType | "html" | "unicode" | "exclude" | "whitespace";
}

export interface RuleMatch {
  ruleId: string;
  ruleType: RuleType;
  start: number;
  end: number;
}

export interface ResolveResult {
  boundaries: number[];
  changes: BoundaryChange[];
  matches: RuleMatch[];
  warnings: string[];
}

export interface PhraseDebugResult {
  element: Element;
  preset?: string;
  text: string;
  originalBoundaries: number[];

  dictionaryBoundaries: number[];

  resolvedBoundaries: number[];
  changes: BoundaryChange[];
  matches: RuleMatch[];
  warnings: string[];
}
