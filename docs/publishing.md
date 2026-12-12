# GitHub 与 Windows Release

## 当前发布方式

首版采用 Windows x64 便携 ZIP，不制作安装器。解压到可写目录后运行 Folio.exe，数据保存在同级 data。二进制不需要 Node.js、pnpm 或 Rust；电脑需要 WebView2 Runtime。尚无 Windows 代码签名、自动更新、macOS/Linux/ARM64 发布包。

项目采用 GPL-3.0-or-later（见 LICENSE）。保留了 Rust epub 依赖；第三方组件仍按各自许可证提供，打包脚本收集许可文件和来源清单。对应源码 ZIP 包含构建脚本和锁文件。对外发布时应一起保留源码包、许可文件和构建说明。

## 本机生成发布包

在项目根目录的 PowerShell 中：

```powershell
.\folio.cmd tauri build --no-bundle --ci -- --locked
.\folio.cmd exec node scripts/check-release.mjs
.\folio.cmd exec powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/package-release.ps1
```

最后一条通过启动器传入 Node/pnpm PATH，适用于使用 Codex 内置工具的当前电脑。独立开发环境可以直接运行 `pwsh -File scripts/package-release.ps1`。脚本使用 Windows/.NET ZIP API，需要先安装 Rust、Node/pnpm、MSVC 和 WebView2（见 README）。

输出位于 release/：

- Folio-v0.1.0-windows-x64.zip：Folio.exe、说明、GPL 许可证、第三方许可。
- Folio-v0.1.0-source.zip：同版源码和依赖锁文件。
- SHA256SUMS.txt：两个 ZIP 的 SHA-256。
- RELEASE_NOTES.md：GitHub Release 描述。

版本来自 package.json，并检查它与 src-tauri/Cargo.toml、tauri.conf.json 一致。制作下一版本时还应更新 docs/release-notes.md，再生成发布包。

打包只复制指定 exe，绝不复制 target/release/data。源码文件来自 `git ls-files --cached --others --exclude-standard`，发布检查拒绝个人数据目录、translation.json、环境变量文件及常见密钥格式。该检查不是完整的密钥审计，第一次提交前仍应检查 Git 暂存清单。

## 上传代码（准备完成后由用户执行）

在 GitHub 新建空仓库，不自动创建 README/许可证。将下面的 OWNER/REPO 替换为自己的地址：

```powershell
git add .
git diff --cached --stat
git commit -m "Initial Folio reader release"
git branch -M main
git remote add origin https://github.com/OWNER/REPO.git
git push -u origin main
```

本轮只准备文件，不执行提交、创建远程仓库或推送。仓库公开/私有、名称和账号由用户决定。

## 自动构建及草稿 Release

`.github/workflows/windows-release.yml` 在主分支推送、PR、手动触发时执行版本/源码检查、Rust 格式和测试、前端构建、Chrome UI 测试、Windows release 构建和打包，上传工作流 Artifact。需要在 GitHub 仓库启用 Actions。

推送匹配版本的标签后，另一个只拥有 contents:write 的发布 job 下载已通过检查的产物并建立 **草稿 Release**：

```powershell
git tag -a v0.1.0 -m "Folio v0.1.0"
git push origin v0.1.0
```

不需要添加个人 PAT，使用 GitHub 内置的 GITHUB_TOKEN。标签必须与应用版本一致；不会覆盖已经公开的同名 Release。工作流成功后，用户在 GitHub 检查说明与附件，再点击 Publish release。发布流程实际在 GitHub 上运行的结果，要等首次上传后才能验证。

## 升级和验证

退出旧程序后备份 data，解压新版本并只替换程序和发布说明，保留原 data。不要把个人 data 与下载 ZIP 混合后重新分享。EPUB 当前引用原文件路径，移动应用不等于搬走原书。

本地检查应从 ZIP 解压后的 Folio.exe 启动，验证不连接开发服务器、数据创建在同级目录、导入/阅读、进度重开、字号、主题、配置保存。未签名程序在其他 Windows 电脑上的系统提示、新电脑 WebView2 安装流程及 GitHub 托管 Runner 尚不能仅凭本机验证保证。
