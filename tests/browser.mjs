// build 後の配信結果を Chromium で検証する。サーバーはテスト終了時に閉じる。
import assert from "node:assert/strict";
import { preview } from "vite";
import { chromium } from "playwright";

const server = await preview({ preview: { host: "127.0.0.1", port: 0, open: false } });
let browser;
try {
  const address = server.httpServer.address();
  const url = `http://127.0.0.1:${address.port}`;
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 320, height: 800 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(url);
  await page.waitForSelector("html[data-demo-ready]");
  const positions = await page
    .locator("#dummy-replace")
    .evaluate((el) =>
      [...el.childNodes].map((n) => (n.nodeType === Node.TEXT_NODE ? n.textContent : "|")).join(""),
    );
  assert.equal(positions, "ダミー|複合語|サンプル");
  assert.equal(await page.locator('[data-phrase="off"] wbr, code wbr').count(), 0);
  assert.equal(await page.locator("#strict-sample .phrase-protected").textContent(), "Dummy Brand");
  const initial = await page.locator("#sample").innerHTML();
  await page.click("#apply");
  assert.equal(await page.locator("#sample").innerHTML(), initial);
  await page.click("#reset");
  assert.equal(
    await page.locator("#sample").innerHTML(),
    await page.locator("#sample").getAttribute("data-original-html"),
  );
  for (const width of [320, 375, 768]) {
    await page.setViewportSize({ width, height: 800 });
    await page.click("#apply");
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      ),
      false,
    );
  }
  assert.deepEqual(errors, []);
  const noJs = await browser.newContext({ javaScriptEnabled: false });
  const plain = await noJs.newPage();
  await plain.goto(url);
  assert.equal(await plain.locator("[data-phrase-processed]").count(), 0);
  assert.ok((await plain.locator("#sample").textContent()).includes("ダミー商品名"));
  await noJs.close();
  console.log(
    "Browser checks passed: dictionary, exclusions, strict, reapply, reset, 3 widths, no JavaScript.",
  );
} finally {
  await browser?.close();
  await new Promise((resolve, reject) =>
    server.httpServer.close((error) => (error ? reject(error) : resolve())),
  );
}
