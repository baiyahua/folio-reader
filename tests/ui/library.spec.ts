import { test, expect } from "@playwright/test";
import { sampleBooks } from "../fixtures/sample-books";

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(books => {
    if (localStorage.getItem("folio.library.v1") === null) localStorage.setItem("folio.library.v1", JSON.stringify(books));
  }, sampleBooks());
});

test("desktop grid is aligned and responsive without horizontal overflow", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await expect(page.locator(".book-card")).toHaveCount(12);
  await expect(
    page.getByRole("main", { name: "全部书籍", exact: true }),
  ).toBeVisible();
  const boxes = await page.locator(".cover-wrap").evaluateAll((nodes) =>
    nodes.map((n) => {
      const r = n.getBoundingClientRect();
      return { top: r.top, width: r.width };
    }),
  );
  expect(new Set(boxes.slice(0, 6).map((b) => Math.round(b.top))).size).toBe(1);
  expect(
    Math.max(...boxes.map((b) => b.width)) -
      Math.min(...boxes.map((b) => b.width)),
  ).toBeLessThan(1);
  for (const width of [1440, 1120, 780, 390]) {
    await page.setViewportSize({ width, height: 844 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await expect(page.getByRole("button", { name: "打开导航" })).toBeVisible();
  expect(
    await page
      .locator(".sidebar")
      .evaluate((el) => el.getBoundingClientRect().right),
  ).toBeLessThanOrEqual(1);
  await page.getByRole("button", { name: "打开导航" }).click();
  await page.getByRole("button", { name: "最近阅读", exact: true }).click();
  await expect(page.locator(".book-card")).toHaveCount(5);
  expect(errors).toEqual([]);
});

test("search matches authors and titles, handles no results, supports Ctrl+K", async ({
  page,
}) => {
  await page.goto("/");
  await page.keyboard.press("Control+k");
  const search = page.getByRole("textbox", { name: "搜索书名或作者" });
  await expect(search).toBeFocused();
  await search.fill("harford");
  await expect(page.locator(".book-card")).toHaveCount(1);
  await expect(page.locator(".book-title")).toHaveText(
    "The Undercover Economist",
  );
  await search.fill("no such book");
  await expect(page.getByText("没有找到这本书", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "清除筛选", exact: true }).click();
  await expect(page.locator(".book-card")).toHaveCount(12);
});

test("status tabs select the correct books", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "在读", exact: true }).click();
  await expect(page.locator(".book-card")).toHaveCount(3);
  await page.locator(".status-tabs button").first().click();
  await expect(page.locator(".book-card")).toHaveCount(12);
});

test("cover deletion persists and the reading percentage aligns with EPUB", async ({ page }) => {
  await page.setViewportSize({ width: 1120, height: 780 });
  await page.goto("/");
  await page.getByRole("button", { name: "切换深色主题" }).click();
  await page.getByRole("button", { name: "最近阅读", exact: true }).click();
  const card = page.locator(".book-card").filter({ hasText: "The Undercover Economist" });
  const remove = card.getByRole("button", { name: "从书库删除 The Undercover Economist" });
  await expect(page.getByRole("button", { name: /收藏/ })).toHaveCount(0);
  await expect(card.locator(".format-label")).toHaveText("EPUB");
  await expect(card.locator(".reading-status")).toHaveText("在读 24%");
  await expect(remove).toHaveCSS("opacity", "0");
  const cover = card.locator(".cover-wrap");
  await cover.hover();
  await expect(remove).toHaveCSS("opacity", "1");
  const format = (await card.locator(".format-label").boundingBox())!;
  const status = (await card.locator(".reading-status").boundingBox())!;
  const bounds = (await cover.boundingBox())!;
  expect(status.x + status.width).toBeCloseTo(bounds.x + bounds.width, 0);
  expect(status.y + status.height).toBeCloseTo(format.y + format.height, 0);
  await card.screenshot({ path: "artifacts/ui/folio-cover-delete.png" });
  const before = await page.evaluate(() => localStorage.getItem("folio.library.v1"));
  let prompt = "";
  page.once("dialog", async dialog => {
    prompt = dialog.message();
    await dialog.dismiss();
  });
  await remove.click();
  expect(prompt).toContain("The Undercover Economist");
  expect(prompt).toContain("EPUB 原文件会保留");
  await expect(card).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("folio.library.v1"))).toBe(before);
  page.once("dialog", dialog => dialog.accept());
  await remove.click();
  await expect(page.locator(".reader-shell")).toHaveCount(0);
  await expect(card).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".book-card")).toHaveCount(11);
  await expect(card).toHaveCount(0);
});

