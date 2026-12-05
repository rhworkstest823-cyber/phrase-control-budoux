/**
 * DOM の収集、改行機会の反映（wbr の挿入・語の包み込み）と復元。
 * innerHTML は使わず、Text.splitText() と要素の挿入だけで行う。
 */

import type { LayoutMode } from "./types";

const SKIP_TAGS = new Set([
  "SCRIPT",
  "STYLE",
  "TEMPLATE",
  "NOSCRIPT",
  "TEXTAREA",
  "INPUT",
  "SELECT",
  "OPTION",
  "BUTTON",
  "SVG",
  "MATH",
  "IFRAME",
  "CANVAS",
  "OBJECT",
  "VIDEO",
  "AUDIO",
  "IMG",
  "RT",
  "RP",
]);

export const GENERATED_ATTR = "data-phrase-generated";
export const PROCESSED_ATTR = "data-phrase-processed";
export const EXCLUDED_ATTR = "data-phrase-excluded";
const STYLE_FLAG_ATTR = "data-phrase-style-generated";

export interface TextNodeMapping {
  node: Text;
  start: number;
  end: number;
  excluded: boolean;
}

export interface Paragraph {
  element: HTMLElement;
  segments: TextNodeMapping[];
  text: string;

  forcedOpportunities: number[];
}

export interface CollectOptions {
  exclude: string[];

  onUnsupported?: (element: Element, message: string) => void;
}

const isInlineDisplay = (display: string): boolean =>
  display === "inline" || display === "contents" || display.startsWith("ruby");

function matchesAny(element: Element, selectors: string[]): boolean {
  return selectors.some((selector) => {
    try {
      return element.matches(selector);
    } catch {
      return false;
    }
  });
}

export function collectParagraphs(root: HTMLElement, options: CollectOptions): Paragraph[] {
  const paragraphs: Paragraph[] = [];
  let current: Paragraph | null = null;

  const flush = () => {
    if (current && current.text.trim().length > 0) paragraphs.push(current);
    current = null;
  };

  const ensure = (block: HTMLElement): Paragraph => {
    if (!current) current = { element: block, segments: [], text: "", forcedOpportunities: [] };
    return current;
  };

  const walk = (parent: Node, block: HTMLElement, excluded: boolean) => {
    for (const child of parent.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        const node = child as Text;
        if (!node.data) continue;
        const p = ensure(block);
        p.segments.push({
          node,
          start: p.text.length,
          end: p.text.length + node.data.length,
          excluded,
        });
        p.text += node.data;
        continue;
      }
      if (child.nodeType !== Node.ELEMENT_NODE) continue;
      const element = child as HTMLElement;
      const tag = element.tagName.toUpperCase();

      if (SKIP_TAGS.has(tag)) continue;
      if (tag === "BR") {
        flush();
        continue;
      }
      if (tag === "WBR") {
        if (!element.hasAttribute(GENERATED_ATTR) && current) {
          (current as Paragraph).forcedOpportunities.push((current as Paragraph).text.length);
        }
        continue;
      }

      const style = getComputedStyle(element);
      if (style.display === "none") continue;
      const inline = isInlineDisplay(style.display);

      const phraseMode = element.getAttribute("data-phrase");
      if (phraseMode === "dictionary-only") {
        options.onUnsupported?.(
          element,
          'data-phrase="dictionary-only" is not implemented ; treated as "off"',
        );
      }

      const isExcluded =
        phraseMode === "off" ||
        phraseMode === "dictionary-only" ||
        matchesAny(element, options.exclude) ||
        style.whiteSpace === "nowrap" ||
        style.whiteSpace === "pre";

      if (!inline) {
        flush();
        if (!isExcluded && !excluded) {
          walk(element, element, false);
          flush();
        }
        continue;
      }

      if (isExcluded && !excluded && !element.hasAttribute(EXCLUDED_ATTR)) {
        element.setAttribute(EXCLUDED_ATTR, "generated");
      }
      walk(element, block, excluded || isExcluded);
    }
  };

  const rootExcluded =
    root.closest('[data-phrase="off"], [data-phrase="dictionary-only"]') !== null ||
    options.exclude.some((selector) => {
      try {
        return root.closest(selector) !== null;
      } catch {
        return false;
      }
    });
  if (rootExcluded) return paragraphs;

  walk(root, root, false);
  flush();
  return paragraphs;
}

export function excludedRanges(paragraph: Paragraph): [number, number][] {
  const ranges: [number, number][] = [];
  for (const seg of paragraph.segments) {
    if (!seg.excluded) continue;
    const last = ranges[ranges.length - 1];
    if (last && last[1] === seg.start) last[1] = seg.end;
    else ranges.push([seg.start, seg.end]);
  }
  return ranges;
}

const createWbr = (kind: "split" | "edge", source: string): HTMLElement => {
  const wbr = document.createElement("wbr");
  wbr.setAttribute(GENERATED_ATTR, kind);
  wbr.setAttribute("data-phrase-source", source);
  return wbr;
};

const outsideWrap = (node: Text): ChildNode => {
  const parent = node.parentElement;
  return parent?.getAttribute(GENERATED_ATTR) === "wrap" ? parent : node;
};

