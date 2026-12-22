<script setup lang="ts">
import { computed, nextTick, ref, shallowReactive, watch } from "vue";
import type { Chapter, flattenChapters } from "../reader-toc";
import Icon from "./Icon.vue";

const props = defineProps<{
  rows: ReturnType<typeof flattenChapters>;
  current?: Chapter;
  busy: boolean;
  pending: boolean;
}>();
const emit = defineEmits<{ select: [item: Chapter] }>();
const rail = ref<HTMLElement>();
const collapsed = shallowReactive(new Set<Chapter>());
const visible = computed(() => props.rows.flatMap((row, key) =>
  row.parents.some(parent => collapsed.has(parent)) ? [] : [{ ...row, key }]));
const selected = computed(() => {
  const row = props.rows.find(row => row.item === props.current);
  return row?.parents.find(item => collapsed.has(item)) ?? props.current;
});

function toggle(item: Chapter) {
  if (!collapsed.delete(item)) collapsed.add(item);
}

watch(() => props.current, async item => {
  const row = props.rows.find(row => row.item === item);
  row?.parents.forEach(parent => collapsed.delete(parent));
  await nextTick();
  rail.value?.querySelector(".selected")?.scrollIntoView({ block: "nearest" });
}, { immediate: true });
</script>

<template>
  <aside ref="rail" class="reader-contents" aria-label="章节目录">
    <div class="reader-contents-heading"><h2>目录</h2></div>
    <p v-if="pending" class="reader-contents-empty">正在读取目录…</p>
    <p v-else-if="!rows.length" class="reader-contents-empty">暂无可用目录。</p>
    <div v-for="{ item, parents, key } in visible" :key="key"
      class="chapter" :class="{ selected: item === selected, sub: parents.length }"
      :style="{ '--indent': Math.min(parents.length, 5) * 18 + 'px' }">
      <button class="chapter-title" :aria-current="item === selected ? 'location' : undefined"
        :disabled="busy && item.index !== undefined"
        @click="item.index === undefined ? toggle(item) : emit('select', item)">
        {{ item.label }}
      </button>
      <button v-if="item.children.length" class="chapter-fold"
        :aria-expanded="!collapsed.has(item)" :aria-label="(collapsed.has(item) ? '展开 ' : '收起 ') + item.label"
        @click="toggle(item)">
        <Icon :name="collapsed.has(item) ? 'chevron' : 'down'" :size="15" />
      </button>
    </div>
  </aside>
</template>

<style scoped>
.reader-contents-heading {
  position: sticky; top: 0; z-index: 1; background: var(--sidebar);
  padding: 23px 9px 15px;
}
.reader-contents-heading h2 { font-size: 14px; font-weight: 600; margin: 0; }
.chapter {
  display: flex; align-items: center; margin: 2px 0; border-radius: 5px;
  color: var(--secondary); scroll-margin-top: 62px;
}
.chapter:hover { background: var(--hover); }
.selected, .selected:hover { background: var(--active); color: var(--active-text); }
.chapter-title {
  flex: 1; min-width: 0; text-align: left; padding: 11px 10px;
  line-height: 1.55; font-size: 13px; overflow-wrap: anywhere;
}
.chapter-fold { padding: 8px; display: flex; }
.sub { position: relative; }
.sub .chapter-title { font-size: 12px; padding: 8px 10px 8px calc(10px + var(--indent)); }
.sub::before {
  content: ""; position: absolute; left: calc(var(--indent) - 6px);
  height: 100%; width: 1px; background: var(--line); pointer-events: none;
}
</style>