test("native deletion requires the explicit confirm response", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => {
    const replies = ["取消", "确认删除"];
    let failedOnce = false;
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        async invoke(command: string) {
          if (command !== "plugin:dialog|message") throw new Error(command);
          if (!failedOnce) {
            failedOnce = true;
            throw new Error("Dialog unavailable");
          }
          return replies.shift();
        },
      },
    });
  });
  const card = page.locator(".book-card").filter({ hasText: "Walden" });
  const remove = card.locator(".cover-delete");
  await card.locator(".cover-wrap").hover();
  await remove.click();
  await expect(page.getByText("无法打开确认窗口，书籍未删除。")).toBeVisible();
  await remove.click();
  await expect(card).toBeVisible();
  await remove.click();
  await expect(card).toHaveCount(0);
});

test("library only shows all and reading tabs and always uses the grid", async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem("folio.view", "list"));
  await page.goto("/");
  await expect(page.locator(".status-tabs button")).toHaveText([
    "全部12",
    "在读",
  ]);
  await expect(page.locator(".book-grid")).toHaveCSS("display", "grid");
  await expect(page.locator(".book-title").first()).toHaveText(
    "The Psychology of Money",
  );
  await expect(
    page.locator(
      ".page-heading, .continue-reading, .library-footer, .view-controls, .book-list",
    ),
  ).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: "书籍排序" })).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "列表视图", exact: true }),
  ).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".book-grid")).toHaveCSS("display", "grid");
});

test("detail dialog changes status and restores keyboard focus", async ({
  page,
}) => {
  await page.goto("/");
  const opener = page.getByRole("button", {
    name: "书籍信息 The Psychology of Money",
    exact: true,
  });
  await opener.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toHaveAccessibleName("The Psychology of Money");
  await page
    .getByRole("combobox", { name: "修改阅读状态" })
    .selectOption("finished");
  await page
    .getByRole("combobox", { name: "修改书架分类" })
    .selectOption("文学与小说");
  await page.keyboard.press("Shift+Tab");
  expect(
    await dialog.evaluate((el) => el.contains(document.activeElement)),
  ).toBe(true);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
  await page.getByRole("button", { name: "在读", exact: true }).click();
  await expect(page.locator(".book-card")).toHaveCount(2);
});

test("cover and title open the reader, while information remains a separate action", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("textbox", { name: "搜索书名或作者" }).fill("Atomic");
  const cover = page.getByRole("button", {
    name: "阅读 Atomic Habits",
    exact: true,
  });
  await cover.click();
  const reader = page.getByRole("dialog", {
    name: "阅读 Atomic Habits",
    exact: true,
  });
  await expect(reader).toBeVisible();
  await expect(page.locator(".book-drawer")).toHaveCount(0);
  await expect(
    reader.getByText("示例书籍没有正文文件，请返回书库导入自己的 EPUB。", {
      exact: true,
    }),
  ).toBeVisible();
  await reader.getByRole("button", { name: "目录", exact: true }).click();
  await expect(
    reader.getByRole("complementary", { name: "章节目录" }),
  ).toBeVisible();
  await expect(reader.locator(".reader-book-heading")).toHaveCount(0);
  await reader.getByRole("button", { name: "返回书库", exact: true }).click();
  await expect(reader).toHaveCount(0);
  await expect(cover).toBeFocused();
  await expect(
    page.getByRole("textbox", { name: "搜索书名或作者" }),
  ).toHaveValue("Atomic");
  await page.locator(".book-title").click();
  await expect(reader).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(reader).toHaveCount(0);
});

