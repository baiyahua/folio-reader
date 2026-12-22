<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import { Channel, invoke, isTauri } from "@tauri-apps/api/core";
import { version } from "../../package.json";
import Icon from "./Icon.vue";

type Offer = { version: string; notes: string; size: number };
type Phase = "available" | "downloading" | "ready" | "error" | "installing";
const emit = defineEmits<{ notice: [message: string, error: boolean] }>();
const dialog = ref<HTMLDialogElement>();
const offer = ref<Offer>();
const phase = ref<Phase>("available");
const percent = ref(0);
const error = ref("");
let attempt = 0;
let timer: ReturnType<typeof setInterval> | undefined;
const label = computed(() => ({
  available: "升级", downloading: "下载中", ready: "重启升级", error: "重试升级", installing: "升级中",
})[phase.value]);
const title = computed(() => ({
  available: "升级到 Folio v" + offer.value?.version,
  downloading: "正在下载 v" + offer.value?.version,
  ready: "已准备好升级", error: "未能完成升级", installing: "正在准备重启",
})[phase.value]);

async function check() {
  if (phase.value !== "available" || dialog.value?.open) return;
  try {
    const found = await invoke<Offer | null>("check_update");
    if (phase.value === "available" && !dialog.value?.open) offer.value = found ?? undefined;
  } catch { /* An offline library stays usable. Retry on the next check. */ }
}

onMounted(async () => {
  if (!isTauri()) return;
  const message = await invoke<string | null>("startup").catch(() => null);
  if (message) emit("notice", message, message.includes("失败"));
  void check();
  timer = setInterval(check, 6 * 60 * 60 * 1000);
});
onUnmounted(() => clearInterval(timer));

function fail(reason: unknown) {
  error.value = String(reason);
  phase.value = "error";
}
async function download() {
  if (!offer.value) return;
  const id = ++attempt;
  phase.value = "downloading";
  percent.value = 0;
  try {
    const progress = new Channel<number>(value => {
      if (attempt === id) percent.value = value;
    });
    await invoke("download_update", { version: offer.value.version, progress });
    if (attempt === id) phase.value = "ready";
  } catch (reason) {
    if (attempt === id) fail(reason);
  }
}
async function cancel() {
  ++attempt;
  try {
    await invoke("cancel_update");
    phase.value = "available";
    dialog.value?.close();
  } catch (reason) { fail(reason); }
}
async function install() {
  phase.value = "installing";
  try { await invoke("install_update"); }
  catch (reason) { fail(reason); }
}
</script>

<template>
  <button v-if="offer" class="bottom-link upgrade" @click="dialog?.showModal()">
    <Icon name="download" :size="17" /><span>{{ label }}</span>
    <small>{{ phase === "downloading" ? percent + "%" : "v" + offer.version }}</small>
  </button>
  <dialog v-if="offer" ref="dialog" aria-labelledby="update-heading" @keydown.stop
    @cancel="phase === 'installing' && $event.preventDefault()">
    <h2 id="update-heading" aria-live="polite">{{ title }}</h2>
    <template v-if="phase === 'available'">
      当前版本 v{{ version }}　→　v{{ offer.version }}
      <p class="notes">{{ offer.notes || "已发布新版本。" }}</p>
      升级会保留书库、阅读进度和翻译配置。
    </template>
    <template v-else-if="phase === 'downloading'">
      <div class="progress">下载进度 <b>{{ percent }}%</b></div>
      <progress :value="percent" max="100" aria-label="升级包下载进度"></progress>
      <p>关闭此窗口后会继续下载，你可以继续阅读。</p>
    </template>
    <template v-else-if="phase === 'ready'">
      Folio v{{ offer.version }} 已下载并通过校验。
      <p>重启后完成升级。书库、阅读进度和翻译配置都会保留。</p>
    </template>
    <p v-else-if="phase === 'error'" role="alert">{{ error }}</p>
    <p v-else>Folio 将自动重新打开。</p>
    <footer v-if="phase !== 'installing'">
      <button class="button button-secondary" @click="dialog?.close()">{{ phase === "downloading" ? "后台下载" : "稍后" }}</button>
      <button v-if="phase === 'downloading'" class="button button-primary" @click="cancel">取消下载</button>
      <button v-else-if="phase === 'ready'" class="button button-primary" @click="install">重启并升级</button>
      <button v-else class="button button-primary" @click="download">{{ phase === "error" ? "重新下载" : "下载更新" }}</button>
    </footer>
  </dialog>
</template>

<style scoped>
.upgrade { color: var(--active-text); background: var(--active); font-size: 13px; gap: 9px; margin-bottom: 4px; }
.upgrade:hover { filter: brightness(1.08); }
.upgrade small { margin-left: auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 50%; }
.upgrade span { white-space: nowrap; }
dialog { width: 444px; max-height: 88vh; padding: 28px; margin: auto; border: 1px solid var(--line); border-radius: 11px;
  color: var(--text); background: var(--bg); font-size: 13px; line-height: 1.8; box-shadow: 0 18px 68px #0003; overflow-wrap: anywhere; }
dialog::backdrop { background: #10141073; backdrop-filter: blur(2px); }
h2 { margin: 0 0 20px; padding-bottom: 16px; border-bottom: 1px solid var(--line); font-size: 18px; font-weight: 600; }
p { color: var(--secondary); margin: 18px 0; }
.notes { white-space: pre-line; max-height: 36vh; overflow: auto; }
.progress { display: flex; justify-content: space-between; }
progress { width: 100%; height: 6px; accent-color: var(--accent); }
footer { display: flex; justify-content: flex-end; gap: 12px; margin-top: 26px; }
.button { font-size: 13px; }
</style>
