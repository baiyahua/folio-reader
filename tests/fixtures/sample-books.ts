import type { Book } from "../../src/types";

// Original typographic covers and sample metadata, not imported EPUB files.
export function sampleBooks(): Book[] {
  const entries = [
    [
      "The Psychology of Money",
      "Morgan Housel",
      "money",
      "Timeless lessons on wealth, greed, and happiness",
      "经济与商业",
      36,
    ],
    [
      "Atomic Habits",
      "James Clear",
      "atomic",
      "Tiny changes, remarkable results",
      "思想与成长",
      18,
    ],
    [
      "The Creative Act",
      "Rick Rubin",
      "creative",
      "A way of being",
      "思想与成长",
      0,
    ],
    [
      "The Great Gatsby",
      "F. Scott Fitzgerald",
      "gatsby",
      "The definitive American novel",
      "文学与小说",
      0,
    ],
    [
      "Walden",
      "Henry David Thoreau",
      "walden",
      "Life in the woods",
      "文学与小说",
      0,
    ],
    [
      "The Little Prince",
      "Antoine de Saint-Exupéry",
      "prince",
      "What is essential is invisible to the eye",
      "文学与小说",
      100,
    ],
    [
      "The Undercover Economist",
      "Tim Harford",
      "economist",
      "Exposing why the rich are rich",
      "经济与商业",
      24,
    ],
    [
      "Thinking, Fast and Slow",
      "Daniel Kahneman",
      "thinking",
      "Two systems. One mind.",
      "思想与成长",
      0,
    ],
    [
      "Sapiens",
      "Yuval Noah Harari",
      "sapiens",
      "A brief history of humankind",
      "思想与成长",
      0,
    ],
    [
      "The Old Man and the Sea",
      "Ernest Hemingway",
      "sea",
      "A story of courage and endurance",
      "文学与小说",
      100,
    ],
    [
      "A Room of One’s Own",
      "Virginia Woolf",
      "room",
      "The freedom to think, the space to create",
      "文学与小说",
      0,
    ],
    [
      "Meditations",
      "Marcus Aurelius",
      "meditations",
      "Notes to myself",
      "思想与成长",
      0,
    ],
  ] as const;
  return entries.map(
    ([title, author, design, subtitle, category, progress], index) => ({
      id: `test-${design}`,
      title,
      authors: [author],
      design,
      subtitle,
      category,
      progress,
      status:
        progress === 100 ? "finished" : progress > 0 ? "reading" : "unread",
      favorite: [0, 3, 6].includes(index),
      demo: true,
      language: "en",
      spine_items: 0,
      reading_order: [],
      importedAt: 1730000000000 - index * 1000,
      lastOpened: progress > 0 ? 1730000000000 - index * 1000 : 0,
    }),
  );
}