test("details stay open on cancellation and confirmed deletion persists after reload", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByRole("button", { name: "书籍信息 Walden", exact: true })
    .click();
  const remove = page.getByRole("button", { name: "删除书籍", exact: true });
  page.once("dialog", dialog => dialog.dismiss());
  await remove.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.locator(".book-card")).toHaveCount(12);
  page.once("dialog", dialog => dialog.accept());
  await remove.click();
  await expect(page.locator(".book-card")).toHaveCount(11);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "书籍信息 Walden", exact: true }),
  ).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".book-card")).toHaveCount(11);
  const persisted = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("folio.library.v1") ?? "[]"),
  );
  expect(
    persisted.some((book: { id: string }) => book.id === "test-walden"),
  ).toBe(false);
});

test("sidebar contains only the requested controls and has no scrolling or clipped content", async ({
  page,
}) => {
  await page.goto("/");
  const sidebar = page.locator(".sidebar");
  await expect(sidebar.locator(".brand")).toHaveText("folio.");
  await expect(sidebar.locator(".main-nav button")).toHaveText([
    "全部书籍12",
    "最近阅读",
  ]);
  await expect(sidebar.locator(".bottom-link")).toHaveCount(1);
  await expect(sidebar.getByRole("button", { name: /偏好设置/ })).toBeVisible();
  for (const text of [
    "在书页之间，找回自己",
    "我的阅读空间",
    "我的收藏",
    "阅读笔记",
    "我的书架",
    "回收站",
    "READ AT YOUR OWN PACE",
  ]) {
    await expect(sidebar.getByText(text, { exact: true })).toHaveCount(0);
  }
  for (const [width, height] of [
    [1440, 900],
    [1120, 780],
    [780, 600],
    [390, 600],
  ]) {
    await page.setViewportSize({ width, height });
    const metrics = await sidebar.evaluate((el) => ({
      x: el.scrollWidth <= el.clientWidth,
      y: el.scrollHeight <= el.clientHeight,
      overflow: getComputedStyle(el).overflow,
    }));
    expect(metrics).toEqual({ x: true, y: true, overflow: "hidden" });
  }
});

test("theme persists and headings retain readable dark-mode colors", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "切换深色主题", exact: true }).click();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator(".brand")).toHaveCSS("color", "rgb(207, 206, 198)");
  await page.getByRole("button", { name: "偏好设置", exact: false }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "纸白", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("export downloads the current library and browser import reports its boundary", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page
      .locator(".toolbar")
      .getByRole("button", { name: "导出书单", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "偏好设置", exact: true }).click();
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "导出书单", exact: true }).click();
  const download = await downloadPromise;
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream!) chunks.push(Buffer.from(chunk));
  const data = JSON.parse(Buffer.concat(chunks).toString());
  expect(data.version).toBe(1);
  expect(data.books).toHaveLength(12);
  await page.keyboard.press("Escape");
  await page.locator('input[type="file"]').setInputFiles({
    name: "test.epub",
    mimeType: "application/epub+zip",
    buffer: Buffer.from("not an epub"),
  });
  await expect(page.getByRole("alert")).toContainText("请使用 Folio 桌面应用");
  await expect(page.locator(".book-card")).toHaveCount(12);
});

