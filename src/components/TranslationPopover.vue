<script setup lang="ts">
import { onUnmounted, ref } from "vue";
import { invoke } from "@tauri-apps/api/core";
import type { TranslationInput, TranslationResult } from "../translation";
import Icon from "./Icon.vue";
const props = defineProps<{ input?: TranslationInput; problem?: string; left: number; top: number }>();
const emit = defineEmits<{ close: [] }>();
const state = ref<"idle" | "loading" | "success" | "error">("idle");
const result = ref<TranslationResult>();
const error = ref("");
const copied = ref(false);
const waiting = ref(0);
let requestId: string | null = null;
let disposed = false;
let timer: ReturnType<typeof setInterval> | undefined;
function cancel() {
  const id = requestId; requestId = null; clearInterval(timer);
  if (id) void invoke("cancel_translation", { requestId: id }).catch(() => {});
}
async function translate() {
  if (!props.input || state.value === "loading") return;
  cancel();
  const id = crypto.randomUUID(); requestId = id;
  state.value = "loading"; error.value = ""; waiting.value = 0;
  const start = performance.now();
  timer = setInterval(() => { waiting.value = Math.floor((performance.now() - start) / 1000); }, 500);
  try {
    const response = await invoke<TranslationResult>("translate_text", { requestId: id, input: props.input });
    if (!disposed && requestId === id) { result.value = response; state.value = "success"; }
  } catch (reason) {
    if (!disposed && requestId === id) { error.value = String(reason); state.value = "error"; }
  } finally { if (requestId === id) { requestId = null; clearInterval(timer); } }
}
async function copy() {
  try { await navigator.clipboard.writeText(result.value?.text ?? ""); copied.value = true; }
  catch { error.value = "复制失败，可直接选择译文复制。"; }
}
onUnmounted(() => { disposed = true; cancel(); });
</script>
<template>
  <section class="translation-popover" :class="{ 'is-result': state !== 'idle' || problem }" aria-label="选词翻译"
    :style="{ left: `${left}px`, top: `${top}px` }" @pointerdown.stop @wheel.stop>
    <template v-if="state === 'idle' && !problem">
      <button class="translation-trigger" @pointerdown.prevent @click="translate">翻译</button>
      <button class="translation-dismiss" aria-label="关闭翻译" @click="emit('close')"><Icon name="close" :size="14" /></button>
    </template>
    <template v-else>
      <div class="translation-result-heading"><strong>{{ input?.text || '无法提取选词' }}</strong><button class="icon-button" aria-label="关闭翻译" @click="emit('close')"><Icon name="close" :size="15" /></button></div>
      <p v-if="problem" class="translation-error" role="alert">{{ problem }}</p>
      <div v-else-if="state === 'loading'" class="translation-loading" role="status"><span class="reader-spinner"></span><span>正在翻译<span v-if="waiting > 0"> · {{ waiting }} 秒</span></span><button @click="emit('close')">取消</button></div>
      <template v-else-if="state === 'success' && result">
        <p class="translation-result-text" role="status">{{ result.text }}</p>
        <div class="translation-result-footer"><span>{{ result.cached ? '本地缓存' : `${result.elapsed_ms} ms · 完整响应` }}</span><button @click="copy">{{ copied ? '已复制' : '复制' }}</button></div>
      </template>
      <template v-else-if="state === 'error'"><p class="translation-error" role="alert">{{ error }}</p><button class="button button-secondary" @click="translate">重试翻译</button></template>
      <p v-if="error && state === 'success'" class="translation-error" role="alert">{{ error }}</p>
    </template>
  </section>
</template>
