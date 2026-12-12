export interface ReadingOrderItem {
  index: number;
  id: string;
  path: string;
  linear: boolean;
}

export interface BookMetadata {
  title: string;
  authors: string[];
  language: string | null;
  spine_items: number;
  reading_order: ReadingOrderItem[];
  cover?: { bytes: number[]; mime: string } | null;
}

export interface Book extends Omit<BookMetadata, "cover"> {
  id: string;
  sourcePath?: string;
  coverUrl?: string;
  design: string;
  subtitle: string;
  category: string;
  status: "reading" | "unread" | "finished";
  progress: number;
  readingPosition?: ReadingPosition;
  favorite: boolean;
  demo: boolean;
  importedAt: number;
  lastOpened: number;
}

export interface ReadingPosition { cfi: string; index: number }
export interface ReadingCheckpoint extends ReadingPosition { progress?: number }
