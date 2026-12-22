import { test, expect, type Page } from "@playwright/test";
import { readFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const bytes = Array.from(
  readFileSync(path.resolve("tests/fixtures/folio-test.epub")),
);
const csp = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8")).app
  .security.csp;

async function openFixture(page: Page, mode = "normal", publication = bytes) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route("http://127.0.0.1:4173/", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      headers: { ...response.headers(), "content-security-policy": csp },
    });
  });
  await page.addInitScript(
    ({ bytes, mode }) => {
      if (localStorage.getItem("folio.library.v1") === null) localStorage.setItem(
        "folio.library.v1",
        JSON.stringify([
          {
            id: "fixture",
            title: "Folio Test Book",
            authors: ["Folio"],
            language: "en",
            sourcePath: "C:\\Books\\folio-test.epub",
            spine_items: 2,
            reading_order: [
              {
                index: 0,
                id: "chapter1",
                path: "OEBPS/chapter01.xhtml",
                linear: true,
              },
              {
                index: 1,
                id: "chapter2",
                path: "OEBPS/chapter02.xhtml",
                linear: true,
              },
            ],
            design: "creative",
            subtitle: "",
            category: "未分类",
            status: "unread",
            progress: 0,
            favorite: false,
            demo: false,
            importedAt: 1,
            lastOpened: 0,
          },
        ]),
      );
      let calls = 0;
      Object.assign(window, {
        isTauri: true,
        __TAURI_INTERNALS__: {
          invoke: async (command: string) => {
            if (command !== "read_epub_file")
              throw new Error(`Unexpected command ${command}`);
            calls++;
            if (mode === "retry" && calls === 1)
              throw new Error("无法打开电子书：文件暂时不可用");
            if (mode === "delayed")
              await new Promise((resolve) => setTimeout(resolve, 600));
            Object.assign(window, { __folioReadResolved: true });
            return new Uint8Array(bytes).buffer;
          },
        },
      });
    },
    { bytes: publication, mode },
  );
  await page.goto("/");
  await page
    .getByRole("button", { name: "阅读 Folio Test Book", exact: true })
    .click();
}

test("renders real EPUB paragraphs, linked CSS and archive images with book scripts isolated", async ({
  page,
}) => {
  const errors: string[] = [];
  const externalRequests: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => {
    if (request.url().includes("folio-external.invalid"))
      externalRequests.push(request.url());
  });
  await openFixture(page);
  const content = page.frameLocator(".reader-viewport iframe");
  await expect(
    content.getByRole("heading", { name: "A quiet beginning", exact: true }),
  ).toBeVisible();
  await expect(content.locator(".chapter-lead")).toHaveCSS(
    "font-style",
    "italic",
  );
  await expect
    .poll(() =>
      content
        .locator(".chapter-image")
        .evaluate((img: HTMLImageElement) => img.naturalWidth),
    )
    .toBe(640);
  await expect(page.locator(".reader-viewport iframe")).toHaveAttribute(
    "sandbox",
    "allow-same-origin",
  );
  await expect(
    content.locator("script, iframe, form, base, meta[http-equiv='refresh']"),
  ).toHaveCount(0);
  await expect(content.locator("[onload], [onerror]")).toHaveCount(0);
  await expect(
    content.locator("meta[http-equiv='Content-Security-Policy']"),
  ).toHaveCount(1);
  expect(
    await page.evaluate(
      () => (window as unknown as Record<string, unknown>).__folioBookScriptRan,
    ),
  ).toBeUndefined();
  expect(
    await page.evaluate(
      () => (window as unknown as Record<string, unknown>).__folioBookEventRan,
    ),
  ).toBeUndefined();
  expect(externalRequests).toEqual([]);
  expect(errors).toEqual([]);
});

async function waitForPages(page: Page) {
  await expect(page.getByLabel("阅读页码", { exact: true })).toHaveText(/^\d+ \/ \d+$/);
}

