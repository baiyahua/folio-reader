<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from "vue";
import { invoke, isTauri } from "@tauri-apps/api/core";
import type { Book as EpubBook, Contents, Location, Rendition } from "epubjs";
import type Section from "epubjs/types/section";
import type { Book, ReadingCheckpoint } from "../types";
import { pagePosition, validPosition } from "../reader-progress";
import { readingStyles, sanitizeChapter } from "../reader-content";
import { measurePages, paginationOptions, settleContents } from "../reader-pagination";
import ReaderContents from "./ReaderContents.vue";
import { chapterElement, currentChapter, flattenChapters, loadChapters, type Chapter } from "../reader-toc";
import Icon from "./Icon.vue";
import TranslationPopover from "./TranslationPopover.vue";
import { sentenceForRange, translation, translationReady, type TranslationInput } from "../translation";

const props = defineProps<{ book: Book; theme: string }>();
const emit = defineEmits<{
  close: [];
  toggleTheme: [];
  opened: [];
  checkpoint: [checkpoint: ReadingCheckpoint];
  preferences: [];
}>();
const contentsOpen = ref(false);
const chapters = shallowRef<Chapter[]>([]);
const rows = computed(() => flattenChapters(chapters.value));
const current = shallowRef<Chapter>();
const tocPending = ref(false);
let preferred: Chapter | undefined;

function visibleContents(index: number) {
  const frames = rendition?.getContents() as unknown as Contents[] | undefined;
  return frames?.find(frame => frame.sectionIndex === index);
}

function chapterProblem(doc: Document): string {
  if (doc.querySelector("parsererror")) return "章节解析失败，请检查 EPUB 文件是否损坏。";
  if (!doc.body?.innerText.replace(/[\s\u200b\u00ad]/g, "") &&
      !doc.body?.querySelector("img[src], svg, math")) {
    return "章节没有可显示的正文，请检查 EPUB 文件或重新下载。";
  }
  return "";
}

function syncChapter() {
  const contents = visibleContents(location.value?.start.index ?? -1);
  if (contents && viewer.value) {
    current.value = currentChapter(rows.value, contents, viewer.value, preferred);
    if (current.value !== preferred) preferred = undefined;
  }
}
watch(contentsOpen, open => { if (open) syncChapter(); });
const settingsOpen = ref(false);
const settingsButton = ref<HTMLButtonElement>();
const fontSize = ref(loadFontSize());
const selectedTranslation = ref<{ id: number; input?: TranslationInput; problem?: string; left: number; top: number }>();
let selectionId = 0;
let selectionTimer: ReturnType<typeof setTimeout> | undefined;

function closeTranslation() { clearTimeout(selectionTimer); selectedTranslation.value = undefined; }
function readSelection(contents: Contents) {
  if (!translationReady() || disposed || loading.value || shell.value?.closest("[inert]")) return;
  const selection = contents.document.getSelection();
  if (!selection || selection.isCollapsed || !selection.rangeCount) { closeTranslation(); return; }
  const range = selection.getRangeAt(0);
  const frame = contents.document.defaultView?.frameElement as HTMLIFrameElement | null;
  const host = shell.value?.getBoundingClientRect();
  const viewport = viewer.value?.getBoundingClientRect();
  if (!frame || !host || !viewport) return;
  const frameBox = frame.getBoundingClientRect();
  const rect = [...range.getClientRects()].find(r => r.width > 0 && r.left + frameBox.left < viewport.right && r.right + frameBox.left > viewport.left && r.top + frameBox.top < viewport.bottom && r.bottom + frameBox.top > viewport.top);
  if (!rect) { closeTranslation(); return; }
  const left = Math.max(12, Math.min(rect.left + frameBox.left - host.left, host.width - Math.min(340, host.width - 24) - 12));
  const top = Math.max(12, Math.min(rect.bottom + frameBox.top - host.top + 8, host.height - 240));
  let input: TranslationInput | undefined; let problem: string | undefined;
  try { input = sentenceForRange(range); } catch (error) { problem = (error as Error).message; }
  if (selectedTranslation.value && JSON.stringify(input) === JSON.stringify(selectedTranslation.value.input) && problem === selectedTranslation.value.problem) return;
  selectedTranslation.value = { id: ++selectionId, input, problem, left, top };
}

