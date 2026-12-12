# Folio

一款面向英文阅读的 Windows EPUB 桌面阅读器。技术栈为 Tauri 2、Vue 3、TypeScript、Rust 和 epub.js；后续使用 SQLite 保存阅读数据。

项目许可证为 GPL-3.0-or-later，见 [LICENSE](LICENSE)。Windows 便携发布包、GitHub 上传步骤与自动草稿 Release 流程见 [发布说明](docs/publishing.md)。

## 当前进度

已实现桌面工程、EPUB 元数据与阅读顺序解析，以及精简的书库主界面：固定封面网格、搜索、全部/在读筛选、书籍状态与分类编辑、封面收藏、直接删除、书单导出、书籍详情和深浅主题。侧栏为 logo、全部书籍、最近阅读和偏好设置，不显示滚动条。主内容不显示介绍区、继续阅读卡片、排序/布局切换或底部栏。

点击封面或书名直接进入阅读界面，显示真实 EPUB 正文，采用分页阅读，支持左右方向键和页面边缘点击翻页。普通窗口与全屏模式均固定单页，正文随窗口展开并保留适度留白，最大宽度 1800px、默认字号 20px，右下角显示当前页与全书总页数；滚轮上下翻页，带节流防止连翻。目录右侧的阅读设置可调整 16–32px 字号并自动保存。右上角沉浸按钮或 F11 进入全屏，只显示内容，Esc 先退出沉浸模式。保留阅读顺序跳转、书内相对链接与脚注、图片与本地样式、深浅主题和加载失败重试。书籍信息从卡片三点按钮打开。书单导出仅保留在偏好设置中。示例书籍没有 EPUB 原文件，需要先导入自己的书才能阅读。

首次打开显示空书库，导入自己的 EPUB 后开始阅读。旧版保存的内置示例记录会自动清理，真实导入的书籍与阅读进度保留；示例元数据仅存在于 tests 测试夹具，不参与前端构建。真实书籍封面支持常见位图格式，不支持或大于 1 MiB 的封面使用排版占位封面。书库信息暂存在当前 WebView 的 localStorage，后续迁移到 SQLite；开发地址与生产应用的存储相互独立。

已实现阅读位置自动保存：翻页或目录跳转后记录 EPUB CFI，重开书籍和重启应用后恢复到对应正文；字号或窗口变化后按正文位置重新排版。封面底部显示进度条，卡片突出显示百分比；百分比按当前整书排版页数计算，布局变化时可能略有变化，读到末页显示 100%。手动标为未读会清除位置。旧书库无需重新导入，首次阅读后开始记录；升级前没有保存过的位置无法补回。偏好设置底部仅显示当前支持的 EPUB。

划线笔记和 PDF 阅读尚未实现。页码根据实际窗口排版计算，不对应纸书页码；首次打开或调整窗口后，计算期间显示“— / —”。实际内容成功显示后会标记为“在读”。单本文件上限 128 MiB。示例进度仅用于展示 UI。实现与验证记录见 [正文渲染说明](docs/reader-rendering.md) 和 [UI 重设计记录](docs/ui-redesign.md)。

这是逐步实现的学习项目。每一阶段先明确验收目标，再实现一条完整功能链，运行验证后讲解关键代码。

划词翻译已接入：在偏好设置开启总开关，点击“添加配置”，填写 DeepSeek API Key 后自动获取模型并从列表选择。可保存多份配置，每次只选择一份使用。配置与 API Key 按用户要求保存在 exe 同级 `data/config/translation.json` 普通 JSON 文件中；关闭开关保留配置。选词只显示翻译按钮，点击后才发送选词及完整所在句子，不发送整段。

## 数据目录

桌面端以 exe 所在位置为基准（与终端当前目录无关）：

```text
Folio.exe
data.lock                 # 进程独占锁，正常退出后文件保留、锁自动释放
data/
├── config/translation.json
├── webview/              # 书库、封面、主题、字号、WebView2 缓存
├── exports/              # 桌面端导出书单
└── migration.json        # 迁移完成标记，不含 API Key
```

开发运行位于 `target/debug/data`，release 构建位于 `target/release/data`；将程序安装到 `D:\folio` 后位于 `D:\folio\data`。目录不可写时提示启动失败，不回退 AppData。浏览器预览仍由浏览器管理 localStorage 和下载，无法使用桌面端目录。

