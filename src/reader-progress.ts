import type { Location } from "epubjs";
import type { ReadingPosition, ReadingOrderItem } from "./types";

// Optional for existing libraries. A malformed position must not invalidate
// otherwise readable book records or get passed directly to the EPUB renderer.
export function validPosition(value: unknown, order: ReadingOrderItem[]): value is ReadingPosition {
  if (!value || typeof value !== "object") return false;
  const p = value as Partial<ReadingPosition>;
  return typeof p.cfi === "string" && p.cfi.length < 4096 &&
    /^epubcfi\(\/\d+(?:\/\d+)(?:\[[^\]]*\])?!\/[^\r\n]+\)$/.test(p.cfi) &&
    Number.isInteger(p.index) && order.some(item => item.index === p.index);
}

export function pagePosition(location: Location | undefined, counts: Map<number, number>, order: ReadingOrderItem[]) {
  if (!location || !order.length || order.some(item => !counts.has(item.index))) return;
  const total = order.reduce((sum, item) => sum + counts.get(item.index)!, 0);
  const offset = order.filter(item => item.index < location.start.index)
    .reduce((sum, item) => sum + counts.get(item.index)!, 0);
  const current = offset + location.start.displayed.page;
  if (!Number.isFinite(current) || current < 1 || total < 1) return;
  return { current: Math.min(current, total), total,
    progress: location.atEnd ? 100 : Math.max(0, Math.min(99, Math.floor((current - 1) / Math.max(1, total - 1) * 100))) };
}
