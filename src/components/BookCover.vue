<script setup lang="ts">
import type { Book } from "../types";
import { mainTitle } from "../library";
defineProps<{ book: Book }>();
</script>
<template>
  <div class="book-cover" :class="`cover-${book.design}`">
    <img
      v-if="book.coverUrl"
      :src="book.coverUrl"
      :alt="`${book.title} 封面`"
    />
    <template v-else>
      <div class="cover-grain"></div>
      <span class="cover-edition"
        >{{ book.demo ? "FOLIO EDITIONS" : "FOLIO LIBRARY" }} <span>·</span>
        {{ book.language?.toUpperCase() || "EPUB" }}</span
      >
      <div class="cover-author">{{ book.authors.join(" & ") }}</div>
      <div class="cover-title">{{ mainTitle(book.title) }}</div>
      <svg
        class="cover-art"
        viewBox="0 0 180 170"
        fill="none"
        aria-hidden="true"
      >
        <g
          v-if="book.design === 'money'"
          stroke="currentColor"
          stroke-width=".7"
        >
          <circle
            v-for="r in 9"
            :key="r"
            cx="90"
            cy="96"
            :r="r * 8"
            :stroke-dasharray="`${r * 0.7} 3`"
          />
          <path d="M90 22v148 M18 96h144" opacity=".3" />
        </g>
        <g v-else-if="book.design === 'atomic'" fill="currentColor">
          <circle
            v-for="n in 110"
            :key="n"
            :cx="20 + ((n * 37) % 145)"
            :cy="15 + ((n * 53) % 145)"
            :r="1 + (n % 4) * 0.5"
            :opacity="0.1 + (n % 5) * 0.15"
          />
        </g>
        <g
          v-else-if="book.design === 'creative'"
          stroke="currentColor"
          stroke-width="1.3"
        >
          <circle cx="90" cy="91" r="58" />
          <path d="M90 19v144 M18 91h144" stroke-width=".5" />
        </g>
        <g v-else-if="book.design === 'gatsby'" stroke="currentColor">
          <path
            d="M90 5 165 83 90 161 15 83Z M90 20l60 63-60 63-60-63Z M90 37l45 46-45 46-45-46Z"
          />
          <path d="M15 83h150 M90 5v156" opacity=".6" />
          <path
            d="M62 81q14-14 28 0 14-14 28 0 M70 83h12 M98 83h12"
            stroke-width="2"
          />
        </g>
        <g v-else-if="book.design === 'walden'" fill="currentColor">
          <path
            d="m35 20-27 95h54L35 20Zm50 25-25 90h50L85 45Zm50-35-35 120h70L135 10Z"
            opacity=".7"
          />
          <path d="M0 130q60-22 180 0v40H0Z" opacity=".5" />
          <path d="M0 144q100-14 180 4v22H0Z" opacity=".5" />
        </g>
        <g v-else-if="book.design === 'prince'" stroke="currentColor">
          <circle cx="93" cy="134" r="31" />
          <path
            d="m88 86 5-18 5 18-5 17Z M93 101v17 M93 108l-9 6 M93 108l11 4 M93 118l-6 13 M93 118l7 13"
            stroke-width="2"
          />
          <path
            d="m40 26 3 8 8 3-8 3-3 8-3-8-8-3 8-3Zm95 22 2 6 6 2-6 2-2 6-2-6-6-2 6-2Z M24 100h3 M151 99h3 M85 12h3"
          />
          <circle cx="131" cy="21" r="9" />
        </g>
        <g v-else-if="book.design === 'economist'" fill="currentColor">
          <path
            d="M15 150V93h17v57h9V72h17v78h9V100h17v50h9V53h17v97h9V30h17v120h9V67h17v83Z"
            opacity=".85"
          />
          <path
            d="M13 67 52 45 80 59 120 18l29-6"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
          />
        </g>
        <g
          v-else-if="book.design === 'thinking'"
          stroke="currentColor"
          stroke-width="1.2"
        >
          <path
            d="M24 145c-7-29 20-38 8-65-13-30 29-65 54-38 17 18-11 32-4 48s23 10 20 31-35 33-29 47"
          />
          <path
            d="M95 159c-20-25 20-36 4-60-21-33 17-69 43-48s-1 37 7 53 9 34-17 51"
          />
          <path
            d="M39 67q20-16 31 0t-20 25 20 26 M111 76q20-15 25 6t-13 23 8 25"
          />
        </g>
        <g v-else-if="book.design === 'sapiens'" fill="currentColor">
          <path
            d="M63 153c-7-25-31-38-26-50 4-8 16 3 22 6L48 49q-2-13 6-13 5 0 8 13l10 42-4-63q0-12 8-11 7 0 7 12l4 59 7-66q2-12 9-10t5 15l-6 64 15-48q4-12 11-8t2 16l-17 63c12-6 27-16 32-7 7 12-27 39-32 58Z"
            opacity=".88"
          />
        </g>
        <g v-else-if="book.design === 'sea'" stroke="currentColor">
          <path
            v-for="n in 9"
            :key="n"
            :d="`M-10 ${40 + n * 13}q25-18 50 0t50 0 50 0 50 0`"
            :opacity="0.2 + n * 0.07"
          />
          <path
            d="m68 58 27-46v46Z M95 10v60 M61 70q30 25 61 0Z"
            fill="currentColor"
            stroke-width="1"
          />
        </g>
        <g v-else-if="book.design === 'room'" stroke="currentColor">
          <path
            d="M38 160V40q52-62 104 0v120 M53 160V44q37-45 74 0v116 M90 12v148 M53 78h74 M53 118h74"
          />
          <path d="M38 160h104L180 170H0Z" fill="currentColor" opacity=".3" />
        </g>
        <g v-else stroke="currentColor" stroke-width="1">
          <path
            d="M55 154h75 M60 145h65 M67 133c20-20-10-28-15-44S50 47 72 31c14-9 43-8 53 12l14 30-11 3-4 23-19 5v29 M69 46q28-20 48 5 M112 65h8 M70 98q8 17 26 16 M61 58q-16 39 16 54"
          />
          <path
            d="M74 29q-27 19-11 50 M83 24Q55 43 72 69 M96 24q-26 17-15 39"
          />
        </g>
      </svg>
      <div class="cover-subtitle">
        {{ book.subtitle || "A book to make your own." }}
      </div>
      <div class="cover-publisher">F <span>THE READING COLLECTION</span></div>
    </template>
  </div>
</template>
