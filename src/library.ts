import type { Book } from "./types";
import { validPosition } from "./reader-progress";

export const LIBRARY_KEY = "folio.library.v1";

export function mainTitle(title: string) {
  return title.split(/[:：]/, 1)[0]?.trim() || title;
}

export function loadLibrary(): { books: Book[]; warning: string } {
  try {
    const stored = localStorage.getItem(LIBRARY_KEY);
    if (stored === null) return { books: [], warning: "" };
    const books: unknown = JSON.parse(stored);
    if (!Array.isArray(books) || !books.every(isBook))
      throw new Error("invalid library");
    // Recover records from the former recycle bin instead of leaving them inaccessible.
    // Remove only the former built-in samples, never imported files or arbitrary
    // records. UI tests now inject their own fixtures outside production code.
    const realBooks = books.filter((value) => !(value.demo && value.id.startsWith("sample-") && !value.sourcePath));
    const migratedBooks = realBooks.map((value) => {
      const { trashedAt: _legacyTrash, ...book } = value as Book & {
        trashedAt?: number | null;
      };
      if (!validPosition(book.readingPosition, book.reading_order)) delete book.readingPosition;
      return book;
    });
    let warning = "";
    if (realBooks.length !== books.length) {
      try { localStorage.setItem(LIBRARY_KEY, JSON.stringify(migratedBooks)); }
      catch { warning = "旧示例书籍已隐藏，但清理结果未能保存，请检查本地存储。"; }
    }
    return { books: migratedBooks, warning };
  } catch {
    return {
      books: [],
      warning: "书库记录暂时无法读取。原始记录未覆盖，请先导出或检查本地存储。",
    };
  }
}

function isBook(value: unknown): value is Book {
  if (!value || typeof value !== "object") return false;
  const b = value as Record<string, unknown>;
  return (
    typeof b.id === "string" &&
    typeof b.title === "string" &&
    Array.isArray(b.authors) &&
    b.authors.every((a) => typeof a === "string") &&
    Array.isArray(b.reading_order) &&
    typeof b.category === "string" &&
    typeof b.design === "string" &&
    typeof b.subtitle === "string" &&
    ["reading", "unread", "finished"].includes(String(b.status)) &&
    typeof b.progress === "number" &&
    typeof b.favorite === "boolean" &&
    typeof b.demo === "boolean" &&
    typeof b.lastOpened === "number" &&
    typeof b.importedAt === "number"
  );
}