async function storedBook(page: Page) {
  return page.evaluate(() => JSON.parse(localStorage.getItem("folio.library.v1")!)[0]);
}

test("reading position survives reopening, reload and typography changes with visible cover progress", async ({ page }) => {
  await openFixture(page);
  await waitForPages(page);
  const indicator = page.getByLabel("阅读页码", { exact: true });
  for (let n = 0; n < 1; n++) {
    const before = await indicator.textContent();
    await page.getByRole("button", { name: "下一页", exact: true }).click();
    await expect(indicator).not.toHaveText(before!);
  }
  const saved = await storedBook(page);
  expect(saved.readingPosition.cfi).toMatch(/^epubcfi\(/);
  expect(saved.progress).toBeGreaterThan(0);
  expect(saved.progress).toBeLessThan(100);
  const savedPage = await indicator.textContent();
  await page.getByRole("button", { name: "返回书库", exact: true }).click();
  await expect(page.getByRole("progressbar")).toHaveCount(0);
  await expect(page.locator(".reading-status strong")).toHaveText(`${saved.progress}%`);
  await page.screenshot({ path: "artifacts/ui/folio-library-reading-progress.png" });
  await page.getByRole("button", { name: "阅读 Folio Test Book", exact: true }).click();
  await waitForPages(page);
  await expect(indicator).toHaveText(savedPage!);
  expect((await storedBook(page)).readingPosition.cfi).toBe(saved.readingPosition.cfi);
  await page.getByRole("button", { name: "返回书库", exact: true }).click();
  await page.reload();
  await page.getByRole("button", { name: "阅读 Folio Test Book", exact: true }).click();
  await waitForPages(page);
  await expect(indicator).toHaveText(savedPage!);
  await page.getByRole("button", { name: "阅读设置", exact: true }).click();
  const slider = page.getByRole("slider", { name: "字体大小", exact: true });
  await slider.focus(); await page.keyboard.press("End");
  await expect(page.frameLocator(".reader-viewport iframe").locator("body")).toHaveCSS("font-size", "32px");
  await waitForPages(page);
  const resizedPosition = (await storedBook(page)).readingPosition;
  const resizedPage = await indicator.textContent();
  await page.getByRole("button", { name: "返回书库", exact: true }).click();
  await page.reload();
  await page.getByRole("button", { name: "阅读 Folio Test Book", exact: true }).click();
  await waitForPages(page);
  await expect(indicator).toHaveText(resizedPage!);
  expect((await storedBook(page)).readingPosition.cfi).toBe(resizedPosition.cfi);
});

test("chapter jumps persist and only the final page completes the book", async ({ page }) => {
  await openFixture(page); await waitForPages(page);
  await page.getByRole("button", { name: "目录", exact: true }).click();
  await page.getByRole("button", { name: "The next page", exact: true }).click();
  await expect.poll(async () => (await storedBook(page)).readingPosition?.index).toBe(1);
  await page.getByRole("button", { name: "返回书库", exact: true }).click();
  await page.getByRole("button", { name: "阅读 Folio Test Book", exact: true }).click();
  await waitForPages(page);
  await expect(page.frameLocator(".reader-viewport iframe").getByRole("heading", { name: "The next page", exact: true })).toBeVisible();
  const next = page.getByRole("button", { name: "下一页", exact: true });
  for (let n = 0; n < 40 && await next.isEnabled(); n++) {
    expect((await storedBook(page)).progress).toBeLessThan(100);
    const before = await page.getByLabel("阅读页码", { exact: true }).textContent();
    await next.click();
    await expect(page.getByLabel("阅读页码", { exact: true })).not.toHaveText(before!);
  }
  await expect(next).toBeDisabled();
  await expect.poll(async () => (await storedBook(page)).progress).toBe(100);
  const lastPage = await page.getByLabel("阅读页码", { exact: true }).textContent();
  await page.getByRole("button", { name: "返回书库", exact: true }).click();
  await expect(page.getByText("已读完 · 100%", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "阅读 Folio Test Book", exact: true }).click();
  await waitForPages(page);
  await expect(page.getByLabel("阅读页码", { exact: true })).toHaveText(lastPage!);
  await page.getByRole("button", { name: "上一页", exact: true }).click();
  await expect.poll(async () => (await storedBook(page)).progress).toBeLessThan(100);
});

test("preferences only names formats supported today", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "偏好设置", exact: true }).click();
  const about = page.locator(".about-folio");
  await expect(about).toHaveText("folio.支持格式 · EPUB");
  await expect(about).not.toContainText(/PDF|版本|安静/);
  await page.screenshot({ path: "artifacts/ui/folio-preferences-supported-format.png" });
});