export function wrapProtected(paragraph: Paragraph, ranges: [number, number][]): number {
  let wrapped = 0;

  for (const [start, end] of [...ranges].sort((a, b) => b[0] - a[0])) {
    const index = paragraph.segments.findIndex(
      (s) => s.start <= start && end <= s.end && !s.excluded,
    );
    if (index === -1) continue;
    const seg = paragraph.segments[index];
    if (seg.node.parentElement?.getAttribute(GENERATED_ATTR) === "wrap") continue;
    const replaced: TextNodeMapping[] = [];
    let node = seg.node;
    if (start > seg.start) {
      const rest = node.splitText(start - seg.start);
      replaced.push({ node, start: seg.start, end: start, excluded: false });
      node = rest;
    }
    if (end < seg.end) {
      const tail = node.splitText(end - start);
      replaced.push(
        { node, start, end, excluded: false },
        { node: tail, start: end, end: seg.end, excluded: false },
      );
    } else {
      replaced.push({ node, start, end, excluded: false });
    }
    const span = document.createElement("span");
    span.className = "phrase-protected";
    span.setAttribute(GENERATED_ATTR, "wrap");
    node.before(span);
    span.append(node);
    paragraph.segments.splice(index, 1, ...replaced);
    wrapped++;
  }
  return wrapped;
}

export function renderBoundaries(
  paragraph: Paragraph,
  boundaries: number[],
  sources: Map<number, string>,
): number[] {
  const skipped: number[] = [];
  const { segments } = paragraph;
  for (const offset of [...boundaries].sort((a, b) => b - a)) {
    const source = sources.get(offset) ?? "budoux";
    const inside = segments.find((s) => s.start < offset && offset < s.end);
    if (inside) {
      if (inside.excluded) {
        skipped.push(offset);
        continue;
      }

      const rest = inside.node.splitText(offset - inside.start);
      rest.before(createWbr("split", source));
      continue;
    }

    const prev = segments.find((s) => s.end === offset && !s.excluded && s.end > s.start);
    const next = segments.find((s) => s.start === offset && !s.excluded && s.end > s.start);
    if (prev) outsideWrap(prev.node).after(createWbr("edge", source));
    else if (next) outsideWrap(next.node).before(createWbr("edge", source));
    else skipped.push(offset);
  }
  return skipped;
}

export interface StyleSnapshot {
  wordBreak: string;
  overflowWrap: string;
  lineBreak: string;
}

export function snapshotStyle(element: HTMLElement): StyleSnapshot {
  const style = getComputedStyle(element);
  return {
    wordBreak: style.wordBreak,
    overflowWrap: style.overflowWrap,
    lineBreak: style.getPropertyValue("line-break") || "auto",
  };
}

export function markProcessed(
  element: HTMLElement,
  mode: LayoutMode,
  snapshot: StyleSnapshot,
): void {
  if (element.hasAttribute(PROCESSED_ATTR)) return;
  if (!element.hasAttribute("style")) element.setAttribute(STYLE_FLAG_ATTR, "");
  element.style.setProperty("--phrase-original-word-break", snapshot.wordBreak);
  element.style.setProperty("--phrase-original-overflow-wrap", snapshot.overflowWrap);
  element.style.setProperty("--phrase-original-line-break", snapshot.lineBreak);
  element.setAttribute(PROCESSED_ATTR, mode);
}

const mergeWithNext = (node: Node | null) => {
  if (node?.nodeType !== Node.TEXT_NODE) return;
  const next = node.nextSibling;
  if (next?.nodeType === Node.TEXT_NODE) {
    (node as Text).appendData((next as Text).data);
    next.remove();
  }
};

export function resetDom(root: HTMLElement): void {
  for (const wbr of root.querySelectorAll(`wbr[${GENERATED_ATTR}]`)) {
    const kind = wbr.getAttribute(GENERATED_ATTR);
    const prev = wbr.previousSibling;
    wbr.remove();
    if (kind === "split") mergeWithNext(prev);
  }
  for (const span of root.querySelectorAll(`span[${GENERATED_ATTR}="wrap"]`)) {
    const first = span.firstChild;
    const last = span.lastChild;
    const before = span.previousSibling;
    span.replaceWith(...span.childNodes);

    if (last) mergeWithNext(last);
    if (first && before) mergeWithNext(before);
  }
  for (const element of root.querySelectorAll(`[${EXCLUDED_ATTR}="generated"]`)) {
    element.removeAttribute(EXCLUDED_ATTR);
  }
  const processed = [
    ...(root.hasAttribute(PROCESSED_ATTR) ? [root] : []),
    ...root.querySelectorAll<HTMLElement>(`[${PROCESSED_ATTR}]`),
  ];
  for (const element of processed) {
    element.removeAttribute(PROCESSED_ATTR);
    element.style.removeProperty("--phrase-original-word-break");
    element.style.removeProperty("--phrase-original-overflow-wrap");
    element.style.removeProperty("--phrase-original-line-break");
    if (element.hasAttribute(STYLE_FLAG_ATTR)) {
      if (!element.getAttribute("style")) element.removeAttribute("style");
      element.removeAttribute(STYLE_FLAG_ATTR);
    }
  }
}
