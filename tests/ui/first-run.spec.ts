import { test, expect } from "@playwright/test";
import { sampleBooks } from "../fixtures/sample-books";

test("fresh installation starts with an empty library, not sample books", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".book-card")).toHaveCount(0);
  await expect(page.getByText("下一本好书，从这里开始", { exact: true })).toBeVisible();
  await expect(page.getByText("导入一本 EPUB，建立属于自己的阅读空间。", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.locator(".book-card")).toHaveCount(0);
  await page.screenshot({ path: "artifacts/ui/folio-release-empty-library.png" });
});

test("upgrade removes persisted built-in samples while preserving imported books and progress", async ({ page }) => {
  const legacy = sampleBooks().map(book => ({ ...book, id: book.id.replace(/^test-/, "sample-") }));
  const imported = { ...legacy[0]!, id: "real-import", demo: false, sourcePath: "D:\\Books\\real.epub", progress: 42, readingPosition: { cfi: "epubcfi(/6/2!/4/2/1:0)", index: 0 }, reading_order: [{ index: 0, id: "chapter1", path: "chapter.xhtml", linear: true }] };
  await page.addInitScript(books => {
    if (localStorage.getItem("folio.library.v1") === null) localStorage.setItem("folio.library.v1", JSON.stringify(books));
  }, [...legacy, imported]);
  await page.goto("/");
  await expect(page.locator(".book-card")).toHaveCount(1);
  await expect(page.locator(".reading-status strong")).toHaveText("42%");
  const persisted = await page.evaluate(() => JSON.parse(localStorage.getItem("folio.library.v1")!));
  expect(persisted).toEqual([imported]);
  await page.reload();
  await expect(page.locator(".book-card")).toHaveCount(1);
});