test("invalid legacy positions do not discard a book, and unread resets its checkpoint", async ({ page }) => {
  await openFixture(page); await waitForPages(page);
  await page.getByRole("button", { name: "下一页", exact: true }).click();
  await expect.poll(async () => (await storedBook(page)).progress).toBeGreaterThan(0);
  await page.getByRole("button", { name: "返回书库", exact: true }).click();
  await page.evaluate(() => {
    const books = JSON.parse(localStorage.getItem("folio.library.v1")!);
    books[0].readingPosition = { cfi: "broken", index: 999 };
    localStorage.setItem("folio.library.v1", JSON.stringify(books));
  });
  await page.reload();
  await expect(page.getByRole("button", { name: "阅读 Folio Test Book", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "阅读 Folio Test Book", exact: true }).click();
  await waitForPages(page);
  await expect(page.getByLabel("阅读页码", { exact: true })).toHaveText(/^1 \/ /);
  await page.getByRole("button", { name: "下一页", exact: true }).click();
  await expect.poll(async () => (await storedBook(page)).progress).toBeGreaterThan(0);
  await page.getByRole("button", { name: "返回书库", exact: true }).click();
  await page.getByRole("button", { name: "书籍信息 Folio Test Book", exact: true }).click();
  await page.getByLabel("修改阅读状态", { exact: true }).selectOption("unread");
  expect((await storedBook(page)).readingPosition).toBeUndefined();
  await page.getByRole("button", { name: "关闭书籍详情", exact: true }).click();
  await expect(page.getByRole("progressbar")).toHaveCount(0);
});

// Only click a link after turning to its actual page; do not let Playwright
// scroll a hidden CSS column into view and accidentally bypass pagination.
async function findLink(page: Page, name: string) {
  for (let attempt = 0; attempt < 24; attempt++) {
    const link = page.frameLocator(".reader-viewport iframe").getByRole("link", { name, exact: true });
    const rect = await link.count() ? await link.boundingBox() : null;
    const viewport = await page.locator(".reader-viewport").boundingBox();
    if (rect && viewport && rect.x >= viewport.x && rect.y >= viewport.y &&
      rect.x + rect.width <= viewport.x + viewport.width &&
      rect.y + rect.height <= viewport.y + viewport.height) return link;
    const next = page.getByRole("button", { name: "下一页", exact: true });
    if (await next.isDisabled()) break;
    const before = await page.getByLabel("阅读页码", { exact: true }).textContent();
    await next.click();
    await expect(page.getByLabel("阅读页码", { exact: true })).not.toHaveText(before!);
  }
  throw new Error(`Link ${name} was not reachable by turning pages`);
}

test("page turns, reading-order selection, cross-section links and footnotes work", async ({
  page,
}) => {
  await openFixture(page);
  const content = page.frameLocator(".reader-viewport iframe");
  await expect(
    content.getByRole("heading", { name: "A quiet beginning", exact: true }),
  ).toBeVisible();
  await waitForPages(page);
  await expect(page.getByRole("button", { name: "上一页", exact: true })).toBeDisabled();
  const initial = await page.getByLabel("阅读页码", { exact: true }).textContent();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByLabel("阅读页码", { exact: true })).not.toHaveText(initial!);
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByLabel("阅读页码", { exact: true })).toHaveText(initial!);
  await (await findLink(page, "the next page")).click();
  await expect(
    content.getByRole("heading", { name: "The next page", exact: true }),
  ).toBeVisible();
  await (await findLink(page, "short note")).click();
  await expect(content.getByRole("heading", { name: "A short note", exact: true })).toBeInViewport();
  for (let turn = 0; turn < 24; turn++) {
    const before = await page.getByLabel("阅读页码", { exact: true }).textContent();
    const [current, total] = before!.split(" / ").map(Number);
    if (current === total) break;
    await page.keyboard.press("ArrowRight");
    await expect(page.getByLabel("阅读页码", { exact: true })).not.toHaveText(before!);
  }
  await expect(page.getByRole("button", { name: "下一页", exact: true })).toBeDisabled();
  const last = await page.getByLabel("阅读页码", { exact: true }).textContent();
  const [range, total] = last!.split(" / ");
  expect(range!.split("–").at(-1)).toBe(total);
  await page.getByRole("button", { name: "目录", exact: true }).click();
  await page.locator(".reader-contents .chapter-title").first().click();
  await expect(
    content.getByRole("heading", { name: "A quiet beginning", exact: true }),
  ).toBeVisible();
});

