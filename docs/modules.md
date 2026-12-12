# Folio 模块说明

依据 `architecture.md`，后续模块继续补充到本文件。

| 模块 | 职责 |
| --- | --- |
| `src/App.vue`、`src/library.ts` | 书库、导入、偏好设置、覆盖层焦点管理 |
| `tests/fixtures/sample-books.ts`、`tests/ui/first-run.spec.ts` | 只用于测试的示例元数据；正式版空书库和升级清理示例的回归 |
| `src/components/ReaderShell.vue` | EPUB 生命周期、分页、字号、主题、沉浸和选词 |
| `src/reader-content.ts`、`src/reader-pagination.ts` | 正文清理、样式、实际页数测量 |
| `src/reader-progress.ts` | 阅读位置校验、整书页码与进度换算；ReaderShell 提交位置事件，App 持久化并展示进度 |
| `src/translation.ts` | 翻译设置摘要、Tauri 类型与单句提取 |
| `src/components/TranslationSettings.vue` | 总开关、多配置单选列表、添加弹窗、模型获取、获取 API Key 链接 |
| `src/components/TranslationPopover.vue` | 手动触发、加载、结果、错误、取消和复制 |
| `src-tauri/src/lib.rs` | EPUB 命令、Tauri 初始化和命令注册 |
| `src-tauri/src/storage.rs` | exe 同级目录、独占锁、旧 AppData 分阶段迁移及校验后清理、桌面导出 |
| `src-tauri/src/translation.rs` | 普通 JSON 配置、模型发现、活动配置、HTTP、缓存与取消、官方密钥页面白名单跳转 |
| `tests/ui/translation.spec.ts` | 多配置流程、模型加载竞态、单句、取消和阅读浮层回归 |
| `scripts/verify-native-storage.mjs` | 隔离的原生存储验证：JSON 读写、WebView2 localStorage 重载持久化及 exe 同级导出 |
| `scripts/verify-native-progress.mjs`、`tests/ui/reader.spec.ts` | 阅读位置、百分比、字号改变、末页和旧记录兼容；原生程序两阶段重启验证 |
| `scripts/check-release.mjs`、`scripts/collect-release-licenses.mjs`、`scripts/package-release.ps1` | 发布版本及源码检查、第三方许可清单、Windows ZIP/源码 ZIP/SHA-256 |
| `.github/workflows/windows-release.yml` | GitHub 托管检查、构建产物及标签触发的草稿 Release |

连接设置集中在偏好设置，阅读设置不重复放翻译开关。添加弹窗独立处理 Esc、取消、焦点恢复和未保存的密钥输入。
