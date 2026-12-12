# EPUB 正文渲染：实现与验证

## 当前行为

导入一本本地、无 DRM 的流式 EPUB，点击封面或书名即可显示真实正文。默认从首个主要阅读条目开始，普通窗口与全屏模式均固定单页。正文随窗口展开并保留适度页边距，最大宽度为 1800px，默认字号 20px、行高 1.85。左右方向键、PageUp/PageDown、鼠标滚轮或页面边缘点击都可翻页。滚轮向下翻下一页，向上翻上一页；小幅触控板事件累加，450ms 节流防止快速连翻，正文仍不连续滚动。右上角阅读顺序可切换章节资源。书内相对链接与同节脚注可以跳转，外部链接暂不打开。样式、字体和图片由 epub.js 从压缩包中加载，不要求将 EPUB 解压到磁盘。

阅读顺序右侧新增齿轮按钮，展开独立的阅读设置面板。当前提供 16–32px 的字号滑块、增减按钮与恢复默认，面板可继续添加其他选项。字号保存到 `folio.reader.settings.v1`，重开应用或切换书籍继续使用；调整字号时以当前 CFI 重新显示正文，并重新计算全书页数。Esc 先关闭设置，点击正文或面板外也会收起；设置面板内操作不会触发翻页。

顶部不显示书名、作者或书籍信息入口。底部没有栏位和分割线，只有右下角的当前页 / 总页数。沉浸按钮或 F11 进入真正全屏，隐藏工具栏、目录和页码，只显示内容；Esc 先退出沉浸，再按一次关闭阅读界面。Tauri 使用窗口 API，浏览器使用 Fullscreen API。

深浅主题同步作用于正文。加载时有等待状态，失败后可以重试；关闭阅读器后，未完成的异步读取不会重新挂载正文。

## 数据怎样到达屏幕

```text
App.vue：点击封面 → ReaderShell.vue
  → invoke<ArrayBuffer>("read_epub_file", { path })
  → Rust 后台线程打开文件并读取二进制
  → tauri::ipc::Response 返回原始字节
  → epub.js 打开 EPUB，替换图片、CSS、字体为本地 blob URL
  → serialize hook 使用 DOMPurify 清理正文并加入文档 CSP
  → sandbox iframe 排版显示正文
```

- `src-tauri/src/lib.rs`：`read_epub_bytes` 校验扩展名、文件类型、128 MiB 上限和 ZIP 签名；`read_epub_file` 提供二进制命令。读取上限在读取过程中再次执行，不只依赖事前文件大小。
- `src/components/ReaderShell.vue`：负责加载生命周期、epub.js 实例、条目切换、主题、错误/重试、iframe 内链接与键盘事件，以及实例销毁。
- `src/reader-content.ts`：正文清理、书内 CSP 和阅读样式。
- `src/reader-pagination.ts`：分页配置及全书页数测量。创建相同尺寸、相同样式的隐藏排版实例，逐节等待字体与图片解码后取得实际分栏页数并累加。窗口尺寸改变后重新测量，旧测量取消；测量期间显示“— / —”，不虚构总页数。这些是屏幕排版页码，不是纸书页码。
- `src-tauri/tauri.conf.json`：仅为本地正文资源开放 blob/data 样式、图片和字体，以及隔离 iframe。

epub.js 动态加载，进入真实书籍前不加载排版库。窗口变化时按当前 CFI 重新排版。每次主阅读实例 relocated 后提交 CFI 和章节索引，App 立即写入现有书库记录；隐藏测量实例不提交阅读位置。整书页数可用后同步更新百分比。重开先排版对应章节，等待首次布局稳定再显示 CFI，防止首次 iframe 尺寸变化覆盖恢复位置；加载中的临时位置不写入。正文成功显示后，未读书籍才会标记为在读。

新增可选 `readingPosition` 字段兼容旧书库；无效字段只清除位置，不丢弃整本书。没有位置时从首个主要章节打开。未到末页最多 99%，末页 100%，向前翻回去恢复在读；手动改为未读清除位置。封面底部使用语义 progressbar，文字突出显示百分比。位置随 localStorage 一起保存在桌面 exe 同级 `data/webview` 中；API Key 不在这里保存。

## 内容隔离

使用 [epub.js 的禁用脚本模式](https://github.com/futurepress/epub.js#scripted-content)，iframe sandbox 只有 `allow-same-origin`，没有 `allow-scripts`、表单或弹窗权限。宿主因此能处理选择、主题和链接，但书内脚本不能运行。

正文在创建 iframe 前经 [DOMPurify](https://github.com/cure53/DOMPurify) 清理，移除脚本、事件属性、嵌套 iframe、表单与刷新元数据；书内独立 CSP 进一步禁止脚本、连接、嵌套框架、对象及表单提交，仅允许本地 blob/data 的排版资源。书籍内容不会直接插入应用 DOM。

## 已验证

最新阅读进度验证：前端类型检查及构建通过；33 项界面测试通过，包含章节内位置、目录跳转、刷新、字号变化、末页恢复、未读重置及旧字段兼容。真实 Tauri/WebView2 验证关闭并重新启动隔离程序后恢复到同一页，记录见 `artifacts/native-progress-verification.json`，截图为 `artifacts/ui/folio-native-reading-progress.png`、`folio-native-preferences-format.png`。以下为此前正文阶段的历史验证记录。

- `pnpm build`：TypeScript 与生产构建通过。
- `cargo test --workspace`：3 项测试通过。
- `pnpm test:ui`：21 项 Chrome 测试通过。7 项正文测试覆盖真实 EPUB、页内/跨节翻页、尺寸和字号变化后页数重排、滚轮正反翻页与突发事件节流、方向光标、iframe 方向键、全屏退出、字号上下限与保存恢复。
- 真实 Tauri/WebView2 独立窗口：直接调用 Rust 命令读取原创 EPUB，验证返回值为 ArrayBuffer，正文、书内 CSS、图片、深浅主题、章节切换与脚注均通过；测试书中的脚本和 onload 事件未执行。
- 真实 Tauri 原生全屏进入/退出、键盘分页、全书页数与脚注通过；检查原生截图后修复正文 body 的隐式横向滚动条，保证外层视口裁切而非正文自行滚动。
- 在真实 Tauri/WebView2 窗口中再次验证了滚轮翻页、设置面板字号调整、恢复默认与原生全屏，截图包括 `artifacts/ui/folio-native-reading-settings.png`。

原创测试 EPUB 位于 `tests/fixtures/folio-test.epub`，包含两节正文、外部 CSS、SVG 图片、跨节链接、脚注和隔离测试标签。可使用 `scripts/create-test-epub.ps1` 重建。

浏览器截图：`artifacts/ui/folio-reading-{light,dark,mobile,immersive}.png`。真实桌面截图：`artifacts/ui/folio-native-reading.png`、`folio-native-reading-dark.png`、`folio-native-reading-immersive.png`。真实桌面验证记录：`artifacts/native-reader-verification.json`。

## 下一步边界

仍需后续实现行距/宽度设置、划线笔记，以及更多真实出版物的兼容性测试。超大书籍的全书测量耗时尚未压测。固定版式、DRM、视频/交互脚本和 PDF 不在本次支持范围。Windows 原生文件选择框的导入全流程尚未自动操作，本次真实桌面验证使用项目自建 EPUB 的明确路径。划词翻译实现见总体架构与模块文档。
