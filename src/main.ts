// デモ用エントリ。組み込み先では CSS と initPhraseControl を読み込みます。
import "./phrase-control/phrase-control.css";
import "./demo.css";
import { initPhraseControl, phraseConfig, resetPhraseControl } from "./phrase-control";

const demoConfig = {
  ...phraseConfig,
  presets: { ...phraseConfig.presets, "strict-demo": { layout: { mode: "strict" as const } } },
};

// テストと復元の確認用。自動適用前の状態を保存する。
const root = document.querySelector<HTMLElement>("#sample")!;
root.dataset.originalHtml = root.innerHTML;

initPhraseControl(demoConfig);
document.querySelector("#reset")?.addEventListener("click", () => {
  document.querySelectorAll<HTMLElement>('[data-phrase="on"]').forEach(resetPhraseControl);
});
document.querySelector("#apply")?.addEventListener("click", () => initPhraseControl(demoConfig));
document.documentElement.dataset.demoReady = "true";
