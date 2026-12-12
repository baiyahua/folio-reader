<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from "vue";
import { invoke, isTauri } from "@tauri-apps/api/core";
import Icon from "./Icon.vue";
import { acceptSettings, loadTranslationSettings, setTranslationEnabled, translation, type ModelDiscovery, type TranslationModel, type TranslationSettings } from "../translation";

const emit = defineEmits<{ editing: [open: boolean] }>();
const editorOpen = ref(false);
const dialog = ref<HTMLElement>();
const addButton = ref<HTMLButtonElement>();
const keyInput = ref<HTMLInputElement>();
const provider = ref("deepseek");
const apiKey = ref("");
const model = ref("");
const models = ref<TranslationModel[]>([]);
const modelState = ref<"idle" | "waiting" | "loading" | "success" | "error">("idle");
const modelError = ref("");
const saveError = ref("");
const message = ref("");
const actionError = ref("");
const busy = ref(false);
const saving = ref(false);
const openingKeyPage = ref(false);
const keyPageError = ref("");
const keyPageUrl = computed(() => provider.value === "deepseek" ? "https://platform.deepseek.com/api_keys" : null);
let timer: ReturnType<typeof setTimeout> | undefined;
let generation = 0;
let requestId: string | null = null;
let discoveryId: string | null = null;
let disposed = false;
const canSave = computed(() => modelState.value === "success" && Boolean(discoveryId) && models.value.some(m => m.id === model.value) && Boolean(apiKey.value.trim()) && !saving.value);

async function openKeyPage(event: MouseEvent) {
  if (saving.value || openingKeyPage.value) { event.preventDefault(); return; }
  if (!isTauri()) return;
  event.preventDefault();
  openingKeyPage.value = true; keyPageError.value = "";
  try { await invoke("open_translation_key_page", { provider: provider.value }); }
  catch (error) { if (!disposed) keyPageError.value = String(error); }
  finally { if (!disposed) openingKeyPage.value = false; }
}

