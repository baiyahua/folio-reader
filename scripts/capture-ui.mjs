import { chromium } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { sampleBooks } from "../tests/fixtures/sample-books.ts";

await mkdir("artifacts/ui", { recursive: true });
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({
  viewport: { width: 1440, height: 1200 },
  deviceScaleFactor: 1,
});
await page.emulateMedia({ reducedMotion: "reduce" });
await page.addInitScript(books => {
  if (localStorage.getItem("folio.library.v1") === null) localStorage.setItem("folio.library.v1", JSON.stringify(books));
}, sampleBooks());
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
await page.goto("http://127.0.0.1:4173");
await page.getByRole("main", { name: "全部书籍", exact: true }).waitFor();
await page.screenshot({ path: "artifacts/ui/folio-light.png", fullPage: true });
console.log(
  JSON.stringify({
    errors,
    cards: await page.locator(".book-card").count(),
    overflow: await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
  }),
);
await page.getByRole("button", { name: "切换深色主题" }).click();
await page.screenshot({ path: "artifacts/ui/folio-dark.png", fullPage: true });
await page.setViewportSize({ width: 1120, height: 780 });
await page.screenshot({
  path: "artifacts/ui/folio-sidebar.png",
  fullPage: false,
});
await page.screenshot({
  path: "artifacts/ui/folio-library.png",
  fullPage: false,
});
await page
  .getByRole("button", { name: "阅读 The Psychology of Money", exact: true })
  .click();
await page.screenshot({
  path: "artifacts/ui/folio-reader.png",
  fullPage: false,
});
await page.keyboard.press("Escape");
await page.setViewportSize({ width: 1440, height: 1200 });
await page
  .getByRole("button", {
    name: "书籍信息 The Psychology of Money",
    exact: true,
  })
  .click();
await page.screenshot({
  path: "artifacts/ui/folio-detail.png",
  fullPage: true,
});
await page.keyboard.press("Escape");
await page.getByRole("button", { name: "切换浅色主题" }).click();
await page.setViewportSize({ width: 1120, height: 780 });
await page.screenshot({
  path: "artifacts/ui/folio-desktop.png",
  fullPage: true,
});
await page.setViewportSize({ width: 390, height: 844 });
await page.screenshot({
  path: "artifacts/ui/folio-mobile.png",
  fullPage: true,
});
// Isolated browser-only sample, matching the long-title case in the review.
await page.setViewportSize({ width: 1120, height: 780 });
await page
  .getByRole("button", {
    name: "取消收藏 The Undercover Economist",
    exact: true,
  })
  .click();
await page.evaluate(() => {
  const sample = JSON.parse(
    localStorage.getItem("folio.library.v1") ?? "[]",
  ).find((book) => book.id === "sample-economist");
  sample.title =
    "The Undercover Economist: Exposing Why the Rich Are Rich, the Poor Are Poor";
  sample.status = "unread";
  sample.progress = 0;
  localStorage.setItem("folio.library.v1", JSON.stringify([sample]));
  localStorage.setItem("folio.theme", "dark");
});
await page.reload();
await page.locator(".cover-button").hover();
await page.screenshot({
  path: "artifacts/ui/folio-refinements.png",
  fullPage: false,
});
console.log("Screenshots saved to artifacts/ui");
await browser.close();
