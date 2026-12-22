<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from "vue";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { confirm as confirmDialog, open } from "@tauri-apps/plugin-dialog";
import Icon from "./components/Icon.vue";
import BookCover from "./components/BookCover.vue";
import ReaderShell from "./components/ReaderShell.vue";
import TranslationSettings from "./components/TranslationSettings.vue";
import UpdateControl from "./components/UpdateControl.vue";
import { version } from "../package.json";
import { loadTranslationSettings } from "./translation";
import { LIBRARY_KEY, loadLibrary, mainTitle } from "./library";
import type { Book, BookMetadata, ReadingOrderItem, ReadingCheckpoint } from "./types";

const initial = loadLibrary();
const books = ref<Book[]>(initial.books);
const storageBlocked = ref(Boolean(initial.warning));
const notice = ref(initial.warning);
const noticeError = ref(Boolean(initial.warning));
let noticeTimer: ReturnType<typeof setTimeout> | undefined;
const nav = ref("all");
const query = ref("");
const statusFilter = ref("all");
const theme = ref(
  localStorage.getItem("folio.theme") === "dark" ? "dark" : "light",
);
const searchInput = ref<HTMLInputElement>();
const importInput = ref<HTMLInputElement>();
const importing = ref(false);
const dragOver = ref(false);
const settingsOpen = ref(false);
const translationEditorOpen = ref(false);
const sidebarOpen = ref(false);
const activeBookId = ref<string | null>(null);
const readingBookId = ref<string | null>(null);
const selectedItem = ref<ReadingOrderItem | null>(null);
const modalRoot = ref<HTMLElement>();
const drawerRoot = ref<HTMLElement>();
const readerRoot = ref<HTMLElement>();
let focusBeforeOverlay: HTMLElement | null = null;

const activeBook = computed(
  () => books.value.find((b) => b.id === activeBookId.value) ?? null,
);
const readingBook = computed(
  () => books.value.find((book) => book.id === readingBookId.value) ?? null,
);
const alive = computed(() => books.value);
const shelves = computed(() =>
  [...new Set(alive.value.map((b) => b.category))].map((name) => ({
    name,
    count: alive.value.filter((b) => b.category === name).length,
  })),
);
const pageTitle = computed(() =>
  nav.value === "recent" ? "最近阅读" : "全部书籍",
);
const scopedBooks = computed(() => {
  let result = books.value;
  if (nav.value === "recent") result = result.filter((b) => b.lastOpened > 0);
  const needle = query.value.trim().toLocaleLowerCase();
  if (needle)
    result = result.filter((b) =>
      `${b.title} ${b.authors.join(" ")}`.toLocaleLowerCase().includes(needle),
    );
  return result;
});
const filteredBooks = computed(() => {
  let result = scopedBooks.value;
  if (statusFilter.value !== "all")
    result = result.filter((b) => b.status === statusFilter.value);
  return [...result].sort((a, b) =>
    nav.value === "recent"
      ? b.lastOpened - a.lastOpened
      : b.importedAt - a.importedAt,
  );
});
const navItems = [
  { id: "all", label: "全部书籍", icon: "library" },
  { id: "recent", label: "最近阅读", icon: "clock" },
];

function notify(message: string, error = false) {
  clearTimeout(noticeTimer);
  notice.value = message;
  noticeError.value = error;
  noticeTimer = setTimeout(
    () => {
      notice.value = "";
    },
    error ? 10000 : 4500,
  );
}

watch(
  books,
  (value) => {
    if (storageBlocked.value) return;
    try {
      localStorage.setItem(LIBRARY_KEY, JSON.stringify(value));
    } catch {
      notify("本地存储空间不足，本次修改尚未保存。请导出书单备份。", true);
    }
  },
  { deep: true },
);
watch(
  theme,
  (value) => {
    document.documentElement.dataset.theme = value;
    localStorage.setItem("folio.theme", value);
  },
  { immediate: true },
);
watch([activeBookId, settingsOpen, readingBookId], async () => {
  const opened = Boolean(
    activeBookId.value || settingsOpen.value || readingBookId.value,
  );
  document.body.style.overflow = opened ? "hidden" : "";
  if (opened) {
    focusBeforeOverlay ??= document.activeElement as HTMLElement;
    await nextTick();
    (modalRoot.value ?? drawerRoot.value ?? readerRoot.value)?.focus();
  } else {
    if (focusBeforeOverlay?.isConnected) focusBeforeOverlay.focus();
    else searchInput.value?.focus();
    focusBeforeOverlay = null;
  }
});