function loadFontSize(): number {
  try {
    const saved = JSON.parse(localStorage.getItem("folio.reader.settings.v1") ?? "{}");
    if (Number.isInteger(saved?.fontSize) && saved.fontSize >= 16 && saved.fontSize <= 32) return saved.fontSize;
  } catch { /* Use the default when storage is unavailable or invalid. */ }
  return 20;
}
const viewer = ref<HTMLElement>();
const shell = ref<HTMLElement>();
const loading = ref(false);
const loadError = ref("");
const linkNotice = ref("");
const rendered = ref(false);
const selectedIndex = ref(
  props.book.reading_order.find((item) => item.linear)?.index ??
    props.book.reading_order[0]?.index ??
    null,
);
const immersive = ref(false);
const turning = ref(false);
const location = ref<Location>();
const pageCounts = ref(new Map<number, number>());
const counting = ref(false);
const pageLabel = computed(() => {
  if (counting.value || !pageCounts.value.size || !location.value) return "— / —";
  const position = pagePosition(location.value, pageCounts.value, props.book.reading_order);
  return position ? `${position.current} / ${position.total}` : "— / —";
});
let epub: EpubBook | null = null;
let rendition: Rendition | null = null;
let generation = 0;
let disposed = false;
let resizeObserver: ResizeObserver | undefined;
let resizeFrame = 0;
let noticeTimer: ReturnType<typeof setTimeout> | undefined;
let countTimer: ReturnType<typeof setTimeout> | undefined;
let countGeneration = 0;
let countQueue: Promise<void> = Promise.resolve();
let fullscreenBusy = false;
let restoreNativeFullscreen = false;
let restoreBrowserFullscreen = false;
let fontTimer: ReturnType<typeof setTimeout> | undefined;
let wheelSum = 0;
let lastWheelTime = 0;
let wheelLockedUntil = 0;

function onReaderWheel(event: WheelEvent) {
  if (event.ctrlKey) return;
  event.preventDefault();
  if (settingsOpen.value || loading.value || turning.value) return;
  const now = performance.now();
  const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? (viewer.value?.clientHeight ?? 600) : 1);
  if (!delta || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
  // A wheel notch or touchpad gesture turns one page; its momentum cannot run
  // through several pages. Reversing direction starts a new gesture.
  const reversed = wheelSum && Math.sign(delta) !== Math.sign(wheelSum);
  if (now - lastWheelTime > 180 || reversed) wheelSum = 0;
  lastWheelTime = now;
  if (now < wheelLockedUntil && !reversed) return;
  wheelSum += delta;
  if (Math.abs(wheelSum) >= 60) {
    wheelLockedUntil = now + 450;
    void turnPage(wheelSum > 0 ? 1 : -1);
  }
}

function closeSettings(restoreFocus = false) {
  settingsOpen.value = false;
  if (restoreFocus) settingsButton.value?.focus();
}

function onOutsidePointer(event: PointerEvent) {
  const target = event.target as Element | null;
  if (!target?.closest(".reader-settings, .reader-settings-button")) closeSettings();
  if (!target?.closest(".translation-popover")) closeTranslation();
}

async function applyTypography() {
  if (disposed || !rendition || !rendered.value) return;
  if (loading.value || turning.value) {
    fontTimer = setTimeout(() => void applyTypography(), 100);
    return;
  }
  const target = location.value?.start.cfi ?? selectedIndex.value ?? 0;
  closeTranslation();
  rendition.clear();
  await displayTarget(target);
  if (!disposed && rendition) scheduleCount();
}