test("wheel turns one page per gesture, edge clicks and iframe arrow keys work, fullscreen exits before the reader", async ({ page }) => {
  await page.setViewportSize({ width: 2560, height: 1440 });
  await openFixture(page);
  await waitForPages(page);
  const widthRatio = await page.locator(".reader-viewport").evaluate(el => el.clientWidth / innerWidth);
  expect(widthRatio).toBeGreaterThan(.65);
  expect(widthRatio).toBeLessThan(.85);
  await page.screenshot({ path: "artifacts/ui/folio-reading-wide.png" });
  const indicator = page.getByLabel("阅读页码", { exact: true });
  const initial = await indicator.textContent();
  await page.locator(".reader-viewport").hover();
  await page.mouse.wheel(0, 700);
  await expect(indicator).not.toHaveText(initial!);
  await page.mouse.wheel(0, -700);
  await expect(indicator).toHaveText(initial!);
  await page.frameLocator(".reader-viewport iframe").locator("body").evaluate(el => {
    for (let i = 0; i < 6; i++) el.dispatchEvent(new WheelEvent("wheel", { deltaY: 100, bubbles: true, cancelable: true }));
  });
  await expect(indicator).not.toHaveText(initial!);
  await page.keyboard.press("ArrowLeft");
  await expect(indicator).toHaveText(initial!);
  await expect(page.locator(".reader-viewport .epub-container")).toHaveCSS("overflow-y", "hidden");
  const next = page.getByRole("button", { name: "下一页", exact: true });
  await expect(next).toHaveCSS("cursor", /e-resize/);
  await next.click();
  await expect(indicator).not.toHaveText(initial!);
  await page.frameLocator(".reader-viewport iframe").locator("body").press("ArrowLeft");
  await expect(indicator).toHaveText(initial!);
  await expect(page.locator(".reader-footer, .reader-book-heading")).toHaveCount(0);
  // The test uses a native file bridge only; exercise the real browser fullscreen API.
  await page.evaluate(() => Object.assign(window, { isTauri: false }));
  await page.getByRole("button", { name: "沉浸阅读", exact: true }).click();
  await expect(page.locator(".reader-shell")).toHaveClass(/is-immersive/);
  expect(await page.evaluate(() => Boolean(document.fullscreenElement))).toBe(true);
  await expect(page.locator(".reader-toolbar, .reader-page-indicator")).toHaveCount(0);
  expect(await page.locator(".reader-viewport").evaluate(el => el.clientWidth / innerWidth)).toBeGreaterThan(.65);
  await page.screenshot({ path: "artifacts/ui/folio-reading-immersive.png" });
  await page.locator(".reader-viewport").hover();
  await page.mouse.wheel(0, 700);
  await page.keyboard.press("Escape");
  await expect(page.locator(".reader-shell")).not.toHaveClass(/is-immersive/);
  await expect(page.locator(".reader-host")).toHaveCount(1);
  await waitForPages(page);
  expect(await page.evaluate(() => Boolean(document.fullscreenElement))).toBe(false);
  await page.keyboard.press("Escape");
  await expect(page.locator(".reader-host")).toHaveCount(0);
});

