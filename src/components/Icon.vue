<script setup lang="ts">
withDefaults(defineProps<{ name: string; size?: number }>(), { size: 20 });
const paths: Record<string, string> = {
  library: "M4 4h4v16H4z M11 4h4v16h-4z M17 5l3-1 4 15-3 1z",
  clock: "M12 8v4l3 2 M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
  heart:
    "M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z",
  note: "M14 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-9 M10 14l1-4L20 1l3 3-9 9-4 1Z M7 17h7",
  trash: "M3 6h18 M9 6V3h6v3 M5 6l1 15h12l1-15 M10 10v7 M14 10v7",
  search: "M21 21l-5-5 M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0Z",
  plus: "M12 5v14 M5 12h14",
  arrow: "M5 12h14 M14 7l5 5-5 5",
  chevron: "M9 5l7 7-7 7",
  down: "M6 9l6 6 6-6",
  grid: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  list: "M8 5h13 M8 12h13 M8 19h13 M3 5h.01 M3 12h.01 M3 19h.01",
  settings:
    "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z M9 3l1-2h4l1 2 2 1 2-.1 2 3-1 2v3l1 2-2 3-2-.1-2 1-1 2h-4l-1-2-2-1-2 .1-2-3 1-2v-3L3 7l2-3 2 .1 2-1Z",
  sun: "M12 3V1 M12 23v-2 M3 12H1 M23 12h-2 M4 4l2 2 M18 18l2 2 M4 20l2-2 M18 6l2-2 M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0Z",
  moon: "M21 13A9 9 0 0 1 11 3 9 9 0 1 0 21 13Z",
  close: "M6 6l12 12 M6 18 18 6",
  book: "M12 5v16 M12 5C9 3 5 3 2 4v15c3-1 7-1 10 2 3-3 7-3 10-2V4c-3-1-7-1-10 1Z",
  folder: "M3 5h6l2 3h10v12H3V5Z",
  sort: "M4 4v16 M1 17l3 3 3-3 M10 5h11 M10 11h8 M10 17h5",
  download: "M12 3v12 M7 10l5 5 5-5 M4 16v5h16v-5",
  check: "M5 12l4 4L19 6",
  restore: "M3 11a9 9 0 1 1 2 7 M3 4v7h7 M12 7v5l3 2",
  more: "M5 12h.01 M12 12h.01 M19 12h.01",
  info: "M12 11v6 M12 7h.01 M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
  menu: "M4 6h16 M4 12h16 M4 18h16",
  fullscreen: "M8 3H3v5 M16 3h5v5 M3 16v5h5 M21 16v5h-5",
};
</script>
<template>
  <svg
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.6"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path :d="paths[name] || paths.book" />
  </svg>
</template>