function scheduleCount() {
  const token = ++countGeneration;
  clearTimeout(countTimer);
  pageCounts.value = new Map();
  counting.value = true;
  countTimer = setTimeout(() => {
    countQueue = countQueue.then(async () => {
      if (disposed || token !== countGeneration || !epub || !viewer.value) return;
      const host = document.createElement("div");
      host.className = "reader-measure";
      host.setAttribute("aria-hidden", "true");
      host.inert = true;
      host.style.width = `${viewer.value.clientWidth}px`;
      host.style.height = `${viewer.value.clientHeight}px`;
      shell.value?.append(host);
      try {
        const counts = await measurePages(epub, host,
          props.book.reading_order.map((item) => item.index), styleContents,
          () => disposed || token !== countGeneration);
        if (counts && !disposed && token === countGeneration) pageCounts.value = counts;
      } catch {
        // Keep an unknown total rather than inventing a page count.
      } finally {
        host.remove();
        if (!disposed && token === countGeneration) { counting.value = false; publishCheckpoint(); }
      }
    });
  }, 250);
}

async function turnPage(direction: number) {
  if (!rendition || loading.value || turning.value || !rendered.value) return;
  if (direction < 0 ? location.value?.atStart : location.value?.atEnd) return;
  closeTranslation();
  turning.value = true;
  try {
    await withTimeout(direction < 0 ? rendition.prev() : rendition.next(), "翻页超时，请重新加载。");
  } catch (error) {
    if (!disposed) loadError.value = String(error);
  } finally {
    turning.value = false;
  }
}

async function leaveImmersive() {
  immersive.value = false;
  if (restoreNativeFullscreen) {
    restoreNativeFullscreen = false;
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    await getCurrentWindow().setFullscreen(false);
  }
  if (restoreBrowserFullscreen) {
    restoreBrowserFullscreen = false;
    if (document.fullscreenElement) await document.exitFullscreen();
  }
}

async function toggleImmersive() {
  if (fullscreenBusy) return;
  fullscreenBusy = true;
  try {
    if (immersive.value) await leaveImmersive();
    else {
      if (isTauri()) {
        const { getCurrentWindow } = await import("@tauri-apps/api/window");
        const win = getCurrentWindow();
        if (!(await win.isFullscreen())) {
          await win.setFullscreen(true);
          restoreNativeFullscreen = true;
        }
      } else {
        await shell.value?.requestFullscreen();
        restoreBrowserFullscreen = true;
      }
      immersive.value = true;
      contentsOpen.value = false;
      closeSettings();
      shell.value?.focus();
    }
  } catch {
    linkNotice.value = "无法进入全屏，请重试。";
  } finally {
    fullscreenBusy = false;
  }
}

function fullscreenChanged() {
  if (!document.fullscreenElement && restoreBrowserFullscreen) {
    restoreBrowserFullscreen = false;
    immersive.value = false;
  }
}

function onReaderKey(event: KeyboardEvent) {
  if (shell.value?.closest("[inert]") || event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.key === "Escape" && selectedTranslation.value) {
    event.preventDefault(); event.stopImmediatePropagation(); closeTranslation(); return;
  }
  if (event.key === "Escape" && settingsOpen.value) {
    event.preventDefault();
    event.stopImmediatePropagation();
    closeSettings(true);
    return;
  }
  const target = event.target as HTMLElement | null;
  if (target?.closest(".reader-settings, .translation-popover")) return;
  if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
  if (event.key === "Escape" && immersive.value) {
    event.preventDefault();
    event.stopImmediatePropagation();
    void leaveImmersive().catch(() => { linkNotice.value = "无法退出全屏，请按 F11 重试。"; });
  } else if (event.key === "F11") {
    event.preventDefault();
    event.stopImmediatePropagation();
    void toggleImmersive();
  } else if (["ArrowLeft", "ArrowRight", "PageUp", "PageDown"].includes(event.key)) {
    event.preventDefault();
    event.stopImmediatePropagation();
    void turnPage(event.key === "ArrowLeft" || event.key === "PageUp" ? -1 : 1);
  }
}

async function withTimeout<T>(
  promise: Promise<T>,
  message: string,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), 20000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function disposeBook() {
  countGeneration++;
  clearTimeout(countTimer);
  chapters.value = [];
  current.value = preferred = undefined;
  tocPending.value = false;
  const previousBook = epub;
  // A cancelled measurement may still be decoding an archive image. Release
  // shared resources only after that renderer has finished and detached.
  void countQueue.finally(() => {
    try { previousBook?.destroy(); } catch { /* Also clean up failed opens. */ }
  });
  epub = null;
  rendition = null;
  viewer.value?.replaceChildren();
}

