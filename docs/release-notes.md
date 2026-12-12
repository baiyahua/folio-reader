# Folio v0.1.0

首个 Windows x64 便携预览版。

首次启动为空书库，需要自行导入 EPUB；升级会清理旧版内置示例，保留真实书籍和进度。

- 本地 EPUB 书库、封面、搜索、最近阅读及在读筛选。
- 单页分页、滚轮和方向键翻页、目录跳转、字号调整、深浅主题与沉浸全屏。
- 自动保存阅读位置，重启后继续；封面进度条与阅读百分比。
- DeepSeek 多配置划词翻译，点击翻译按钮后才发送选词及所在句子。
- 配置、书库和缓存保存在 exe 同级 data 目录；书单导出位于 data/exports。

下载 `Folio-v0.1.0-windows-x64.zip`，解压到可写目录（例如 `D:\folio`），运行 `Folio.exe`。不要在压缩包内直接运行。需要 Windows 10/11 x64 和 Microsoft Edge WebView2 Runtime；不需要 Rust、Node.js 或 pnpm。WebView2 下载：https://developer.microsoft.com/microsoft-edge/webview2/

API Key 以明文保存在 `data/config/translation.json`，请勿将个人 data 目录上传或分享。EPUB 原文件仍保留在导入位置，备份书单不包含原书。升级前先退出程序，保留原 data 目录，只替换程序文件；移动应用时也请保留 data，并保证外部书籍路径仍有效。

当前不支持 PDF、DRM、划线笔记和自动更新。阅读百分比由屏幕排版页数计算，字号及窗口变化时可能略有变化。尚未进行大规模真实出版物兼容性测试；未提供有效 Key 时没有验证真实 DeepSeek 速度。程序尚未购买 Windows 代码签名证书。

源代码以 GPL-3.0-or-later 提供，同版源码包为 `Folio-v0.1.0-source.zip`，包含构建说明及依赖锁文件。第三方组件保留各自许可证，详见包内 THIRD_PARTY_NOTICES.txt 与 licenses 目录。
