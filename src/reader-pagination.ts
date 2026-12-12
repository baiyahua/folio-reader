import type { Book, Contents, Location } from "epubjs";

// Both renderers must use the same viewport, typography and single-page layout.
export const paginationOptions = {
  flow: "paginated",
  manager: "default",
  spread: "none",
  // A fixed gutter keeps the engine from adding width / 12 as empty margins.
  gap: 32,
  allowScriptedContent: false,
};

export async function settleContents(contents: Contents) {
  await contents.document.fonts.ready;
  await Promise.all(
    Array.from(contents.document.images, (image) => image.decode().catch(() => {})),
  );
}

// Measure real CSS columns in a second, invisible viewport. Character counts and
// spine lengths cannot give the page total for a reflowable EPUB.
export async function measurePages(
  book: Book,
  host: HTMLElement,
  indices: number[],
  style: (contents: Contents) => void,
  cancelled: () => boolean,
): Promise<Map<number, number> | null> {
  const { Rendition } = await import("epubjs");
  const spineHooks = book.spine.hooks.content;
  const previousHooks = new Set(spineHooks.list());
  const view = new Rendition(book, {
    ...paginationOptions,
    width: host.clientWidth,
    height: host.clientHeight,
  });
  const addedHooks = spineHooks.list().filter((hook) => !previousHooks.has(hook));
  view.hooks.content.register(async (contents: Contents) => {
    style(contents);
    await settleContents(contents);
  });
  view.attachTo(host);
  try {
    const counts = new Map<number, number>();
    for (const index of indices) {
      if (cancelled()) return null;
      await view.display(index);
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      if (cancelled()) return null;
      const location = view.currentLocation() as unknown as Location;
      const total = location?.start?.displayed?.total;
      if (!total || !Number.isFinite(total)) throw new Error("无法计算分页");
      counts.set(index, total);
    }
    return counts;
  } finally {
    addedHooks.forEach((hook) => spineHooks.deregister(hook));
    view.destroy();
    host.remove();
  }
}