function styleContents(contents: Contents) {
  let style = contents.document.getElementById(
    "folio-reader-style",
  ) as HTMLStyleElement | null;
  if (!style) {
    style = contents.document.createElement("style");
    style.id = "folio-reader-style";
    contents.document.head.append(style);
  }
  style.textContent = readingStyles(props.theme, fontSize.value);
}

function showLinkNotice() {
  clearTimeout(noticeTimer);
  linkNotice.value = "外部链接暂不打开，阅读内容仍保留在本机。";
  noticeTimer = setTimeout(() => {
    linkNotice.value = "";
  }, 5000);
}

async function displayTarget(target: number | string, chapter?: Chapter) {
  if (!rendition || loading.value) return;
  closeTranslation();
  const run = generation;
  loading.value = true;
  loadError.value = "";
  try {
    const view = rendition;
    const display = (value: number | string) => withTimeout(
      typeof value === "number" ? view.display(value) : view.display(value),
      "正文加载超时，请重试或选择其他章节。");
    if (!chapter || chapter.index !== location.value?.start.index ||
        (!chapter.fragment && chapter.heading === undefined)) await display(target);
    if (run !== generation || disposed) return;
    if (chapter && chapter.index !== undefined && (chapter.fragment || chapter.heading !== undefined)) {
      // Wait for the new iframe and CSS columns before resolving the target.
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      if (run !== generation || disposed) return;
      const frame = visibleContents(chapter.index);
      const element = frame && chapterElement(frame.document, chapter);
      if (frame && element) {
        await display(frame.cfiFromNode(element));
      } else {
        clearTimeout(noticeTimer);
        linkNotice.value = "未找到章节标记，已打开本节开头。";
        noticeTimer = setTimeout(() => { linkNotice.value = ""; }, 4000);
        await display(chapter.index);
      }
    }
    if (run === generation && !disposed) {
      rendered.value = true;
      preferred = chapter;
      syncChapter();
    }
  } catch (error) {
    if (run === generation && !disposed)
      loadError.value = `无法显示正文：${String(error)}`;
  } finally {
    if (run === generation && !disposed) loading.value = false;
  }
}

function attachContents(contents: Contents) {
  styleContents(contents);
  let selecting = false;
  const scheduleSelection = () => {
    clearTimeout(selectionTimer);
    selectionTimer = setTimeout(() => readSelection(contents), 70);
  };
  contents.document.addEventListener("pointerdown", () => { selecting = true; closeTranslation(); });
  contents.document.addEventListener("pointerup", () => { selecting = false; scheduleSelection(); });
  contents.document.addEventListener("selectionchange", () => { if (!selecting) scheduleSelection(); });
  contents.document.addEventListener("wheel", onReaderWheel, { passive: false });
  contents.document.addEventListener("pointerdown", () => closeSettings());
  contents.document.addEventListener("keydown", onReaderKey, true);
  contents.document.addEventListener(
    "click",
    (event) => {
      const element = event.target as Element | null;
      const anchor = element?.closest?.("a[href]");
      if (!anchor) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const href = anchor.getAttribute("href") ?? "";
      if (/^[a-z][a-z\d+.-]*:|^\/\//i.test(href)) {
        showLinkNotice();
        return;
      }
      const section = epub?.spine.get(contents.sectionIndex);
      if (!section) return;
      try {
        const target = new URL(
          href,
          `https://folio-book.invalid/${section.href}`,
        );
        void displayTarget(decodeURI(target.pathname.slice(1)) + target.hash);
      } catch {
        showLinkNotice();
      }
    },
    true,
  );
  // Keyboard events inside an iframe do not bubble to the app document.
  contents.document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !event.defaultPrevented) {
      event.preventDefault();
      emit("close");
    }
    if (event.key === "Tab") {
      const links = [
        ...contents.document.querySelectorAll<HTMLElement>(
          'a[href], [tabindex="0"]',
        ),
      ];
      const atBoundary =
        links.length === 0 ||
        (event.shiftKey
          ? contents.document.activeElement === links[0] ||
            contents.document.activeElement === contents.document.body
          : contents.document.activeElement === links.at(-1));
      if (atBoundary) {
        event.preventDefault();
        const buttons = [
          ...(shell.value?.querySelectorAll<HTMLButtonElement>(
            "button:not(:disabled)",
          ) ?? []),
        ];
        (event.shiftKey ? buttons.at(-1) : buttons[0])?.focus();
      }
    }
  });
  return settleContents(contents);
}

