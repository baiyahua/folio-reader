import { chromium, expect } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
const browser = await chromium.connectOverCDP("http://127.0.0.1:9228");
const page = browser.contexts().flatMap(c => c.pages()).find(p => p.url().startsWith("http://127.0.0.1:1420"));
if (!page) throw new Error("Isolated native reader not found");
const reportPath = "artifacts/native-progress-verification.json";
if (process.argv[2] === "seed") {
  await page.evaluate(async sourcePath => {
    if (!window.isTauri) throw new Error("Native host required");
    const { cover, ...metadata } = await window.__TAURI_INTERNALS__.invoke("read_book_metadata", { path: sourcePath });
    localStorage.setItem("folio.library.v1", JSON.stringify([{ ...metadata, id: "progress-check", sourcePath, design: "creative", subtitle: "", category: "未分类", status: "unread", progress: 0, favorite: false, demo: false, importedAt: 1, lastOpened: 0 }]));
    localStorage.setItem("folio.theme", "dark");
  }, path.resolve("tests/fixtures/folio-test.epub"));
  await page.reload();
  await page.getByRole("button", { name: "阅读 Folio Test Book", exact: true }).click();
  const indicator = page.getByLabel("阅读页码", { exact: true });
  await expect(indicator).toHaveText(/^\d+ \/ \d+$/);
  const before = await indicator.textContent();
  await page.getByRole("button", { name: "下一页", exact: true }).click();
  await expect(indicator).not.toHaveText(before);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("folio.library.v1"))[0]);
  expect(saved.readingPosition?.cfi).toMatch(/^epubcfi\(/);
  expect(saved.progress).toBeGreaterThan(0);
  await writeFile(reportPath, JSON.stringify({ nativeHost: true, page: await indicator.textContent(), position: saved.readingPosition, percentage: saved.progress, restartVerified: false }, null, 2));
  await page.getByRole("button", { name: "返回书库", exact: true }).click();
  await page.screenshot({ path: "artifacts/ui/folio-native-reading-progress.png" });
  await page.getByRole("button", { name: "偏好设置", exact: true }).click();
  await expect(page.locator(".about-folio")).toHaveText("folio.支持格式 · EPUB");
  await page.screenshot({ path: "artifacts/ui/folio-native-preferences-format.png" });
} else {
  const report = JSON.parse(await readFile(reportPath, "utf8"));
  const persisted = await page.evaluate(() => JSON.parse(localStorage.getItem("folio.library.v1"))[0]);
  expect(persisted.readingPosition).toEqual(report.position);
  await page.getByRole("button", { name: "阅读 Folio Test Book", exact: true }).click();
  await expect(page.getByLabel("阅读页码", { exact: true })).toHaveText(report.page);
  report.restartVerified = true;
  await writeFile(reportPath, JSON.stringify(report, null, 2));
}
console.log(`Native reading progress ${process.argv[2]} passed.`);
await browser.close();