function cancelModels() {
  clearTimeout(timer); generation++;
  for (const id of new Set([requestId, discoveryId])) if (id) void invoke("cancel_translation", { requestId: id }).catch(() => {});
  requestId = null; discoveryId = null;
}
async function fetchModels() {
  if (!editorOpen.value || saving.value || !apiKey.value.trim()) return;
  cancelModels();
  models.value = []; model.value = ""; modelError.value = ""; saveError.value = "";
  modelState.value = "loading";
  const run = generation;
  const id = crypto.randomUUID(); requestId = id;
  try {
    const result = await invoke<ModelDiscovery>("list_translation_models", { requestId: id, provider: provider.value, apiKey: apiKey.value.trim() });
    if (disposed || run !== generation || !editorOpen.value) { void invoke("cancel_translation", { requestId: id }).catch(() => {}); return; }
    if (!result.models.length) throw new Error("该账户暂无可用模型。");
    models.value = result.models; discoveryId = result.discovery_id; modelState.value = "success";
  } catch (error) {
    if (!disposed && run === generation && editorOpen.value) { modelState.value = "error"; modelError.value = String(error); }
  } finally { if (requestId === id) requestId = null; }
}
watch([apiKey, provider], () => {
  cancelModels(); models.value = []; model.value = ""; modelError.value = ""; saveError.value = "";
  modelState.value = apiKey.value.trim() ? "waiting" : "idle";
  if (editorOpen.value && apiKey.value.trim()) timer = setTimeout(() => void fetchModels(), 600);
});
function blurKey() { if (modelState.value === "waiting") void fetchModels(); }
async function openEditor() {
  if (!isTauri()) { actionError.value = "请在桌面应用中添加翻译配置。"; return; }
  message.value = ""; actionError.value = ""; apiKey.value = ""; provider.value = "deepseek";
  keyPageError.value = "";
  editorOpen.value = true; emit("editing", true);
  await nextTick(); keyInput.value?.focus();
}
async function closeEditor() {
  if (saving.value) return;
  cancelModels(); editorOpen.value = false; apiKey.value = ""; models.value = []; model.value = ""; saveError.value = "";
  emit("editing", false); await nextTick(); addButton.value?.focus();
}
async function save() {
  if (!canSave.value) return;
  saving.value = true; saveError.value = "";
  try {
    const settings = await invoke<TranslationSettings>("add_translation_profile", { provider: provider.value, apiKey: apiKey.value.trim(), model: model.value, discoveryId });
    if (!disposed) { acceptSettings(settings); saving.value = false; await closeEditor(); message.value = "翻译配置已保存。"; }
  } catch (error) { if (!disposed) saveError.value = String(error); }
  finally { if (!disposed) saving.value = false; }
}
async function toggle(event: Event) {
  const input = event.target as HTMLInputElement;
  busy.value = true; actionError.value = ""; message.value = "";
  try { await setTranslationEnabled(input.checked); }
  catch (error) { actionError.value = String(error); }
  finally { input.checked = translation.enabled; busy.value = false; }
}
async function selectProfile(id: string) {
  if (id === translation.activeId || busy.value) return;
  busy.value = true; actionError.value = ""; message.value = "";
  try { acceptSettings(await invoke<TranslationSettings>("select_translation_profile", { profileId: id })); }
  catch (error) { actionError.value = String(error); }
  finally { busy.value = false; }
}
function onKey(event: KeyboardEvent) {
  if (!editorOpen.value) return;
  if (event.key === "Escape") { event.preventDefault(); event.stopImmediatePropagation(); void closeEditor(); }
  if (event.key === "Tab") {
    event.stopImmediatePropagation();
    const items = [...(dialog.value?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), a[href]:not([tabindex="-1"])') ?? [])];
    const first = items[0], last = items.at(-1);
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  }
}
onMounted(() => { void loadTranslationSettings(); document.addEventListener("keydown", onKey, true); });
onUnmounted(() => { disposed = true; cancelModels(); apiKey.value = ""; document.removeEventListener("keydown", onKey, true); emit("editing", false); });
</script>

<template>
  <section class="translation-settings" aria-label="划词翻译设置">
    <div class="translation-toggle-row"><label for="translation-enabled">划词翻译</label>
      <input id="translation-enabled" type="checkbox" role="switch" :checked="translation.enabled" :disabled="busy || !translation.loaded" aria-label="启用划词翻译" @change="toggle" />
    </div>
    <p class="setting-help">{{ translation.enabled ? '选词后点击“翻译”，只发送选词及所在句子。' : '开启后可选择或添加翻译配置。' }}</p>
    <p v-if="translation.error" class="translation-error" role="alert">{{ translation.error }} <button @click="loadTranslationSettings(true)">重试</button></p>
    <p v-if="translation.notice" class="translation-caption" role="status">{{ translation.notice }}</p>
    <template v-if="translation.enabled">
      <div class="translation-profiles-heading"><span>翻译配置</span><button ref="addButton" class="button button-secondary" :disabled="busy" @click="openEditor"><Icon name="plus" :size="14" />添加配置</button></div>
      <div v-if="!translation.profiles.length" class="translation-empty"><p>尚未添加翻译配置</p><span>添加提供商、API Key 和模型后即可使用。</span></div>
      <div v-else class="translation-profiles" role="radiogroup" aria-label="当前翻译配置" :aria-busy="busy">
        <label v-for="profile in translation.profiles" :key="profile.id" class="translation-profile" :class="{ selected: translation.activeId === profile.id }">
          <input type="radio" name="translation-profile" :value="profile.id" :checked="translation.activeId === profile.id" :disabled="busy" :aria-label="`使用 DeepSeek 配置 ${profile.number}`" @change="selectProfile(profile.id)" />
          <span class="translation-profile-content"><strong>DeepSeek · 配置 {{ profile.number }}</strong><span>{{ profile.model }}</span><small>API Key 已保存</small></span>
          <span v-if="translation.activeId === profile.id" class="translation-active">使用中</span>
        </label>
      </div>
      <p v-if="translation.profiles.length" class="translation-caption">可保存多份配置，每次仅使用选中的一份。</p>
    </template>
    <p v-if="actionError" class="translation-error" role="alert">{{ actionError }}</p>
    <p v-if="message" class="translation-caption" role="status">{{ message }}</p>
  </section>
  <Teleport to="body">
    <div v-if="editorOpen" class="translation-editor-overlay" @click.self="closeEditor">
      <section ref="dialog" class="translation-editor" role="dialog" aria-modal="true" aria-labelledby="translation-editor-title" tabindex="-1">
        <div class="translation-editor-heading"><h2 id="translation-editor-title">添加翻译配置</h2><button class="icon-button" aria-label="关闭添加配置" :disabled="saving" @click="closeEditor"><Icon name="close" :size="18" /></button></div>
        <p class="setting-help">选择服务并填写 API Key，模型将自动获取。</p>
        <form class="translation-fields" @submit.prevent="save">
          <label>模型提供商<select v-model="provider" aria-label="模型提供商" :disabled="saving"><option value="deepseek">DeepSeek</option></select></label>
          <div class="translation-key-field">
            <div class="translation-key-label"><label for="translation-api-key">API Key</label><a v-if="keyPageUrl" :href="keyPageUrl" target="_blank" rel="noopener noreferrer" class="translation-key-link" :aria-disabled="saving || openingKeyPage" :tabindex="saving ? -1 : undefined" @click="openKeyPage">获取 API Key</a></div>
            <input id="translation-api-key" ref="keyInput" v-model="apiKey" type="password" placeholder="填写你的 API Key" autocomplete="off" spellcheck="false" :disabled="saving" @blur="blurKey" />
            <p v-if="keyPageError" class="translation-error" role="alert">{{ keyPageError }}</p>
          </div>
          <label>模型<select v-model="model" aria-label="模型" :disabled="modelState !== 'success' || saving" :aria-busy="modelState === 'loading'">
            <option value="" disabled>{{ modelState === 'loading' ? '正在获取可用模型…' : modelState === 'idle' ? '填写 API Key 后自动获取模型' : '请选择模型' }}</option>
            <option v-for="item in models" :key="item.id" :value="item.id">{{ item.id }}</option>
          </select></label>
          <div class="translation-model-status">
            <p v-if="modelState === 'loading'" class="translation-caption" role="status">正在获取可用模型…</p>
            <p v-else-if="modelState === 'success'" class="translation-caption" role="status">已获取 {{ models.length }} 个可用模型</p>
            <p v-if="modelError" class="translation-error" role="alert">{{ modelError }}</p>
            <button v-if="modelState === 'error' || modelState === 'success'" type="button" class="translation-refresh" :disabled="saving" @click="fetchModels">重新获取</button>
          </div>
          <p class="translation-caption">配置和 API Key 保存在本机 JSON 文件中。此处仅获取模型列表。</p>
          <p v-if="saveError" class="translation-error" role="alert">{{ saveError }}</p>
          <div class="translation-editor-actions"><button type="button" class="button button-secondary" :disabled="saving" @click="closeEditor">取消</button><button type="submit" class="button button-primary" :disabled="!canSave">{{ saving ? '保存中…' : '保存配置' }}</button></div>
        </form>
      </section>
    </div>
  </Teleport>
</template>