async function loadBook() {
  if (props.book.demo || !viewer.value) return;
  const run = ++generation;
  disposeBook();
  loading.value = true;
  loadError.value = "";
  rendered.value = false;
  try {
    if (!props.book.sourcePath)
      throw new Error("找不到电子书路径，请重新导入。");
    const raw = await invoke<ArrayBuffer | number[]>("read_epub_file", {
      path: props.book.sourcePath,
    });
    if (disposed || run !== generation) return;
    const data = raw instanceof ArrayBuffer ? raw : new Uint8Array(raw).buffer;
    const { default: ePub } = await import("epubjs");
    if (disposed || run !== generation) return;
    const instance = ePub({
      replacements: "blobUrl",
      requestMethod: async () => {
        throw new Error("不加载书外网络资源");
      },
    });
    epub = instance;
    await withTimeout(
      instance.open(data, "binary"),
      "解析电子书超时，请检查文件。",
    );
    await withTimeout(instance.opened, "准备电子书资源超时，请检查文件。");
    if (disposed || run !== generation) return;
    tocPending.value = true;
    const cancelled = () => disposed || run !== generation || epub !== instance;
    void loadChapters(instance, cancelled).then(items => {
      if (cancelled()) return;
      chapters.value = items;
      syncChapter();
    }).catch(() => {
      if (!cancelled()) chapters.value = [];
    }).finally(() => {
      if (!cancelled()) tocPending.value = false;
    });
    instance.spine.hooks.serialize.register(
      (_output: string, section: Section) => {
        // Previous serialize hooks have already replaced archive resources.
        section.output = sanitizeChapter(section.output);
      },
    );
    const view = instance.renderTo(viewer.value, {
      ...paginationOptions,
      width: "100%",
      height: "100%",
    });
    rendition = view;
    view.hooks.content.register(attachContents);
    view.on("rendered", (section: Section) => {
      if (disposed || run !== generation || !rendered.value) return;
      const frame = visibleContents(section.index);
      if (frame) loadError.value = chapterProblem(frame.document);
    });
    view.on("relocated", (location: Location) => {
      if (!disposed && run === generation) {
        selectedIndex.value = location.start.index;
        // Use the engine's displayed column numbers, not an EPUB print-page list.
        updateLocation(location);
      }
    });
    const saved = validPosition(props.book.readingPosition, props.book.reading_order)
      ? { ...props.book.readingPosition } : undefined;
    const first = saved?.index ?? selectedIndex.value ?? 0;
    // First render the section and let its styles/images establish the layout.
    // Applying a CFI on the initial display can be reset by the iframe's first
    // resize after our typography hook runs.
    await withTimeout(view.display(first), "正文加载超时，请重试。");
    try {
      if (saved) {
        await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
        await withTimeout(view.display(saved.cfi), "正文加载超时，请重试。");
      }
    } catch (error) {
      if (!saved || disposed || run !== generation) throw error;
      await withTimeout(view.display(first), "正文加载超时，请重试。");
      linkNotice.value = "上次阅读位置已失效，已打开对应章节的开头。";
    }
    if (!disposed && run === generation) {
      const frame = visibleContents(first);
      if (!frame) throw new Error("未能加载正文，请检查 EPUB 文件。");
      const problem = chapterProblem(frame.document);
      if (problem) throw new Error(problem);
      rendered.value = true;
      emit("opened");
      publishCheckpoint();
      scheduleCount();
    }
  } catch (error) {
    if (!disposed && run === generation) {
      loadError.value = `无法打开电子书：${String(error)}`;
      disposeBook();
    }
  } finally {
    if (!disposed && run === generation) loading.value = false;
  }
}

