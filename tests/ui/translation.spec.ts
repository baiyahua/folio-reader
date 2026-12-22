import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
const bytes = Array.from(readFileSync("tests/fixtures/folio-test.epub"));

async function setup(page: Page, enabled = false, mode = "normal") {
  await page.addInitScript(({ bytes, enabled, mode }) => {
    const w = window as any;
    w.__translationCalls = []; w.__translationCancels = []; w.__translationConfigCalls = []; w.__keyPageCalls = [];
    let profiles = enabled ? [{ id: "initial", number: 1, provider: "deepseek", model: "deepseek-flash" }] : [];
    let activeId: string | null = enabled ? "initial" : null;
    let nextNumber = enabled ? 2 : 1;
    const settings = () => ({ enabled, active_id: activeId, profiles: profiles.map(p => ({ ...p })), notice: "" });
    w.__modelCalls = []; w.__translationSettings = settings;
    let attempts = 0;
    const cache = new Map<string, string>();
    const pending = new Map<string, () => void>();
    localStorage.setItem("folio.library.v1", JSON.stringify([{ id: "translation-book", title: "Folio Test Book", authors: ["Folio"], language: "en", sourcePath: "C:\\Books\\test.epub", reading_order: [{ index: 0, id: "chapter1", path: "OEBPS/chapter01.xhtml", linear: true }, { index: 1, id: "chapter2", path: "OEBPS/chapter02.xhtml", linear: true }], spine_items: 2, design: "creative", subtitle: "", category: "未分类", status: "unread", progress: 0, favorite: false, demo: false, importedAt: 1, lastOpened: 0 }]));
    Object.assign(w, { isTauri: true, __TAURI_INTERNALS__: { invoke: async (command: string, args: any) => {
      if (command === "read_epub_file") return new Uint8Array(bytes).buffer;
      if (command === "open_translation_key_page") { w.__keyPageCalls.push(args); if (w.__failKeyPage) throw "无法打开浏览器，请手动访问 DeepSeek 官方密钥页面。"; return; }
      if (command === "get_translation_settings") return settings();
      if (command === "list_translation_models") {
        w.__modelCalls.push({ requestId: args.requestId, provider: args.provider });
        if (args.apiKey === "bad-key") throw "认证失败，请检查 API Key";
        if (args.apiKey === "slow-key") await new Promise(resolve => setTimeout(resolve, 1000));
        return { discovery_id: args.requestId, models: args.apiKey === "another-account" ? [{ id: "account-only-model", name: "Account model" }] : [{ id: "deepseek-flash", name: "Fast" }, { id: "deepseek-v4-pro", name: "Pro" }] };
      }
      if (command === "add_translation_profile") {
        const number = nextNumber++;
        profiles.push({ id: `profile-${number}`, number, provider: args.provider, model: args.model });
        activeId ??= `profile-${number}`;
        w.__translationConfigCalls.push({ command, suppliedKey: Boolean(args.apiKey), model: args.model }); cache.clear();
        return settings();
      }
      if (command === "set_translation_enabled") { enabled = args.enabled; cache.clear(); return settings(); }
      if (command === "select_translation_profile") { activeId = args.profileId; cache.clear(); return settings(); }
      if (command === "cancel_translation") { w.__translationCancels.push(args.requestId); pending.get(args.requestId)?.(); return; }
      if (command === "translate_text") {
        w.__translationCalls.push({ ...args, profileId: activeId }); attempts++;
        if (mode === "retry" && attempts === 1) throw "认证失败，请检查 API Key 和模型访问权限";
        const key = JSON.stringify(args.input);
        if (cache.has(key)) return { text: cache.get(key), elapsed_ms: 0, cached: true };
        if (mode === "slow") await new Promise<void>((resolve, reject) => { const timer = setTimeout(resolve, 800); pending.set(args.requestId, () => { clearTimeout(timer); reject("翻译已取消"); }); });
        pending.delete(args.requestId); cache.set(key, "书");
        return { text: "书", elapsed_ms: 175, cached: false };
      }
      throw `Unexpected command ${command}`;
    } } });
  }, { bytes, enabled, mode });
  await page.goto("/");
}
async function openReader(page: Page) {
  await page.getByRole("button", { name: "阅读 Folio Test Book", exact: true }).click();
  await expect(page.getByLabel("阅读页码", { exact: true })).toHaveText(/^\d+ \/ \d+$/);
}
async function selectWord(page: Page, word = "book", selector = ".chapter-lead") {
  await page.frameLocator(".reader-viewport iframe").locator(selector).evaluate((element, word) => {
    const walk = element.ownerDocument.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    let node: Node | null;
    while ((node = walk.nextNode())) {
      const index = node.textContent?.indexOf(word) ?? -1;
      if (index < 0) continue;
      const range = element.ownerDocument.createRange(); range.setStart(node, index); range.setEnd(node, index + word.length);
      const selection = element.ownerDocument.getSelection()!; selection.removeAllRanges(); selection.addRange(range);
      element.ownerDocument.dispatchEvent(new Event("selectionchange")); return;
    }
    throw new Error("Word not found");
  }, word);
}
const popup = (page: Page) => page.getByRole("region", { name: "选词翻译", exact: true });
const calls = (page: Page) => page.evaluate(() => (window as any).__translationCalls);

