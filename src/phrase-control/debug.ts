/**
 * デバッグ用の console 出力と、改行候補の可視化。
 * 可視化は本文の外側のレイヤーに描画し、文字幅や改行位置を変えない。
 */

import { GENERATED_ATTR } from "./dom";
import type { PhraseDebugResult } from "./types";

export function formatBoundaries(text: string, boundaries: number[]): string {
  let out = "";
  let start = 0;
  for (const b of boundaries) {
    out += `${text.slice(start, b)} | `;
    start = b;
  }
  return (out + text.slice(start)).replace(/\s+/gu, " ").trim();
}

export function logResults(
  results: PhraseDebugResult[],
  globalWarnings: string[],
  elapsedMs: number,
  options: { logBoundaries: boolean; warnConflicts: boolean },
): void {
  const changed = results.filter((r) => r.changes.some((c) => c.ruleId));
  console.groupCollapsed(
    `[phrase-control] ${results.length} paragraphs, ${changed.length} changed by dictionary, ${elapsedMs.toFixed(1)}ms`,
  );
  for (const warning of globalWarnings) console.warn(warning);
  if (options.logBoundaries) {
    for (const r of results) {
      const dictionaryChanges = r.changes.filter((c) => c.ruleId);
      const validationChanges = r.changes.filter((c) => !c.ruleId);
      console.groupCollapsed(formatBoundaries(r.text, r.resolvedBoundaries).slice(0, 60));
      console.log("element", r.element, r.preset ? `preset=${r.preset}` : "");
      console.log("Original:  ", formatBoundaries(r.text, r.originalBoundaries));
      console.log("Dictionary:", formatBoundaries(r.text, r.dictionaryBoundaries));
      console.log("Resolved:  ", formatBoundaries(r.text, r.resolvedBoundaries));
      if (r.matches.length)
        console.table(r.matches.map((m) => ({ ...m, text: r.text.slice(m.start, m.end) })));
      if (dictionaryChanges.length) console.table(dictionaryChanges);
      if (validationChanges.length) console.log("removed by validation", validationChanges);
      if (options.warnConflicts) r.warnings.forEach((w) => console.warn(w));
      console.groupEnd();
    }
  }
  console.groupEnd();
}

const OVERLAY_ID = "phrase-debug-overlay";

export function visualizeBoundaries(roots: HTMLElement[]): () => void {
  let overlay = document.getElementById(OVERLAY_ID);
  if (!overlay) {
    overlay = document.createElement("div");
    overlay.id = OVERLAY_ID;
    overlay.className = "phrase-debug-overlay";
    overlay.setAttribute("aria-hidden", "true");
    document.body.append(overlay);
  }
  const layer = overlay;

  const draw = () => {
    layer.replaceChildren();
    const range = document.createRange();
    for (const root of roots) {
      for (const wbr of root.querySelectorAll(`wbr[${GENERATED_ATTR}]`)) {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        walker.currentNode = wbr;
        const text = walker.nextNode() as Text | null;
        if (!text?.data) continue;
        range.setStart(text, 0);
        range.setEnd(
          text,
          Math.min(text.data.length, (text.data.codePointAt(0) ?? 0) > 0xffff ? 2 : 1),
        );
        const rect = range.getClientRects()[0];
        if (!rect) continue;
        const marker = document.createElement("span");
        marker.className = "phrase-debug-marker";
        marker.dataset.source = wbr.getAttribute("data-phrase-source") ?? "budoux";
        marker.style.left = `${rect.left + window.scrollX - 1}px`;
        marker.style.top = `${rect.top + window.scrollY}px`;
        marker.style.height = `${rect.height}px`;
        layer.append(marker);
      }
    }
  };

  draw();
  const observer = new ResizeObserver(() => draw());
  roots.forEach((root) => observer.observe(root));
  void document.fonts?.ready.then(draw);
  return () => {
    observer.disconnect();
    layer.remove();
  };
}