function selectChapter(item: Chapter) {
  if (loading.value || turning.value || item.index === undefined) return;
  if (window.innerWidth <= 760) contentsOpen.value = false;
  void displayTarget(item.index, item);
}

function updateLocation(value: Location) {
  location.value = value;
  if (contentsOpen.value) syncChapter();
  publishCheckpoint();
}

function publishCheckpoint() {
  if (disposed || !rendered.value || loadError.value || !location.value) return;
  const { start } = location.value;
  const saved = { cfi: start.cfi, index: start.index };
  if (!validPosition(saved, props.book.reading_order)) return;
  const pages = counting.value ? undefined : pagePosition(location.value, pageCounts.value, props.book.reading_order);
  emit("checkpoint", { ...saved, progress: pages?.progress });
}

function retry() {
  if (rendition) void displayTarget(selectedIndex.value ?? 0);
  else void loadBook();
}

watch(
  fontSize,
  () => {
    try { localStorage.setItem("folio.reader.settings.v1", JSON.stringify({ fontSize: fontSize.value })); }
    catch { linkNotice.value = "字号已调整，但未能保存设置。"; }
    clearTimeout(fontTimer);
    countGeneration++;
    clearTimeout(countTimer);
    pageCounts.value = new Map();
    counting.value = true;
    fontTimer = setTimeout(() => void applyTypography(), 180);
  },
);

watch(() => [translation.enabled, translation.activeId], closeTranslation);

watch(
  () => props.theme,
  () => {
    const contents = rendition?.getContents() as unknown as
      Contents[] | undefined;
    contents?.forEach(styleContents);
  },
);

onMounted(async () => {
  document.addEventListener("keydown", onReaderKey, true);
  document.addEventListener("fullscreenchange", fullscreenChanged);
  document.addEventListener("pointerdown", onOutsidePointer, true);
  await nextTick();
  resizeObserver = new ResizeObserver(() => {
    cancelAnimationFrame(resizeFrame);
    resizeFrame = requestAnimationFrame(() => {
      if (rendered.value && rendition && viewer.value && !disposed) {
        closeTranslation();
        rendition.resize(viewer.value.clientWidth, viewer.value.clientHeight);
        scheduleCount();
      }
    });
  });
  if (viewer.value) resizeObserver.observe(viewer.value);
  void loadBook();
});

onUnmounted(() => {
  disposed = true;
  generation++;
  resizeObserver?.disconnect();
  cancelAnimationFrame(resizeFrame);
  clearTimeout(noticeTimer);
  clearTimeout(fontTimer);
  closeTranslation();
  document.removeEventListener("keydown", onReaderKey, true);
  document.removeEventListener("fullscreenchange", fullscreenChanged);
  document.removeEventListener("pointerdown", onOutsidePointer, true);
  void leaveImmersive().catch(() => {});
  disposeBook();
});
</script>