async function selectWordAfterReflow(page: Page) {
  // Fullscreen state changes before the EPUB iframe finishes resizing. A range
  // made during that transition can be detached or cleared by the next layout.
  // Retry only this selection gesture against the current frame, and require
  // the actual popup. A persistent translation failure still fails the test.
  await expect(async () => {
    await selectWord(page);
    await expect(popup(page)).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 5000, intervals: [100, 200, 400] });
}

test("translation defaults off; saving connection enables explicit sentence-only translation", async ({ page }) => {
  await setup(page); await openReader(page); await selectWord(page);
  await expect(popup(page)).toHaveCount(0); expect(await calls(page)).toEqual([]);
  await page.getByRole("button", { name: "返回书库", exact: true }).click();
  await page.getByRole("button", { name: "偏好设置", exact: true }).click();
  const preferences = page.getByRole("dialog", { name: "偏好设置", exact: true });
  await preferences.getByRole("switch", { name: "启用划词翻译", exact: true }).check();
  await expect(preferences.getByText("尚未添加翻译配置", { exact: true })).toBeVisible();
  await preferences.getByRole("button", { name: "添加配置", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "添加翻译配置", exact: true });
  await expect(editor.getByRole("button", { name: "保存配置", exact: true })).toBeDisabled();
  await expect(editor.getByLabel("模型提供商", { exact: true }).locator("option")).toHaveCount(1);
  await editor.getByLabel("API Key", { exact: true }).fill("test-only-credential");
  await expect(editor.getByLabel("模型", { exact: true })).toBeEnabled();
  await editor.getByLabel("模型", { exact: true }).selectOption("deepseek-flash");
  await page.screenshot({ path: "artifacts/ui/folio-translation-add.png" });
  await editor.getByRole("button", { name: "保存配置", exact: true }).click();
  await expect(editor).toHaveCount(0);
  await expect(preferences.getByRole("status")).toContainText("翻译配置已保存");
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain("test-only-credential");
  await page.screenshot({ path: "artifacts/ui/folio-translation-settings.png" });
  await page.keyboard.press("Escape"); await openReader(page); await selectWord(page);
  await expect(popup(page).getByRole("button", { name: "翻译", exact: true })).toBeVisible();
  expect(await calls(page)).toEqual([]);
  await popup(page).getByRole("button", { name: "翻译", exact: true }).click();
  await expect(popup(page).getByRole("status")).toHaveText("书");
  const requests = await calls(page);
  expect(requests).toHaveLength(1);
  expect(requests[0].input).toEqual({ text: "book", sentence: "A book is a small invitation to look at an ordinary day with a little more attention.", selection_start: 2 });
  await expect(popup(page)).toContainText("175 ms");
  await page.screenshot({ path: "artifacts/ui/folio-selection-translation.png" });
  await page.keyboard.press("Escape"); await expect(popup(page)).toHaveCount(0); await expect(page.locator(".reader-host")).toHaveCount(1);
});

test("inline nodes and repeated selection keep sentence context and return cached results", async ({ page }) => {
  await setup(page, true); await openReader(page);
  await page.frameLocator(".reader-viewport iframe").locator(".chapter-lead").evaluate(el => { el.innerHTML = 'First sentence. The <em>book</em> is useful. Another sentence.'; });
  await selectWord(page); await popup(page).getByRole("button", { name: "翻译", exact: true }).click();
  await expect(popup(page).getByRole("status")).toHaveText("书");
  expect((await calls(page))[0].input).toEqual({ text: "book", sentence: "The book is useful.", selection_start: 4 });
  await page.keyboard.press("Escape"); await selectWord(page);
  await popup(page).getByRole("button", { name: "翻译", exact: true }).click();
  await expect(popup(page)).toContainText("本地缓存");
});

