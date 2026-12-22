import { test, expect, type Page } from "@playwright/test";

async function open(page: Page, mode = "normal") {
  await page.addInitScript(mode => {
    const w = window as any;
    w.installs = 0;
    let attempt = 0;
    let cancel: (() => void) | undefined;
    localStorage.setItem("folio.theme", "dark");
    w.isTauri = true;
    w.__TAURI_INTERNALS__ = {
      transformCallback: () => 1,
      invoke: async (cmd: string, args: any) => {
        switch (cmd) {
          case "startup": return null;
          case "get_translation_settings": return { enabled: false, profiles: [] };
          case "check_update":
            if (mode === "offline") throw "offline";
            return { version: "0.2.1", notes: "优化翻页体验，修复阅读位置偏移。", size: 6400000 };
          case "download_update":
            attempt++;
            args.progress.onmessage(42);
            if (mode === "error" && attempt === 1) throw "更新包校验失败，已停止安装。请重新下载。";
            await new Promise<void>(resolve => { cancel = resolve; w.finish = resolve; });
            return;
          case "cancel_update": cancel?.(); return;
          case "install_update": w.installs++; return;
        }
      },
    };
  }, mode);
  await page.goto("/");
}

test("download in background, restart only on confirmation", async ({page}) => {
  await open(page);
  await page.getByRole("button",{name:/升级.*0.2.1/}).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("保留书库");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await page.locator(".upgrade").click();
  await page.getByText("下载更新").click();
  await expect(dialog).toContainText("42%");
  await page.getByText("后台下载").click();
  await expect(page.locator(".upgrade")).toContainText("42%");
  await page.evaluate(() => (window as any).finish());
  await expect(page.locator(".upgrade")).toContainText("重启升级");
  await page.locator(".upgrade").click();
  expect(await page.evaluate(() => (window as any).installs)).toBe(0);
  await page.getByText("重启并升级").click();
  await expect.poll(() => page.evaluate(() => (window as any).installs)).toBe(1);
});

test("signature failure, retry and cancellation leave the library usable", async ({page}) => {
  await open(page,"error");
  await page.locator(".upgrade").click();
  await page.getByText("下载更新").click();
  await expect(page.getByRole("alert")).toContainText("校验失败");
  await page.getByRole("button", {name:"重新下载"}).click();
  await page.getByText("取消下载").click();
  await expect(page.locator(".upgrade")).toHaveText(/升级.*0.2.1/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).installs)).toBe(0);
});

test("offline check stays silent", async ({page}) => {
  await open(page,"offline");
  await expect(page.getByText("偏好设置")).toBeVisible();
  await expect(page.locator(".upgrade")).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
});