test("desktop IPC import replaces samples, displays a cover and keeps reading order", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const host = window as unknown as {
      isTauri: boolean;
      __TAURI_INTERNALS__: { invoke: (command: string) => Promise<unknown> };
    };
    host.isTauri = true;
    host.__TAURI_INTERNALS__ = {
      invoke: async (command) => {
        if (command === "plugin:dialog|open")
          return ["C:\\Books\\我的测试书.epub"];
        if (command === "read_book_metadata")
          return {
            title: "The Undercover Economist: Exposing Why the Rich Are Rich",
            authors: ["测试作者"],
            language: "zh",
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
            cover: {
              mime: "image/png",
              bytes: Array.from(
                Uint8Array.from(
                  atob(
                    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aHAAAAABJRU5ErkJggg==",
                  ),
                  (c) => c.charCodeAt(0),
                ),
              ),
            },
          };
        throw new Error(`Unexpected command ${command}`);
      },
    };
  });
  await page.goto("/");
  await page.getByRole("button", { name: "导入书籍", exact: true }).click();
  await expect(page.locator(".book-card")).toHaveCount(1);
  await expect(page.locator(".book-cover img")).toHaveCount(1);
  await expect(page.locator(".book-title")).toHaveText(
    "The Undercover Economist",
  );
  await expect(page.locator(".book-author")).toHaveCSS("font-size", "11px");
  await page.locator(".cover-button").hover();
  await expect(page.locator(".cover-open")).toHaveCount(0);
  await expect(page.locator(".bottom-link kbd")).toHaveCount(0);
  await page.getByRole("button", { name: "导入书籍", exact: true }).click();
  await expect(page.locator(".book-card")).toHaveCount(1);
  await page
    .getByRole("button", {
      name: "书籍信息 The Undercover Economist: Exposing Why the Rich Are Rich",
      exact: true,
    })
    .click();
  await expect(page.getByRole("dialog")).toHaveAccessibleName(
    "The Undercover Economist: Exposing Why the Rich Are Rich",
  );
  await expect(page.locator(".detail-spine > button")).toHaveCount(2);
  await page.locator(".detail-spine > button").last().click();
  await expect(page.locator(".selected-path")).toHaveText(
    "OEBPS/chapter02.xhtml",
  );
  await page.keyboard.press("Escape");
  await page.reload();
  await expect(page.locator(".book-title")).toHaveText(
    "The Undercover Economist",
  );
});

test("failed desktop import keeps the sample library", async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        invoke: async (command: string) => {
          if (command === "plugin:dialog|open") return ["C:\\bad.epub"];
          throw new Error("无法解析 EPUB：损坏的文件");
        },
      },
    });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "导入书籍", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("无法解析 EPUB");
  await expect(page.getByRole("alert")).toContainText("bad.epub");
  await expect(page.locator(".book-card")).toHaveCount(12);
});

test("batch import lists broken books and only persists readable ones", async ({page}) => {
  await page.addInitScript(() => {
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        invoke: async (command: string, args: { path: string }) => {
          if (command === "plugin:dialog|open")
            return ["C:\\Books\\broken.epub", "C:\\Books\\empty.epub", "C:\\Books\\valid.epub"];
          if (command !== "read_book_metadata") throw new Error(command);
          if (args.path.endsWith("broken.epub")) throw "EPUB 第 2 个阅读条目引用的正文文件缺失。";
          if (args.path.endsWith("empty.epub")) return { reading_order: [] };
          return { title: "Readable", authors: [], language: "en", spine_items: 1,
            reading_order: [{index:0, id:"intro", path:"intro.xhtml", linear:true}] };
        },
      },
    });
  });
  await page.goto("/");
  await page.getByRole("button", {name:"导入书籍"}).click();
  const alert = page.getByRole("alert");
  await expect(alert).toContainText("已导入 1 本，2 本导入失败");
  await expect(alert).toContainText("broken.epub：EPUB 第 2 个阅读条目引用的正文文件缺失");
  await expect(alert).toContainText("empty.epub：没有可打开的正文");
  await page.reload();
  await expect(page.locator(".book-title")).toHaveText(["Readable"]);
});

test("empty and corrupt storage do not silently repopulate or overwrite the library", async ({
  page,
}) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem("test.initialized")) {
      localStorage.setItem("folio.library.v1", "[]");
      localStorage.setItem("test.initialized", "1");
    }
  });
  await page.goto("/");
  await expect(page.locator(".book-card")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "导入第一本书", exact: true }),
  ).toBeVisible();
  await page.evaluate(() =>
    localStorage.setItem("folio.library.v1", "{broken"),
  );
  await page.reload();
  await expect(page.getByRole("alert")).toContainText("书库记录暂时无法读取");
  await page.getByRole("button", { name: "导入第一本书", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("避免覆盖");
  expect(
    await page.evaluate(() => localStorage.getItem("folio.library.v1")),
  ).toBe("{broken");
});