test("reader settings resize actual text, recalculate pages and persist across reopening", async ({ page }) => {
  await openFixture(page);
  await waitForPages(page);
  const content = page.frameLocator(".reader-viewport iframe");
  await expect(content.locator(".chapter-lead")).toHaveCSS("font-family", /^Cambria,/);
  await expect(content.locator("body")).toHaveCSS("font-size", "20px");
  const before = Number((await page.getByLabel("阅读页码", { exact: true }).textContent())!.split(" / ")[1]);
  const settingsButton = page.getByRole("button", { name: "阅读设置", exact: true });
  const settingsBox = await settingsButton.boundingBox();
  const contentsBox = await page.getByRole("button", { name: "目录", exact: true }).boundingBox();
  expect(settingsBox!.x).toBeGreaterThan(contentsBox!.x);
  await settingsButton.click();
  const panel = page.getByRole("region", { name: "阅读设置面板", exact: true });
  const slider = panel.getByRole("slider", { name: "字体大小", exact: true });
  await slider.focus();
  await page.keyboard.press("End");
  await expect(content.locator("body")).toHaveCSS("font-size", "32px");
  await expect(content.locator(".chapter-lead")).toHaveCSS("font-size", "32px");
  await waitForPages(page);
  expect(Number((await page.getByLabel("阅读页码", { exact: true }).textContent())!.split(" / ")[1])).toBeGreaterThan(before);
  await expect(panel.getByRole("button", { name: "增大字号", exact: true })).toBeDisabled();
  await page.screenshot({ path: "artifacts/ui/folio-reading-settings.png" });
  await page.keyboard.press("Home");
  await expect(content.locator("body")).toHaveCSS("font-size", "16px");
  await expect(panel.getByRole("button", { name: "减小字号", exact: true })).toBeDisabled();
  await panel.getByRole("button", { name: "恢复默认", exact: true }).click();
  await expect(content.locator("body")).toHaveCSS("font-size", "20px");
  await panel.getByRole("button", { name: "增大字号", exact: true }).click();
  await expect(content.locator("body")).toHaveCSS("font-size", "21px");
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(settingsButton).toBeFocused();
  await expect(page.locator(".reader-host")).toHaveCount(1);
  await page.getByRole("button", { name: "返回书库", exact: true }).click();
  await page.reload();
  await page.getByRole("button", { name: "阅读 Folio Test Book", exact: true }).click();
  await expect(content.locator("body")).toHaveCSS("font-size", "21px");
  await waitForPages(page);
  await page.getByRole("button", { name: "目录", exact: true }).click();
  await page.locator(".reader-contents .chapter-title").nth(1).click();
  await expect(content.getByRole("heading", { name: "The next page", exact: true })).toBeVisible();
  await expect(content.locator("body")).toHaveCSS("font-size", "21px");
});

