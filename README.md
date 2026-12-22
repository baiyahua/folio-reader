# Folio

一款面向英文阅读的 Windows EPUB 桌面阅读器。技术栈为 Tauri 2、Vue 3、TypeScript、Rust 和 epub.js；后续使用 SQLite 保存阅读数据。

项目许可证为 GPL-3.0-or-later，见 [LICENSE](LICENSE)。Windows 便携版使用说明见 [发布说明](RELEASE_NOTES.md)。

## 便携版升级

从 v0.2.0 开始，Windows x64 便携版 Folio.exe 启动时及之后每 6 小时检查一次 GitHub Releases。检查只获取版本信息，不上传书库和配置。离线时正常阅读。正式版忽略预览版，带预发布版本号或当前 GitHub Release 标记为预览的版本也会收到预览更新。开发环境及网页预览不执行升级。

发现新版本后，在偏好设置上方点击「升级」，查看说明并下载。可以取消或后台下载。下载结果只保留在内存中，退出后需重新下载。确认重启后，独立进程等待程序退出，再次校验签名，在相同目录替换 Folio.exe、LICENSE、README.txt、THIRD_PARTY_NOTICES.txt 和 licenses。请勿把个人文件放在这些程序路径中。新程序启动失败时尝试恢复备份。升级中请勿断电或移动目录，异常中断后可重新解压官方包并保留 data。

v0.1.0 首次升级需先关闭 Folio，解压新包，用其中 Folio 文件夹内的程序文件更新原目录，保留 data 和外部 EPUB 路径。不要把新版本放到嵌套的 Folio 子目录。

### 发布维护

1. 首次建立独立发行渠道时运行 `node scripts/sign-update.mjs init` 生成 Ed25519 密钥对。此项目已经有公钥，后续版本必须沿用配套私钥。只提交 `src-tauri/update-public.hex`。将 `artifacts/signing/folio.private-key` 安全备份到仓库外，避免清理构建文件时丢失。严禁公开、提交或打包私钥。
2. 在仓库 Settings → Secrets and variables → Actions 中添加名为 `FOLIO_UPDATE_PRIVATE_KEY` 的 Repository secret，值为私钥文件的完整单行内容。仅允许可信维护者推送发布标签。签名覆盖 ZIP 文件名、换行符及原始 ZIP 字节，绑定版本和平台。此签名与 Windows 代码签名相互独立。
3. 同步更新 package.json、src-tauri/Cargo.toml、src-tauri/tauri.conf.json 版本和 Cargo.lock，编写 RELEASE_NOTES.md。推送匹配的 vX.Y.Z 标签，Actions 会构建并签名，私钥缺失或不匹配时阻止发布。确认草稿内有 Windows ZIP、对应的 .zip.sig、源码和校验和后再发布。客户端从最近 100 条发布记录中选择较新的已配对版本。
4. 本地验证可依次运行 `.\folio.cmd tauri build --no-bundle --ci -- --locked`、`.\scripts\package-release.ps1` 和 `node scripts/sign-update.mjs local`。保持 ZIP 和 .sig 成对，重新打包须重新签名。

## 当前进度

导入和打开 EPUB 时都会检查阅读顺序、正文文件、解压完整性和章节内容。批量导入时，损坏的文件会被跳过，提示中会列出文件名和原因。已在书库中的原文件损坏时，保留书库记录和阅读进度。将正常的同一版本 EPUB 放回原路径后可点击「重新加载」。

正文校验支持 UTF-8 的 HTML 和 XHTML。单个正文文件解压后上限为 32 MiB，阅读顺序中所有正文文件解压后合计上限为 256 MiB。校验会拒绝空白正文条目，不保证所有图片、样式或文字编码都能正确显示。

已实现桌面工程、EPUB 元数据与阅读顺序解析，以及精简的书库主界面：固定封面网格、搜索、全部/在读筛选、书籍状态与分类编辑、删除确认、书单导出、书籍详情和深浅主题。侧栏为 logo、全部书籍、最近阅读和偏好设置，不显示滚动条。主内容不显示介绍区、继续阅读卡片、排序/布局切换或底部栏。

点击封面或书名直接进入阅读界面，显示真实 EPUB 正文，采用分页阅读，支持左右方向键和页面边缘点击翻页。普通窗口与全屏模式均固定单页，正文随窗口展开并保留适度留白，最大宽度 1800px、默认字号 20px，右下角显示当前页与全书总页数；滚轮上下翻页，带节流防止连翻。目录右侧的阅读设置可调整 16–32px 字号并自动保存。右上角沉浸按钮或 F11 进入全屏，只显示内容，Esc 先退出沉浸模式。目录支持分级展开、章节跳转和当前章节高亮。英文正文优先使用 Cambria，支持纸白和柔和深色主题。支持书内相对链接与脚注、图片与本地样式和加载失败重试。书籍信息从卡片三点按钮打开。书单导出仅保留在偏好设置中。示例书籍没有 EPUB 原文件，需要先导入自己的书才能阅读。

首次打开显示空书库，导入自己的 EPUB 后开始阅读。旧版保存的内置示例记录会自动清理，真实导入的书籍与阅读进度保留；示例元数据仅存在于 tests 测试夹具，不参与前端构建。真实书籍封面支持常见位图格式，不支持或大于 1 MiB 的封面使用排版占位封面。书库信息暂存在当前 WebView 的 localStorage，后续迁移到 SQLite；开发地址与生产应用的存储相互独立。

已实现阅读位置自动保存：翻页或目录跳转后记录 EPUB CFI，重开书籍和重启应用后恢复到对应正文；字号或窗口变化后按正文位置重新排版。卡片底部左侧显示 EPUB，右侧显示阅读状态和在读百分比。悬停封面后点击右下角的删除按钮，或在书籍详情中选择删除。确认后才会移除书库记录和阅读进度，EPUB 原文件保留。百分比按当前整书排版页数计算，布局变化时可能略有变化，读到末页显示 100%。手动标为未读会清除位置。旧书库无需重新导入，首次阅读后开始记录；升级前没有保存过的位置无法补回。偏好设置底部仅显示当前支持的 EPUB。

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
