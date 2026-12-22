import { chromium, expect } from "@playwright/test";
import path from "node:path";
import { mkdir, writeFile } from "node:fs/promises";

const browser = await chromium.connectOverCDP("http://127.0.0.1:9225");
const page = browser.contexts().flatMap(context => context.pages()).find(page => page.url().startsWith("http://127.0.0.1:4173"));
if (!page) throw new Error("The isolated Folio verification window was not found.");
const fixturePath = path.resolve("tests/fixtures/folio-test.epub");
const result = await page.evaluate(async sourcePath => {
  if (!window.isTauri || !window.__TAURI_INTERNALS__) throw new Error("Expected a real Tauri host");
  const metadata = await window.__TAURI_INTERNALS__.invoke("read_book_metadata", { path: sourcePath });
  const { cover, ...details } = metadata;
  const raw = await window.__TAURI_INTERNALS__.invoke("read_epub_file", { path: sourcePath });
  const binary = new Uint8Array(raw);
  localStorage.setItem("folio.library.v1", JSON.stringify([{
    ...details, id: "native-fixture", sourcePath, design: "creative", subtitle: "", category: "未分类",
    status: "unread", progress: 0, favorite: false, demo: false, importedAt: Date.now(), lastOpened: 0,
  }]));
  localStorage.setItem("folio.theme", "light");
  localStorage.setItem("folio.reader.settings.v1", JSON.stringify({ fontSize: 20 }));
  return { isTauri: window.isTauri, title: metadata.title, rawArrayBuffer: raw instanceof ArrayBuffer, bytes: binary.byteLength, zipSignature: Array.from(binary.slice(0, 4)) };
}, fixturePath);
await page.reload();
await page.getByRole("button", { name: "阅读 Folio Test Book", exact: true }).click();
const content = page.frameLocator(".reader-viewport iframe");
await expect(content.getByRole("heading", { name: "A quiet beginning", exact: true })).toBeVisible();
await expect(content.locator(".chapter-lead")).toHaveCSS("font-style", "italic");
await expect.poll(() => content.locator(".chapter-image").evaluate(image => image.naturalWidth)).toBe(640);
await expect(page.locator(".reader-viewport iframe")).toHaveAttribute("sandbox", "allow-same-origin");
await expect(page.locator(".reader-viewport .epub-container")).toHaveCSS("overflow-x", "hidden");
await expect(content.locator("body")).toHaveCSS("overflow", "visible");
expect(await content.locator("body").evaluate(el => el.offsetHeight - el.clientHeight)).toBe(0);
await expect(page.getByLabel("阅读页码", { exact: true })).toHaveText(/^1 \/ \d+$/);
result.pages = await page.getByLabel("阅读页码", { exact: true }).textContent();
await page.locator(".reader-viewport").hover();
await page.mouse.wheel(0, 700);
await expect(page.getByLabel("阅读页码", { exact: true })).not.toHaveText(result.pages);
await page.mouse.wheel(0, -700);
await expect(page.getByLabel("阅读页码", { exact: true })).toHaveText(result.pages);
result.wheelPageTurns = true;
await page.getByRole("button", { name: "阅读设置", exact: true }).click();
await page.getByRole("button", { name: "增大字号", exact: true }).click();
await expect(content.locator("body")).toHaveCSS("font-size", "21px");
await expect(page.getByLabel("阅读页码", { exact: true })).toHaveText(/^\d+ \/ \d+$/);
await page.screenshot({ path: "artifacts/ui/folio-native-reading-settings.png" });
await page.getByRole("button", { name: "恢复默认", exact: true }).click();
await expect(content.locator("body")).toHaveCSS("font-size", "20px");
await page.getByRole("button", { name: "关闭阅读设置", exact: true }).click();
await expect(page.getByLabel("阅读页码", { exact: true })).toHaveText(/^\d+ \/ \d+$/);
result.fontSizeSettings = true;
await mkdir("artifacts/ui", { recursive: true });
await page.screenshot({ path: "artifacts/ui/folio-native-reading.png" });
await page.getByRole("dialog", { name: "阅读 Folio Test Book", exact: true }).getByRole("button", { name: "切换深色主题", exact: true }).click();
await expect(content.locator("body")).toHaveCSS("color", "rgb(197, 195, 186)");
await page.screenshot({ path: "artifacts/ui/folio-native-reading-dark.png" });
const firstPage = await page.getByLabel("阅读页码", { exact: true }).textContent();
await page.keyboard.press("ArrowRight");
await expect(page.getByLabel("阅读页码", { exact: true })).not.toHaveText(firstPage);
await page.keyboard.press("ArrowLeft");
await expect(page.getByLabel("阅读页码", { exact: true })).toHaveText(firstPage);
await page.getByRole("button", { name: "沉浸阅读", exact: true }).click();
await expect(page.locator(".reader-shell")).toHaveClass(/is-immersive/);
await expect(page.locator(".reader-toolbar, .reader-page-indicator")).toHaveCount(0);
const isFullscreen = () => page.evaluate(() => window.__TAURI_INTERNALS__.invoke("plugin:window|is_fullscreen", { label: "main" }));
await expect.poll(isFullscreen).toBe(true);
await page.screenshot({ path: "artifacts/ui/folio-native-reading-immersive.png" });
await page.keyboard.press("Escape");
await expect(page.locator(".reader-shell")).not.toHaveClass(/is-immersive/);
await expect.poll(isFullscreen).toBe(false);
await expect(page.locator(".reader-host")).toHaveCount(1);
result.nativeFullscreen = true;
result.keyboardPageTurns = true;
await page.getByRole("button", { name: "目录", exact: true }).click();
await page.locator(".reader-contents .chapter-title").nth(1).click();
await page.getByRole("button", { name: "目录", exact: true }).click();
await expect(page.getByLabel("阅读页码", { exact: true })).toHaveText(/^\d+(?:–\d+)? \/ \d+$/);
await expect(content.getByRole("heading", { name: "The next page", exact: true })).toBeVisible();
for (let attempt = 0; attempt < 20; attempt++) {
  const link = content.getByRole("link", { name: "short note", exact: true });
  const rect = await link.boundingBox();
  const viewport = await page.locator(".reader-viewport").boundingBox();
  if (rect && viewport && rect.x >= viewport.x && rect.y >= viewport.y &&
    rect.x + rect.width <= viewport.x + viewport.width &&
    rect.y + rect.height <= viewport.y + viewport.height) {
    await link.click();
    break;
  }
  const before = await page.getByLabel("阅读页码", { exact: true }).textContent();
  await page.getByRole("button", { name: "下一页", exact: true }).click();
  await expect(page.getByLabel("阅读页码", { exact: true })).not.toHaveText(before);
}
await expect(content.getByRole("heading", { name: "A short note", exact: true })).toBeInViewport();
result.rendered = true;
result.imagesAndStyles = true;
result.chapterNavigationAndFootnote = true;
result.bookScriptsRan = await page.evaluate(() => Boolean(window.__folioBookScriptRan || window.__folioBookEventRan));
result.horizontalScrollbar = false;
await writeFile("artifacts/native-reader-verification.json", JSON.stringify(result, null, 2));
console.log(JSON.stringify(result));
await page.getByRole("button", { name: "返回书库", exact: true }).click();
// Close only this isolated verification window, never a user's existing app.
await page.close();
await browser.close();
