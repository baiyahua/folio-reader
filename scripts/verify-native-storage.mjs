import { chromium, expect } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const browser = await chromium.connectOverCDP("http://127.0.0.1:9228");
const page = browser.contexts().flatMap(c => c.pages()).find(p => p.url().startsWith("http://127.0.0.1:1420"));
if (!page) throw new Error("Storage verification WebView not found");
const root = path.resolve("target/storage-verification/data");
const result = await page.evaluate(async () => {
  const invoke = window.__TAURI_INTERNALS__.invoke;
  const settings = await invoke("get_translation_settings");
  if (settings.profiles.length !== 1 || settings.profiles[0].id !== "storage-check") throw new Error("Portable configuration not loaded");
  if (JSON.stringify(settings).includes("api_key")) throw new Error("Secret exposed in IPC");
  await invoke("set_translation_enabled", { enabled: true });
  localStorage.setItem("folio.theme", "dark");
  localStorage.setItem("folio.reader.settings.v1", JSON.stringify({ fontSize: 24 }));
  // Synthetic empty library, only in the isolated verification profile.
  localStorage.setItem("folio.library.v1", "[]");
  const exported = await invoke("export_library", { data: JSON.stringify({ version: 1, books: [] }) });
  return { exported, secretsOmitted: true };
});
await page.reload();
await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
const persisted = await page.evaluate(() => ({ library: localStorage.getItem("folio.library.v1"), font: JSON.parse(localStorage.getItem("folio.reader.settings.v1")), theme: localStorage.getItem("folio.theme") }));
expect(persisted.library).toBe("[]"); expect(persisted.font.fontSize).toBe(24);
const config = JSON.parse(await readFile(path.join(root, "config/translation.json"), "utf8"));
expect(config.enabled).toBe(true);
expect(config.profiles[0].api_key).toBe("FOLIO_STORAGE_TEST_KEY");
expect(path.dirname(result.exported)).toBe(path.join(root, "exports"));
expect(JSON.parse(await readFile(result.exported, "utf8"))).toEqual({ version: 1, books: [] });
await writeFile("artifacts/native-storage-verification.json", JSON.stringify({ nativeHost: true, portableConfigReadWrite: true, localStoragePersistsAfterReload: true, exportInPortableDirectory: true, secretsOmitted: result.secretsOmitted, dataDirectory: root, paidRequests: false }, null, 2));
console.log("Native storage verification passed: portable JSON, localStorage persistence, exports; no provider requests.");
await browser.close();