function navigate(id: string) {
  nav.value = id;
  statusFilter.value = "all";
  query.value = "";
  sidebarOpen.value = false;
}

function showBook(book: Book) {
  activeBookId.value = book.id;
  selectedItem.value =
    book.reading_order.find((item) => item.linear) ??
    book.reading_order[0] ??
    null;
}

function openReader(book: Book) {
  readingBookId.value = book.id;
  sidebarOpen.value = false;
}

function markOpened(book: Book) {
  book.lastOpened = Date.now();
  if (book.status === "unread") setStatus(book, "reading");
}

function setStatus(book: Book, status: Book["status"]) {
  book.status = status;
  if (status === "unread") delete book.readingPosition;
  book.progress =
    status === "finished"
      ? 100
      : status === "unread"
        ? 0
        : book.progress === 100
          ? 0
          : book.progress;
}

function saveCheckpoint(book: Book, checkpoint: ReadingCheckpoint) {
  book.readingPosition = { cfi: checkpoint.cfi, index: checkpoint.index };
  if (checkpoint.progress !== undefined) {
    book.progress = checkpoint.progress;
    book.status = checkpoint.progress === 100 ? "finished" : "reading";
  }
  // Write immediately: a window close must not wait for Vue's batched watcher.
  if (!storageBlocked.value) {
    try { localStorage.setItem(LIBRARY_KEY, JSON.stringify(books.value)); }
    catch { notify("阅读位置未能保存，请检查本地存储空间。", true); }
  }
}

let confirmingDelete = false;

async function deleteBook(book: Book) {
  if (confirmingDelete) return;
  confirmingDelete = true;
  const message = `确定从书库删除《${book.title}》吗？\n\n阅读记录将一并删除，EPUB 原文件会保留。`;
  try {
    const confirmed = isTauri()
      ? await confirmDialog(message, {
          title: "删除书籍",
          kind: "warning",
          okLabel: "确认删除",
          cancelLabel: "取消",
        })
      : await window.confirm(message);
    if (!confirmed) return;
  } catch {
    notify("无法打开确认窗口，书籍未删除。", true);
    return;
  } finally {
    confirmingDelete = false;
  }
  books.value = books.value.filter((item) => item.id !== book.id);
  activeBookId.value = null;
  if (readingBookId.value === book.id) readingBookId.value = null;
  notify(`《${book.title}》已从书库删除`);
}