test("themes and resizing preserve real text; external links stay inside the reader boundary", async ({
  page,
}) => {
  await openFixture(page);
  const content = page.frameLocator(".reader-viewport iframe");
  await expect(
    content.getByRole("heading", { name: "A quiet beginning", exact: true }),
  ).toBeVisible();
  await waitForPages(page);
  const desktopPages = Number((await page.getByLabel("阅读页码", { exact: true }).textContent())!.split(" / ")[1]);
  mkdirSync("artifacts/ui", { recursive: true });
  await page.screenshot({ path: "artifacts/ui/folio-reading-light.png" });
  await page
    .getByRole("dialog", { name: "阅读 Folio Test Book", exact: true })
    .getByRole("button", { name: "切换深色主题", exact: true })
    .click();
  await expect(content.locator("body")).toHaveCSS(
    "color",
    "rgb(197, 195, 186)",
  );
  await expect(content.locator("html")).toHaveCSS("background-color", "rgb(44, 45, 43)");
  await expect(page.locator(".reader-shell")).toHaveCSS("background-color", "rgb(44, 45, 43)");
  await page.screenshot({ path: "artifacts/ui/folio-reading-dark.png" });
  await (await findLink(page, "An external reference")).click();
  await expect(
    page.getByText("外部链接暂不打开，阅读内容仍保留在本机。", { exact: true }),
  ).toBeVisible();
  expect(page.context().pages()).toHaveLength(1);
  await page.setViewportSize({ width: 390, height: 844 });
  await waitForPages(page);
  await expect.poll(async () => Number((await page.getByLabel("阅读页码", { exact: true }).textContent())!.split(" / ")[1])).toBeGreaterThan(desktopPages);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({ path: "artifacts/ui/folio-reading-mobile.png" });
  await content
    .getByRole("link", { name: "An external reference", exact: true })
    .focus();
  await page.keyboard.press("Escape");
  await expect(page.locator(".reader-host")).toHaveCount(0);
  await page.getByRole("button", { name: "在读", exact: true }).click();
  await expect(page.locator(".book-card")).toHaveCount(1);
});

test("a blank chapter after sanitizing never counts as a successful open", async ({page}) => {
  const require = createRequire(import.meta.url);
  const zip = await createRequire(require.resolve("epubjs"))("jszip").loadAsync(new Uint8Array(bytes));
  zip.file("OEBPS/chapter01.xhtml", '<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Title</title></head><body><script>1</script></body></html>');
  await openFixture(page, "normal", Array.from(await zip.generateAsync({type:"uint8array"})));
  await expect(page.getByRole("alert")).toContainText("没有可显示的正文");
  expect((await storedBook(page)).status).toBe("unread");
  expect((await storedBook(page)).readingPosition).toBeUndefined();
});

test("a missing-file error can be retried successfully", async ({ page }) => {
  await openFixture(page, "retry");
  await expect(page.getByRole("alert")).toContainText("文件暂时不可用");
  expect((await storedBook(page)).lastOpened).toBe(0);
  expect((await storedBook(page)).status).toBe("unread");
  await page.getByRole("button", { name: "重新加载", exact: true }).click();
  await expect(
    page
      .frameLocator(".reader-viewport iframe")
      .getByRole("heading", { name: "A quiet beginning", exact: true }),
  ).toBeVisible();
});

test("closing during a file read does not mount stale chapter frames", async ({
  page,
}) => {
  await openFixture(page, "delayed");
  await page.getByRole("button", { name: "返回书库", exact: true }).click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as unknown as Record<string, unknown>).__folioReadResolved,
      ),
    )
    .toBe(true);
  await expect(
    page.locator(".reader-host, .reader-viewport iframe"),
  ).toHaveCount(0);
});