升级后的第一次启动，在创建 WebView2 之前，将 `%APPDATA%/com.folio.reader` 迁移到 `data/config`，将 `%LOCALAPPDATA%/com.folio.reader` 迁移到 `data/webview`。先复制到同级 `data.migrating`、逐文件比较内容、发布新目录、再次比较后删除旧目录；失败保留旧数据。复制中断会在下次启动重新暂存，旧目录清理中断会继续校验剩余文件。迁移前须关闭旧版 Folio。已有新目录不会被旧目录覆盖；迁移标记归属不明时停止启动。

书籍导入仍引用原始 EPUB 路径，不修改、复制或删除原书；因此移动整个应用目录并不自动搬走外部书籍。系统临时文件、WebView2 运行时和安装器、Rust/pnpm 开发缓存不属于应用数据目录。安装包尚未配置。

实现采用非思考短输出、连接复用、会话缓存、超时与取消，显示实际完整响应耗时，不保证首次云端请求固定毫秒数。配置摘要、日志与书单导出不包含密钥。尚未使用用户真实 Key 验证 DeepSeek 端到端服务和速度。

总体说明统一维护于 [架构文档](docs/architecture.md) 与 [模块文档](docs/modules.md)，翻译交互见 [UI 说明](docs/selection-translation-ui.md)。

## 开发环境

### 使用当前电脑上的 Codex 内置工具

无需单独安装 Node.js 或 pnpm，在普通 PowerShell 中执行：

```powershell
.\folio.cmd              # 默认运行 pnpm tauri dev
.\folio.cmd build        # 类型检查和前端生产构建
.\folio.cmd install      # 需要安装依赖时使用
.\folio.cmd --version    # 查看内置 pnpm 版本
```

启动器自动查找已安装的 Codex 运行时，只为本次进程及子进程添加 Node.js、pnpm 的 PATH，不修改系统或用户环境变量。启动器只对本次 PowerShell 进程设置执行策略，不更改持久执行策略。

这是复用本机已验证文件的便捷方案，依赖 Codex 内部目录结构；Codex 升级后如果结构改变，可能需要调整 `scripts/codex-pnpm.ps1`。新电脑和 CI 仍建议独立安装下列工具。

### 独立开发环境

- Rust stable，Windows 使用 MSVC 工具链。
- Microsoft C++ Build Tools（包含 Windows SDK）。
- Microsoft Edge WebView2 Runtime。
- Node.js 22.12+ 或受当前 Vite 支持的较新版本，pnpm 11.25.0。

安装要求以 [Tauri 官方文档](https://v2.tauri.app/start/prerequisites/)为准。

```powershell
pnpm install
pnpm tauri dev
```

`pnpm tauri dev` 会启动 Vite 开发服务器并打开桌面窗口。第一次编译 Rust 依赖需要较长时间。

```powershell
pnpm dev               # 浏览器预览；不具备 Rust 通信能力
pnpm build             # TypeScript 检查与前端生产构建
cargo check --workspace
cargo fmt --all --check
```

项目根目录是 Cargo workspace，Rust 应用位于 `src-tauri`。使用 `pnpm tauri dev` 启动完整应用；直接 `cargo run` 不会启动前端开发服务器。

## 目录与职责

```text
folio-reader/
├── src/
│   ├── App.vue                  Vue 页面、交互与通信状态
│   ├── main.ts                  前端入口
│   └── style.css                阅读器样式
├── src-tauri/
│   ├── src/lib.rs               Rust 命令与 Tauri 初始化
│   ├── src/main.rs              桌面程序入口
│   ├── capabilities/default.json 窗口权限
│   └── tauri.conf.json          窗口、构建和内容安全策略
├── docs/learning-path.md        分阶段目标与第一课
├── Cargo.toml                  Rust workspace
├── package.json                前端依赖与开发命令
└── vite.config.ts              前端开发服务器
```

正文已使用隔离 iframe、内容清理和 CSP 加载本地书籍资源，禁止书内脚本与远程资源请求。当前发布方式为 Windows x64 便携 ZIP，安装器及代码签名留到后续配置。