async function exportLibrary() {
  const data = storageBlocked.value
    ? (localStorage.getItem(LIBRARY_KEY) ?? "[]")
    : JSON.stringify(
        {
          version: 1,
          exportedAt: new Date().toISOString(),
          books: books.value,
        },
        null,
        2,
      );
  if (isTauri()) {
    try {
      const path = await invoke<string>("export_library", { data });
      notify(`书单已保存：${path}`);
    } catch (error) { notify(`导出失败：${String(error)}`, true); }
    return;
  }
  const file = new Blob([data], { type: "application/json" });
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = `folio-library-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  notify("书单已导出，包含书籍信息与本地路径，不包含 EPUB 原文件");
}

function makeBook(metadata: BookMetadata, sourcePath: string): Book {
  const { cover, ...details } = metadata;
  let coverUrl: string | undefined;
  if (cover) {
    let binary = "";
    for (let i = 0; i < cover.bytes.length; i += 8192)
      binary += String.fromCharCode(...cover.bytes.slice(i, i + 8192));
    coverUrl = `data:${cover.mime};base64,${btoa(binary)}`;
  }
  return {
    ...details,
    id: crypto.randomUUID(),
    sourcePath,
    coverUrl,
    design: ["creative", "walden", "room", "gatsby"][books.value.length % 4]!,
    subtitle: "",
    category: "未分类",
    status: "unread",
    progress: 0,
    demo: false,
    importedAt: Date.now(),
    lastOpened: 0,
  };
}

async function importPaths(paths: string[]) {
  let count = 0;
  const failures: string[] = [];
  let duplicate = "";
  for (const path of paths) {
    const name = path.split(/[\\/]/).pop() || "EPUB";
    if (!/\.epub$/i.test(path)) {
      failures.push(`${name}：目前仅支持 EPUB。`);
      continue;
    }
    const existing = books.value.find(
      (b) => b.sourcePath?.toLocaleLowerCase() === path.toLocaleLowerCase(),
    );
    if (existing) {
      duplicate = `《${existing.title}》已在书库中`;
      continue;
    }
    try {
      const metadata = await invoke<BookMetadata>("read_book_metadata", {
        path,
      });
      if (!metadata.reading_order?.length) throw new Error("没有可打开的正文。");
      const book = makeBook(metadata, path);
      if (books.value.some((b) => b.demo))
        books.value = books.value.filter((b) => !b.demo);
      books.value.unshift(book);
      count++;
    } catch (error) {
      failures.push(`${name}：${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (count) navigate("all");
  if (failures.length) {
    const summary = paths.length === 1 ? "导入失败" : `已导入 ${count} 本，${failures.length} 本导入失败`;
    notify([summary, ...failures].join("\n"), true);
  } else if (count) notify(`已导入 ${count} 本书，欢迎回到阅读。`);
  else if (duplicate) notify(duplicate);
}

async function importBooks() {
  if (importing.value) return;
  if (storageBlocked.value) {
    notify("书库记录异常，请先导出原始记录，避免覆盖。", true);
    return;
  }
  if (!isTauri()) {
    importInput.value?.click();
    return;
  }
  importing.value = true;
  try {
    const paths = await open({
      title: "导入 EPUB 电子书",
      multiple: true,
      directory: false,
      filters: [{ name: "EPUB 电子书", extensions: ["epub"] }],
    });
    if (paths) await importPaths(paths);
  } catch (error) {
    notify(String(error), true);
  } finally {
    importing.value = false;
  }
}

function browserImport(event: Event) {
  const input = event.target as HTMLInputElement;
  if (input.files?.length)
    notify(
      "浏览器中可预览书库。解析本地 EPUB 请使用 Folio 桌面应用（.\\folio.cmd）。",
      true,
    );
  input.value = "";
}

function dropFiles(event: DragEvent) {
  dragOver.value = false;
  if (!event.dataTransfer?.files.length) return;
  notify(
    isTauri()
      ? "请点击“导入书籍”选择 EPUB 文件。"
      : "浏览器中可预览书库；导入 EPUB 请使用 Folio 桌面应用。",
    true,
  );
}

function onKeydown(event: KeyboardEvent) {
  if (translationEditorOpen.value) return;
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    if (!activeBookId.value && !readingBookId.value && !settingsOpen.value)
      searchInput.value?.focus();
  }
  if ((event.ctrlKey || event.metaKey) && event.key === ",") {
    event.preventDefault();
    if (!activeBookId.value) settingsOpen.value = true;
  }
  if (event.key === "Escape") {
    if (settingsOpen.value) settingsOpen.value = false;
    else if (activeBookId.value) activeBookId.value = null;
    else if (readingBookId.value) readingBookId.value = null;
    else sidebarOpen.value = false;
  }
  if (event.key === "Tab") {
    const root = modalRoot.value ?? drawerRoot.value ?? readerRoot.value;
    if (!root) return;
    const focusable = Array.from(
      root.querySelectorAll<HTMLElement>(
        'button:not(:disabled), input, select, [tabindex="0"]',
      ),
    ).filter((el) => el.getClientRects().length);
    const first = focusable[0],
      last = focusable.at(-1);
    if (!first || !last) return;
    if (
      event.shiftKey &&
      (document.activeElement === first || document.activeElement === root)
    ) {
      event.preventDefault();
      last.focus();
    } else if (
      !event.shiftKey &&
      (document.activeElement === last || document.activeElement === root)
    ) {
      event.preventDefault();
      first.focus();
    }
  }
}

onMounted(() => { document.addEventListener("keydown", onKeydown); void loadTranslationSettings(); });
onUnmounted(() => {
  document.removeEventListener("keydown", onKeydown);
  clearTimeout(noticeTimer);
  document.body.style.overflow = "";
});
</script>