// Use epub.js's own ZIP dependency to vary only the navigation and headings.
async function tocFixture(nav: boolean, inline = false) {
  const require = createRequire(import.meta.url);
  const zip = await createRequire(require.resolve("epubjs"))("jszip").loadAsync(new Uint8Array(bytes));
  const original = await zip.file("OEBPS/content.opf").async("string");
  const manifest = nav ? '<item id="nav" href="Nav/toc.xhtml" properties="nav" media-type="application/xhtml+xml"/>' : "";
  zip.file("OEBPS/content.opf", original.replace('version="2.0"', 'version="3.0"')
    .replace(/<item id="ncx"[^>]+>/, manifest).replace(' toc="ncx"', ""));
  zip.remove("OEBPS/toc.ncx");
  if (nav) zip.file("OEBPS/Nav/toc.xhtml", `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
    <body><nav epub:type="toc"><ol>
    <li><a href="../chapter01.xhtml">Opening</a><ol>
      <li><a href="../chapter01.xhtml#part%202">A second idea</a></li>
      <li><a href="../chapter01.xhtml#third">Another idea</a></li>
    </ol></li>
    <li><a href="../chapter02.xhtml#next-section">Closing</a></li>
    <li><a href="https://external.invalid/">External link</a></li>
    </ol></nav></body></html>`);
  zip.file("OEBPS/chapter01.xhtml", `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Sample</title></head>
    <body>${inline ? '<h1>Contents</h1><p><a href="#third">THREE</a></p><p><a href="#third">The third idea</a></p><a href="chapter02.xhtml">Closing</a>' : '<h1>Opening</h1>'}<p>A quiet beginning.</p>
    <h2 style="break-before:column" ${nav ? 'id="part 2"' : ''}>Second heading</h2><p>A second thought.</p>
    <h2 style="break-before:column" id="third">Third heading</h2><p>A third thought.</p></body></html>`);
  return Array.from<number>(await zip.generateAsync({type:"uint8array"}));
}

for (const nav of [true, false]) {
  test((nav ? "EPUB 3 navigation" : "fallback headings") + " jumps within one spine item and follows paging", async ({page}) => {
    await openFixture(page, "normal", await tocFixture(nav));
    await waitForPages(page);
    const toggle = page.getByRole("button", {name:"目录",exact:true});
    await toggle.click();
    const rail = page.getByRole("complementary",{name:"章节目录"});
    const second = rail.getByText(nav ? "A second idea" : "Second heading", {exact:true});
    await expect(second).toBeVisible();
    await expect(rail).not.toContainText("External link");
    await expect(rail).not.toContainText(".xhtml");
    await rail.getByRole("button",{name:"收起 Opening"}).click();
    await expect(second).toHaveCount(0);
    await rail.getByRole("button",{name:"展开 Opening"}).click();
    await second.click();
    await expect(page.getByLabel("阅读页码",{exact:true})).toHaveText(/^2 \/ /);
    await expect(second).toHaveAttribute("aria-current","location");
    await expect(page.frameLocator(".reader-viewport iframe").getByText("Second heading")).toBeInViewport();
    await page.keyboard.press("ArrowRight");
    await expect(rail.locator('[aria-current="location"]')).toHaveText(nav ? "Another idea" : "Third heading");
    await toggle.click();
    await waitForPages(page);
    await page.getByRole("button",{name:"返回书库",exact:true}).click();
    await page.getByRole("button",{name:"阅读 Folio Test Book",exact:true}).click();
    await waitForPages(page);
    await toggle.click();
    await expect(rail.locator('[aria-current="location"]')).toHaveText(nav ? "Another idea" : "Third heading");
    if (nav) {
      await page.locator(".reader-toolbar").getByRole("button", {name:"切换深色主题"}).click();
      await waitForPages(page);
      mkdirSync("artifacts/ui", {recursive:true});
      await page.screenshot({path:"artifacts/ui/reader-toc.png"});
      await rail.getByText("Closing", {exact:true}).click();
      await expect(page.frameLocator(".reader-viewport iframe").getByText("The next page", {exact:true})).toBeInViewport();
      await expect(rail.locator('[aria-current="location"]')).toHaveText("Closing");
    }
  });
}

test("inline Contents merges number and title links to the same anchor", async ({page}) => {
  await openFixture(page, "normal", await tocFixture(false, true));
  await waitForPages(page);
  await page.getByRole("button", {name:"目录", exact:true}).click();
  await page.getByRole("button", {name:"THREE The third idea"}).click();
  await expect(page.getByLabel("阅读页码",{exact:true})).toHaveText(/^3 \/ /);
  await expect(page.frameLocator(".reader-viewport iframe").getByText("Third heading")).toBeInViewport();
});