<template>
  <section ref="shell" class="reader-shell" :class="{ 'is-immersive': immersive }" aria-label="阅读空间" tabindex="-1">
    <header v-if="!immersive" class="reader-toolbar">
      <button class="reader-back" @click="$emit('close')">
        <Icon name="chevron" :size="17" class="back-chevron" />返回书库
      </button>
      <div class="reader-actions">
        <button
          class="icon-button"
          :aria-label="theme === 'light' ? '切换深色主题' : '切换浅色主题'"
          @click="$emit('toggleTheme')"
        >
          <Icon :name="theme === 'light' ? 'sun' : 'moon'" :size="18" />
        </button>
        <button
          class="icon-button"
          aria-label="沉浸阅读"
          title="沉浸阅读 · F11 进入，Esc 退出"
          @click="toggleImmersive"
        >
          <Icon name="fullscreen" :size="18" />
        </button>
        <button
          class="icon-button"
          aria-label="目录"
          title="目录"
          :aria-expanded="contentsOpen"
          :class="{ 'reader-control-active': contentsOpen }"
          @click="contentsOpen = !contentsOpen"
        >
          <Icon name="list" :size="19" />
        </button>
        <button ref="settingsButton" class="icon-button reader-settings-button"
          aria-label="阅读设置" title="阅读设置" aria-controls="reader-settings"
          :aria-expanded="settingsOpen" :class="{ 'reader-control-active': settingsOpen }"
          @click="settingsOpen = !settingsOpen">
          <Icon name="settings" :size="18" />
        </button>
      </div>
    </header>

    <section v-if="settingsOpen && !immersive" id="reader-settings" class="reader-settings" aria-label="阅读设置面板">
      <div class="reader-settings-heading"><h2>阅读设置</h2>
        <button class="icon-button" aria-label="关闭阅读设置" @click="closeSettings(true)"><Icon name="close" :size="16" /></button>
      </div>
      <div class="reader-setting-label"><label for="reader-font-size">字体大小</label><output for="reader-font-size">{{ fontSize }} px</output></div>
      <div class="reader-font-controls">
        <button aria-label="减小字号" :disabled="fontSize <= 16" @click="fontSize--">A−</button>
        <input id="reader-font-size" v-model.number="fontSize" type="range" min="16" max="32" step="1" aria-label="字体大小" />
        <button aria-label="增大字号" :disabled="fontSize >= 32" @click="fontSize++">A+</button>
      </div>
      <div class="reader-settings-footer"><span>应用于所有书籍</span><button @click="fontSize = 20">恢复默认</button></div>
    </section>

    <div class="reader-body">
      <ReaderContents v-if="contentsOpen && !immersive" :rows="rows" :current="current"
        :pending="tocPending || (loading && !rendered)" :busy="loading || turning"
        @select="selectChapter" />

      <main
        class="reader-canvas"
        :class="{ 'has-content': !book.demo }"
        aria-label="正文区域"
        :aria-busy="loading"
        @wheel="onReaderWheel"
      >
        <div
          v-if="!book.demo"
          ref="viewer"
          class="reader-viewport"
          aria-label="EPUB 正文"
        ></div>
        <template v-if="rendered && !loadError && !loading">
          <button class="reader-page-edge previous" aria-label="上一页"
            :disabled="turning || location?.atStart" @click="turnPage(-1)"
            @contextmenu.prevent="turnPage(-1)"></button>
          <button class="reader-page-edge next" aria-label="下一页"
            :disabled="turning || location?.atEnd" @click="turnPage(1)"
            @contextmenu.prevent="turnPage(1)"></button>
        </template>
        <div v-if="loading" class="reader-state" role="status">
          <span class="reader-spinner"></span>
          <p>正在排版，请稍候…</p>
        </div>
        <div
          v-else-if="loadError"
          class="reader-state reader-error"
          role="alert"
        >
          <Icon name="info" :size="28" />
          <h2>这本书暂时无法打开</h2>
          <p>{{ loadError }}</p>
          <button class="button button-secondary" @click="retry">
            重新加载
          </button>
        </div>
        <div v-else-if="book.demo" class="reader-placeholder">
          <div class="reader-placeholder-icon">
            <Icon name="book" :size="35" />
          </div>
          <span class="reader-eyebrow">A QUIET SPACE TO READ</span>
          <h1>下一本好书，等你打开。</h1>
          <p>示例书籍没有正文文件，请返回书库导入自己的 EPUB。</p>
        </div>
        <div v-if="linkNotice" class="reader-link-notice" role="status">
          {{ linkNotice }}
        </div>
      </main>
    </div>

    <TranslationPopover v-if="selectedTranslation" :key="selectedTranslation.id" :input="selectedTranslation.input" :problem="selectedTranslation.problem" :left="selectedTranslation.left" :top="selectedTranslation.top" @close="closeTranslation" />
    <div v-if="!immersive && rendered && !loadError" class="reader-page-indicator"
      aria-label="阅读页码" :aria-busy="counting" :title="counting ? '正在计算全书页数' : '页数随窗口尺寸重新排版'">{{ pageLabel }}</div>
  </section>
</template>