<template>
  <div
    class="app-shell"
    :class="{ 'sidebar-open': sidebarOpen }"
    @dragover.prevent="dragOver = true"
    @dragleave.self="dragOver = false"
    @drop.prevent="dropFiles"
  >
    <button
      v-if="sidebarOpen"
      class="sidebar-scrim"
      aria-label="关闭导航"
      @click="sidebarOpen = false"
    ></button>
    <aside class="sidebar" aria-label="书库导航">
      <a
        class="brand"
        href="#"
        aria-label="Folio 首页"
        @click.prevent="navigate('all')"
        >folio<span class="brand-period">.</span></a
      >
      <nav class="main-nav">
        <button
          v-for="item in navItems"
          :key="item.id"
          :class="{ active: nav === item.id }"
          :aria-current="nav === item.id ? 'page' : undefined"
          @click="navigate(item.id)"
        >
          <Icon :name="item.icon" :size="18" /><span>{{ item.label }}</span
          ><span v-if="item.id === 'all'" class="nav-count">{{
            alive.length
          }}</span>
        </button>
      </nav>
      <div class="sidebar-bottom">
        <UpdateControl @notice="notify" />
        <button class="bottom-link" @click="settingsOpen = true">
          <Icon name="settings" :size="17" /><span>偏好设置</span>
        </button>
        <div class="sidebar-footer">
          <span class="local-dot"></span>本地书库<span>v{{ version }}</span>
        </div>
      </div>
    </aside>

    <div class="workspace">
      <header class="toolbar">
        <button
          class="icon-button mobile-menu"
          aria-label="打开导航"
          @click="sidebarOpen = true"
        >
          <Icon name="menu" />
        </button>
        <div class="search-field">
          <Icon name="search" :size="17" /><input
            ref="searchInput"
            v-model="query"
            aria-label="搜索书名或作者"
            placeholder="搜索书名、作者…"
          /><button
            v-if="query"
            class="search-clear"
            aria-label="清除搜索"
            @click="query = ''"
          >
            <Icon name="close" :size="14" /></button
          ><kbd v-else>Ctrl K</kbd>
        </div>
        <div class="toolbar-actions">
          <button
            class="icon-button theme-toggle"
            :aria-label="theme === 'light' ? '切换深色主题' : '切换浅色主题'"
            :title="theme === 'light' ? '切换深色主题' : '切换浅色主题'"
            @click="theme = theme === 'light' ? 'dark' : 'light'"
          >
            <Icon :name="theme === 'light' ? 'sun' : 'moon'" :size="19" />
          </button>
          <span class="toolbar-divider"></span>
          <button
            class="button button-primary"
            :disabled="importing"
            @click="importBooks"
          >
            <Icon name="plus" :size="17" />{{
              importing ? "正在导入…" : "导入书籍"
            }}
          </button>
        </div>
        <input
          ref="importInput"
          class="visually-hidden"
          tabindex="-1"
          type="file"
          accept=".epub"
          multiple
          @change="browserImport"
        />
      </header>

      <main class="library-main" :aria-label="pageTitle">
        <div class="library-controls">
          <div class="status-tabs" aria-label="阅读状态">
            <button
              v-for="filter in [
                { id: 'all', label: '全部' },
                { id: 'reading', label: '在读' },
              ]"
              :key="filter.id"
              :class="{ selected: statusFilter === filter.id }"
              :aria-pressed="statusFilter === filter.id"
              @click="statusFilter = filter.id"
            >
              {{ filter.label
              }}<span v-if="filter.id === 'all'">{{ scopedBooks.length }}</span>
            </button>
          </div>
        </div>

        <section
          v-if="filteredBooks.length"
          class="book-grid"
          aria-label="书籍列表"
        >
          <article
            v-for="book in filteredBooks"
            :key="book.id"
            class="book-card"
          >
            <div class="cover-wrap">
              <button
                class="cover-button"
                :aria-label="`阅读 ${book.title}`"
                @click="openReader(book)"
              >
                <BookCover :book="book" />
              </button>
              <span v-if="book.status === 'finished'" class="finished-badge"
                ><Icon name="check" :size="11" />已读</span
              ><button
                class="cover-delete"
                :aria-label="`从书库删除 ${book.title}`"
                @click="deleteBook(book)"
              >
                <Icon name="trash" :size="16" />
              </button>
            </div>
            <div class="book-caption">
              <button class="book-title" @click="openReader(book)">
                {{ mainTitle(book.title) }}
              </button>
              <p class="book-author">
                {{ book.authors.join(" · ") || "未知作者" }}
              </p>
              <div class="book-meta">
                <span class="format-label">EPUB</span>
                <button
                  class="icon-button book-info-button"
                  :aria-label="`书籍信息 ${book.title}`"
                  title="书籍信息"
                  @click="showBook(book)"
                >
                  <Icon name="more" :size="15" />
                </button>
                <span v-if="book.status === 'reading'" class="reading-status"
                  >在读 <strong>{{ book.progress }}%</strong></span
                ><span
                  v-else-if="book.status === 'finished'"
                  class="completed-status"
                  >已读完 · 100%</span
                ><span v-else class="unread-status">未读</span>
              </div>
            </div>
          </article>
        </section>

        <section v-else class="empty-state">
          <div class="empty-icon">
            <Icon :name="query ? 'search' : 'book'" :size="34" />
          </div>
          <h2>
            {{
              query
                ? "没有找到这本书"
                : nav === "recent"
                  ? "还没有最近阅读的书籍"
                  : "下一本好书，从这里开始"
            }}
          </h2>
          <p>
            {{
              query
                ? "试试其他书名或作者，或清除当前筛选。"
                : nav === "recent"
                  ? "打开一本书后，它会出现在这里。"
                  : "导入一本 EPUB，建立属于自己的阅读空间。"
            }}
          </p>
          <button
            v-if="query || statusFilter !== 'all'"
            class="button button-secondary"
            @click="
              query = '';
              statusFilter = 'all';
            "
          >
            清除筛选</button
          ><button
            v-else-if="nav === 'all'"
            class="button button-primary"
            @click="importBooks"
          >
            <Icon name="plus" :size="16" />导入第一本书
          </button>
        </section>
      </main>
    </div>

    <div v-if="dragOver" class="drop-overlay">
      <Icon name="book" :size="40" />
      <h2>为好书，留一个位置</h2>
      <p>点击右上角“导入书籍”，选择 EPUB 文件。</p>
    </div>

    <div
      v-if="readingBook"
      ref="readerRoot"
      class="reader-host"
      role="dialog"
      aria-modal="true"
      :aria-label="`阅读 ${mainTitle(readingBook.title)}`"
      :aria-hidden="activeBook || settingsOpen ? true : undefined"
      :inert="Boolean(activeBook || settingsOpen)"
      tabindex="-1"
    >
      <ReaderShell
        :key="readingBook.id"
        :book="readingBook"
        :theme="theme"
        @close="readingBookId = null"
        @preferences="settingsOpen = true"
        @checkpoint="saveCheckpoint(readingBook, $event)"
        @opened="markOpened(readingBook)"
        @toggle-theme="theme = theme === 'light' ? 'dark' : 'light'"
      />
    </div>

    <div v-if="activeBook" class="overlay" @click.self="activeBookId = null">
      <aside
        ref="drawerRoot"
        class="book-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="detail-title"
        tabindex="-1"
      >
        <div class="drawer-toolbar">
          <span>书籍详情</span
          ><button
            class="icon-button"
            aria-label="关闭书籍详情"
            @click="activeBookId = null"
          >
            <Icon name="close" />
          </button>
        </div>
        <div class="detail-cover"><BookCover :book="activeBook" /></div>
        <div class="detail-content">
          <span class="detail-category"
            >{{ activeBook.category }} <span> / EPUB</span></span
          >
          <h2 id="detail-title">{{ activeBook.title }}</h2>
          <p class="detail-author">
            {{ activeBook.authors.join(" · ") || "未知作者" }}
          </p>
          <p v-if="activeBook.demo" class="detail-notice">
            这是示例书籍，封面为原创排版示意。导入自己的 EPUB
            后，可在这里查看真实书籍信息与阅读顺序。
          </p>
          <p v-else class="detail-notice">
            书籍保存在本机。点击书库中的封面或书名即可开始阅读。
          </p>
          <div class="detail-actions">
            <button
              class="button button-secondary"
              @click="deleteBook(activeBook)"
            >
              <Icon name="trash" :size="16" />删除书籍
            </button>
          </div>
          <dl class="detail-facts">
            <div>
              <dt>阅读状态</dt>
              <dd>
                <select
                  :value="activeBook.status"
                  aria-label="修改阅读状态"
                  @change="
                    setStatus(
                      activeBook!,
                      ($event.target as HTMLSelectElement)
                        .value as Book['status'],
                    )
                  "
                >
                  <option value="unread">未读</option>
                  <option value="reading">在读</option>
                  <option value="finished">已读</option>
                </select>
              </dd>
            </div>
            <div>
              <dt>书架分类</dt>
              <dd>
                <select v-model="activeBook.category" aria-label="修改书架分类">
                  <option
                    v-for="category in [
                      ...new Set([
                        ...shelves.map((s) => s.name),
                        '未分类',
                        '经济与商业',
                        '文学与小说',
                        '思想与成长',
                      ]),
                    ]"
                    :key="category"
                  >
                    {{ category }}
                  </option>
                </select>
              </dd>
            </div>
            <div>
              <dt>语言</dt>
              <dd>{{ activeBook.language || "未标注" }}</dd>
            </div>
            <div v-if="!activeBook.demo">
              <dt>阅读顺序</dt>
              <dd>{{ activeBook.spine_items }} 个条目</dd>
            </div>
          </dl>
          <div v-if="activeBook.sourcePath" class="source-file">
            <span>本地文件</span>
            <p>{{ activeBook.sourcePath }}</p>
          </div>
          <section v-if="activeBook.reading_order.length" class="detail-spine">
            <h3>阅读顺序</h3>
            <button
              v-for="item in activeBook.reading_order"
              :key="item.index"
              :class="{ selected: selectedItem?.index === item.index }"
              :aria-pressed="selectedItem?.index === item.index"
              @click="selectedItem = item"
            >
              <span>{{ String(item.index + 1).padStart(2, "0") }}</span><span
                >{{ item.path.split(/[\\/]/).pop()
                }}<small v-if="!item.linear"> · 辅助内容</small></span
              ><Icon name="chevron" :size="13" />
            </button>
            <p v-if="selectedItem" class="selected-path">
              {{ selectedItem.path }}
            </p>
          </section>
        </div>
      </aside>
    </div>

    <div
      v-if="settingsOpen"
      class="overlay modal-overlay"
      @click.self="settingsOpen = false"
    >
      <section
        ref="modalRoot"
        class="settings-modal"
        :inert="translationEditorOpen"
        :aria-hidden="translationEditorOpen ? true : undefined"
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title"
        tabindex="-1"
      >
        <div class="drawer-toolbar">
          <h2 id="modal-title">偏好设置</h2>
          <button
            class="icon-button"
            aria-label="关闭对话框"
            @click="settingsOpen = false"
          >
            <Icon name="close" />
          </button>
        </div>
        <p class="modal-description">让阅读空间，适合你的习惯。</p>
        <div class="setting-label">外观</div>
        <div class="theme-options">
          <button
            :class="{ selected: theme === 'light' }"
            :aria-pressed="theme === 'light'"
            @click="theme = 'light'"
          >
            <span class="theme-preview preview-light"
              ><i></i><i></i><i></i></span
            ><span
              ><Icon name="sun" :size="16" />纸白<Icon
                v-if="theme === 'light'"
                name="check"
                :size="15"
            /></span></button
          ><button
            :class="{ selected: theme === 'dark' }"
            :aria-pressed="theme === 'dark'"
            @click="theme = 'dark'"
          >
            <span class="theme-preview preview-dark"><i></i><i></i><i></i></span
            ><span
              ><Icon name="moon" :size="16" />柔和深色<Icon
                v-if="theme === 'dark'"
                name="check"
                :size="15"
            /></span>
          </button>
        </div>
        <TranslationSettings @editing="translationEditorOpen = $event" />
        <div class="setting-label">你的数据</div>
        <p class="setting-help">
          书库信息保存在本机。导出书单可备份书籍信息与路径，电子书原文件需另行保存。
        </p>
        <button class="button button-secondary" @click="exportLibrary">
          <Icon name="download" :size="16" />导出书单
        </button>
        <div class="about-folio">
          <span class="mini-brand">folio.</span
          ><span>支持格式 · EPUB</span>
        </div>
      </section>
    </div>

    <div
      v-if="notice"
      class="toast"
      :class="{ 'toast-error': noticeError }"
      :role="noticeError ? 'alert' : 'status'"
    >
      <Icon :name="noticeError ? 'info' : 'check'" :size="18" /><span>{{
        notice
      }}</span
      ><button class="icon-button" aria-label="关闭提示" @click="notice = ''">
        <Icon name="close" :size="15" />
      </button>
    </div>
  </div>
</template>
