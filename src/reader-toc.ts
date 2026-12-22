import type { Book, Contents } from "epubjs";
import type { NavItem } from "epubjs/types/navigation";

export interface Chapter {
  label: string;
  index?: number;
  fragment?: string;
  heading?: number;
  children: Chapter[];
}

const headings = "h1,h2,h3,h4,h5,h6";
const label = (text?: string | null) => text?.replace(/\s+/g, " ").trim() ?? "";
const root = "https://folio-book.invalid/";

// Links in a NAV or NCX are relative to that document, while spine hrefs
// are relative to the package. Never pass an unchecked book URL to display().
function spinePaths(book: Book) {
  const paths = new Map<string, number>();
  book.packaging.spine.forEach((_, index) => {
    try {
      const path = decodeURIComponent(new URL(book.spine.get(index).href, root).pathname);
      if (!paths.has(path)) paths.set(path, index);
    } catch { /* Skip malformed entries without dropping the rest of the TOC. */ }
  });
  return paths;
}

function chapterTarget(paths: Map<string, number>, href: string, base: string) {
  if (!href.trim() || /^[a-z][\w+.-]*:|^[/\\]{2}/i.test(href.trim())) return;
  try {
    const url = new URL(href, new URL(base, root));
    if (url.origin !== new URL(root).origin) return;
    const path = decodeURIComponent(url.pathname);
    const index = paths.get(path);
    if (index !== undefined) return { index, fragment: decodeURIComponent(url.hash.slice(1)) };
  } catch { /* Ignore invalid escapes and unresolvable links. */ }
}

function navigation(paths: Map<string, number>, items: NavItem[], base: string): Chapter[] {
  return items.flatMap(item => {
    const children = navigation(paths, item.subitems ?? [], base);
    const title = label(item.label);
    const target = chapterTarget(paths, item.href ?? "", base);
    if (!title || (!target && !children.length)) return children;
    return [{ label: title, ...target, children }];
  });
}

// Older conversions sometimes leave the only TOC in the reading flow.
// Restrict extraction to an explicit contents region, not arbitrary footnotes.
function inlineContents(doc: Document, paths: Map<string, number>, base: string) {
  const isTitle = (el: Element) => /^(?:table of contents|contents|目\s*[录錄])$/i.test(label(el.textContent));
  const nav = [...doc.querySelectorAll('nav, [role="doc-toc"]')].find(el =>
    el.getAttribute("role") === "doc-toc" || el.getAttribute("epub:type")?.split(/\s+/).includes("toc"));
  const heading = nav ? undefined : [...doc.querySelectorAll(headings + ",p")].find(isTitle);
  const scope = nav ?? heading?.closest("section") ?? doc.querySelector("body");
  if (!scope || (!heading && !nav)) return [];
  const entries: Chapter[] = [];
  for (const node of scope.querySelectorAll(headings + ",a[href]")) {
    if (heading && !(heading.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING)) continue;
    if (node.localName !== "a") {
      if (heading && !node.querySelector("a[href]") && entries.length) break;
      continue;
    }
    const target = chapterTarget(paths, node.getAttribute("href") ?? "", base);
    const title = label(node.textContent);
    if (!target || !title) continue;
    const last = entries.at(-1);
    if (last && last.index === target.index && last.fragment === target.fragment) {
      if (last.label !== title) last.label += " " + title;
    } else entries.push({ ...target, label: title, children: [] });
  }
  return entries;
}

export async function loadChapters(book: Book, cancelled: () => boolean): Promise<Chapter[]> {
  const base = book.packaging.navPath || book.packaging.ncxPath;
  const paths = spinePaths(book);
  if (base) {
    // Some broken archives reference a missing navigation document. epub.js
    // may leave loaded.navigation pending indefinitely in that case.
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const nav = await Promise.race([
        book.loaded.navigation,
        new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), 3000); }),
      ]);
      if (cancelled()) return [];
      if (nav?.toc?.length) {
        const chapters = navigation(paths, nav.toc, base);
        if (chapters.length) return chapters;
      }
    } catch { /* Fall through to the headings. */ }
    finally { clearTimeout(timer); }
  }
  const chapters: Chapter[] = [];
  for (let index = 0; index < book.packaging.spine.length; index++) {
    if (cancelled()) return [];
    const section = book.spine.get(index);
    if (!section) continue;
    const stack: { level: number; item: Chapter }[] = [];
    let title = "";
    try {
      const doc = await book.load(section.href) as Document;
      const links = inlineContents(doc, paths, section.href);
      if (links.length >= 2) return links;
      title = label(doc.querySelector("title")?.textContent);
      if (/\.x?html?$/i.test(title)) title = "";
      doc.querySelectorAll(headings).forEach((node, heading) => {
        const text = label(node.textContent);
        if (!text || node.closest("nav, [hidden]")) return;
        const level = Number(node.localName[1]);
        while (stack.length && stack.at(-1)!.level >= level) stack.pop();
        const item: Chapter = { label: text, index, heading, children: [] };
        (stack.at(-1)?.item.children ?? chapters).push(item);
        stack.push({ level, item });
      });
    } catch { /* Keep a usable section entry even for an unreadable title. */ }
    if (!stack.length) chapters.push({ label: title || "第 " + (index + 1) + " 节", index, children: [] });
  }
  return chapters;
}

export function chapterElement(doc: Document, item: Chapter) {
  if (item.fragment) return doc.getElementById(item.fragment) ?? doc.getElementsByName(item.fragment)[0];
  if (item.heading !== undefined) return doc.querySelectorAll(headings)[item.heading];
}

export function flattenChapters(items: Chapter[], parents: Chapter[] = []): { item: Chapter; parents: Chapter[] }[] {
  return items.flatMap(item => [{ item, parents }, ...flattenChapters(item.children, [...parents, item])]);
}

// A section can span many columns and contain several chapters. Compare the
// first rendered box of each anchor against the visible single-page viewport.
export function currentChapter(rows: ReturnType<typeof flattenChapters>, contents: Contents, viewer: HTMLElement, preferred?: Chapter) {
  const doc = contents.document;
  const frame = doc.defaultView?.frameElement?.getBoundingClientRect();
  if (!frame) return;
  const viewport = viewer.getBoundingClientRect();
  let current: Chapter | undefined;
  let first: Chapter | undefined;
  let latest = -1;
  for (const { item } of rows) {
    if (item.index === undefined || item.index > contents.sectionIndex || item.index < latest) continue;
    if (item.index === contents.sectionIndex) {
      first ??= item;
      if (item.fragment || item.heading !== undefined) {
        const box = chapterElement(doc, item)?.getClientRects()[0];
        if (!box || frame.left + box.left >= viewport.right) continue;
        if (item === preferred && frame.left + box.left >= viewport.left - 1) return item;
      } else if (item === preferred && frame.left >= viewport.left - 1) return item;
    }
    current = item;
    latest = item.index;
  }
  return current ?? first;
}