test("late requests are cancelled on paging and do not overwrite a new selection", async ({ page }) => {
  await setup(page, true, "slow"); await openReader(page); await selectWord(page);
  await popup(page).getByRole("button", { name: "翻译", exact: true }).click();
  await expect(popup(page).getByRole("status")).toContainText("正在翻译");
  await page.keyboard.press("ArrowRight"); await expect(popup(page)).toHaveCount(0);
  await expect(page.getByLabel("阅读页码", { exact: true })).not.toHaveText(/^1 \/ /);
  await expect.poll(() => page.evaluate(() => (window as any).__translationCancels.length)).toBe(1);
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByLabel("阅读页码", { exact: true })).toHaveText(/^1 \/ /);
  await selectWord(page, "invitation");
  await expect(popup(page).getByRole("button", { name: "翻译", exact: true })).toBeVisible();
  expect(await calls(page)).toHaveLength(1);
});

test("errors can be retried; fullscreen and disabling keep translation local until a click", async ({ page }) => {
  await setup(page, true, "retry"); await openReader(page); await selectWord(page);
  await popup(page).getByRole("button", { name: "翻译", exact: true }).click();
  await expect(popup(page).getByRole("alert")).toContainText("认证失败");
  await popup(page).getByRole("button", { name: "重试翻译", exact: true }).click();
  await expect(popup(page).getByRole("status")).toHaveText("书");
  await page.keyboard.press("Escape");
  const beforeFullscreen = await calls(page);
  await page.evaluate(() => Object.assign(window, { isTauri: false }));
  await page.getByRole("button", { name: "沉浸阅读", exact: true }).click();
  await expect(page.locator(".reader-shell")).toHaveClass(/is-immersive/);
  await selectWordAfterReflow(page);
  expect(await calls(page)).toEqual(beforeFullscreen);
  await page.keyboard.press("Escape"); await expect(page.locator(".reader-shell")).toHaveClass(/is-immersive/);
  await page.keyboard.press("Escape"); await expect(page.locator(".reader-shell")).not.toHaveClass(/is-immersive/);
  await page.evaluate(() => Object.assign(window, { isTauri: true }));
  await page.getByRole("button", { name: "返回书库", exact: true }).click();
  await page.getByRole("button", { name: "偏好设置", exact: true }).click();
  await page.getByRole("switch", { name: "启用划词翻译", exact: true }).uncheck();
  await page.keyboard.press("Escape"); await openReader(page); await selectWord(page);
  await expect(popup(page)).toHaveCount(0);
});

test("multiple saved profiles use one radio selection; closing and toggling preserve the list", async ({ page }) => {
  await setup(page, true);
  await page.getByRole("button", { name: "偏好设置", exact: true }).click();
  const preferences = page.getByRole("dialog", { name: "偏好设置", exact: true });
  await preferences.getByRole("button", { name: "添加配置", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "添加翻译配置", exact: true });
  await editor.getByLabel("API Key", { exact: true }).fill("another-account");
  await expect(editor.getByLabel("模型", { exact: true })).toBeEnabled();
  await expect(editor.getByLabel("模型", { exact: true }).locator("option")).toHaveCount(2);
  await editor.getByLabel("模型", { exact: true }).selectOption("account-only-model");
  await editor.getByRole("button", { name: "保存配置", exact: true }).click();
  await expect(editor).toHaveCount(0);
  await expect(preferences.getByRole("radio", { name: "使用 DeepSeek 配置 1", exact: true })).toBeChecked();
  await preferences.getByRole("radio", { name: "使用 DeepSeek 配置 2", exact: true }).check();
  await expect(preferences.getByRole("radio", { name: "使用 DeepSeek 配置 1", exact: true })).not.toBeChecked();
  await expect(preferences.locator('input[type="radio"]:checked')).toHaveCount(1);
  await page.screenshot({ path: "artifacts/ui/folio-translation-profiles.png" });
  await preferences.getByRole("switch", { name: "启用划词翻译", exact: true }).uncheck();
  await expect(preferences.getByRole("radiogroup")).toHaveCount(0);
  await preferences.getByRole("switch", { name: "启用划词翻译", exact: true }).check();
  await expect(preferences.getByRole("radio", { name: "使用 DeepSeek 配置 2", exact: true })).toBeChecked();
  await page.keyboard.press("Escape"); await openReader(page); await selectWord(page);
  await popup(page).getByRole("button", { name: "翻译", exact: true }).click();
  await expect(popup(page).getByRole("status")).toHaveText("书");
  expect((await calls(page))[0].profileId).toBe("profile-2");
});

