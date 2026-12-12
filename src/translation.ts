import { reactive } from "vue";
import { invoke, isTauri } from "@tauri-apps/api/core";

export interface TranslationProfile { id: string; number: number; provider: string; model: string }
export interface TranslationSettings { enabled: boolean; active_id: string | null; profiles: TranslationProfile[]; notice: string }
export interface TranslationModel { id: string; name: string }
export interface ModelDiscovery { models: TranslationModel[]; discovery_id: string }
export interface TranslationInput { text: string; sentence: string; selection_start: number }
export interface TranslationResult { text: string; elapsed_ms: number; cached: boolean }
export const translation = reactive({
  enabled: false, activeId: null as string | null, profiles: [] as TranslationProfile[],
  loaded: false, error: "", notice: "",
});
let loading: Promise<void> | undefined;
export function acceptSettings(settings: TranslationSettings) {
  if (!Array.isArray(settings.profiles) || typeof settings.enabled !== "boolean") throw new Error("请重启桌面应用以更新翻译接口。");
  translation.enabled = settings.enabled;
  translation.activeId = settings.active_id;
  translation.profiles = settings.profiles;
  translation.notice = settings.notice;
  translation.loaded = true;
  translation.error = "";
}
export async function loadTranslationSettings(force = false) {
  if (!isTauri()) { translation.loaded = true; return; }
  if (loading) return loading;
  if (translation.loaded && !force) return;
  loading = (async () => {
    try { acceptSettings(await invoke<TranslationSettings>("get_translation_settings")); }
    catch { translation.error = "无法读取翻译设置，请重启桌面应用后重试。"; }
  })();
  try { await loading; } finally { loading = undefined; }
}
export async function setTranslationEnabled(enabled: boolean) {
  if (!isTauri()) throw new Error("请在桌面应用中配置划词翻译。");
  acceptSettings(await invoke<TranslationSettings>("set_translation_enabled", { enabled }));
}
export function translationReady() { return translation.enabled && translation.profiles.some(p => p.id === translation.activeId); }

// Build a text block across inline nodes. Page/line breaks are not sentence
// boundaries. The offset is UTF-16, as used by browser Range and Intl.Segmenter.
export function sentenceForRange(range: Range): TranslationInput {
  const ancestor = range.commonAncestorContainer;
  const element = ancestor.nodeType === Node.ELEMENT_NODE ? ancestor as Element : ancestor.parentElement;
  const block = element?.closest("p, li, h1, h2, h3, h4, blockquote, td, th, figcaption, dd, dt") ?? element?.closest("section, article, div, body");
  if (!block || !block.contains(range.startContainer) || !block.contains(range.endContainer)) throw new Error("请选择同一句中的单词或短语。");
  const raw = block.textContent ?? "";
  if (raw.length > 100000) throw new Error("无法确定所在句子，请选择正文中的单词。");
  const prefix = range.cloneRange();
  prefix.selectNodeContents(block);
  prefix.setEnd(range.startContainer, range.startOffset);
  let start = prefix.toString().length;
  let end = start + range.toString().length;
  while (start < end && /\s/.test(raw[start]!)) start++;
  while (end > start && /\s/.test(raw[end - 1]!)) end--;
  if (end <= start || end - start > 80) throw new Error("请选择不超过 80 字符的单词或短语。");
  // DOM contains entities as decoded text. Never infer context from only the
  // selected inline node, nor silently send the entire paragraph on failure.
  const Segmenter = (Intl as unknown as { Segmenter?: new (locale: string, options: { granularity: string }) => { segment(text: string): Iterable<{ segment: string; index: number }> } }).Segmenter;
  if (!Segmenter) throw new Error("当前阅读环境不支持分句，请更新 WebView2。");
  for (const part of new Segmenter("en", { granularity: "sentence" }).segment(raw)) {
    if (start < part.index || start >= part.index + part.segment.length) continue;
    if (end > part.index + part.segment.length) throw new Error("请勿跨句选择，翻译仅发送所在句子。");
    const normalize = (text: string) => text.replace(/\s+/g, " ");
    const before = normalize(raw.slice(part.index, start)).trimStart();
    const text = normalize(raw.slice(start, end));
    const sentence = normalize(part.segment).trim();
    if (sentence.length > 2000) throw new Error("所在句子过长，暂不发送，请换一个单词。");
    const offset = before.length;
    if (sentence.slice(offset, offset + text.length) !== text) throw new Error("无法确定选词位置，请重新选择。");
    return { text, sentence, selection_start: offset };
  }
  throw new Error("无法确定所在句子，请重新选择。");
}