test("model discovery invalidates old keys, handles errors and discards late models", async ({ page }) => {
  await setup(page, true); await page.getByRole("button", { name: "偏好设置", exact: true }).click();
  const add = page.getByRole("button", { name: "添加配置", exact: true }); await add.click();
  const editor = page.getByRole("dialog", { name: "添加翻译配置", exact: true });
  const key = editor.getByLabel("API Key", { exact: true });
  await key.fill("bad-key"); await key.blur();
  await expect(editor.getByRole("alert")).toContainText("认证失败");
  await expect(editor.getByRole("button", { name: "保存配置", exact: true })).toBeDisabled();
  await key.fill("slow-key"); await key.blur();
  await expect(editor.getByRole("status")).toHaveText("正在获取可用模型…");
  await key.fill("another-account"); await key.blur();
  await expect(editor.getByLabel("模型", { exact: true })).toBeEnabled();
  await editor.getByLabel("模型", { exact: true }).selectOption("account-only-model");
  await expect.poll(() => page.evaluate(() => (window as any).__translationCancels.length)).toBeGreaterThan(0);
  await editor.getByRole("button", { name: "取消", exact: true }).click();
  await expect(editor).toHaveCount(0); await expect(add).toBeFocused();
  await add.click(); await expect(key).toHaveValue("");
  await expect(editor.getByLabel("模型", { exact: true })).toBeDisabled();
  await page.keyboard.press("Escape"); await expect(editor).toHaveCount(0);
  await expect(page.getByRole("dialog", { name: "偏好设置", exact: true })).toBeVisible();
  expect(await page.evaluate(() => (window as any).__translationConfigCalls)).toEqual([]);
});

test("cross-sentence and oversized selections are not silently sent as whole paragraphs", async ({ page }) => {
  await setup(page, true); await openReader(page);
  await page.frameLocator(".reader-viewport iframe").locator(".chapter-lead").evaluate(el => { el.textContent = 'A book. Another book.'; });
  await selectWord(page, "book. Another");
  await expect(popup(page).getByRole("alert")).toContainText("跨句");
  expect(await calls(page)).toEqual([]);
});

test("API key link opens the provider page without submitting the form or sending the key", async ({ page }) => {
  await setup(page, true);
  await page.getByRole("button", { name: "偏好设置", exact: true }).click();
  await page.getByRole("button", { name: "添加配置", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "添加翻译配置", exact: true });
  const link = editor.getByRole("link", { name: "获取 API Key", exact: true });
  await expect(link).toHaveAttribute("href", "https://platform.deepseek.com/api_keys");
  await link.focus(); await page.keyboard.press("Enter");
  await expect.poll(() => page.evaluate(() => (window as any).__keyPageCalls.length)).toBe(1);
  expect(await page.evaluate(() => (window as any).__keyPageCalls[0])).toEqual({ provider: "deepseek" });
  expect(await page.evaluate(() => (window as any).__translationConfigCalls.length)).toBe(0);
  expect(await page.evaluate(() => (window as any).__modelCalls.length)).toBe(0);
  await expect(editor).toBeVisible();
  await editor.getByLabel("API Key", { exact: true }).fill("test-only-key");
  await expect(editor.getByLabel("模型", { exact: true })).toBeEnabled();
  await editor.getByLabel("模型", { exact: true }).selectOption("deepseek-flash");
  await page.evaluate(() => { (window as any).__failKeyPage = true; });
  await link.click();
  await expect(editor.getByRole("alert")).toContainText("无法打开浏览器");
  await expect(editor.getByLabel("API Key", { exact: true })).toHaveValue("test-only-key");
  await expect(editor.getByLabel("模型", { exact: true })).toHaveValue("deepseek-flash");
  await expect(editor.getByRole("button", { name: "保存配置", exact: true })).toBeEnabled();
  expect(await page.evaluate(() => (window as any).__translationConfigCalls.length)).toBe(0);
  await page.keyboard.press("Escape");
  await page.getByRole("dialog", { name: "偏好设置", exact: true }).getByRole("button", { name: "柔和深色", exact: true }).click();
  await page.getByRole("button", { name: "添加配置", exact: true }).click();
  await page.screenshot({ path: "artifacts/ui/folio-api-key-link.png" });
});
