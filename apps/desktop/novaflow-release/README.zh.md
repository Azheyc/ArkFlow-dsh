# ArkFlow 桌面发布

[English](README.md) | 中文

本目录只存放公开打包配置。应用标识选择 ArkFlow 品牌、经镜像访问的 GitHub 更新源，并排除上游强制更新策略。禁止将签名凭据放在此处。构建需要 Windows C++ Build Tools 与 Windows SDK。

## 构建

打包前运行 `node --import tsx apps/desktop/scripts/check-novaflow-plugin-versions.ts --refresh`，提交普通预装插件的版本和锁文件。macOS 和 Windows 构建均重新核对 npm `latest`。插件市场、DSH-IM、DS Bot、dsh-auto-memory、billion-context 和自媒体工作台保留 ArkFlow 修改。逐项评估上游功能、冲突和测试范围，向维护人申请同意后再合并。ArkFlow 自有插件随本仓库维护。

模型排行榜 `dsh-model-rank` 通过 GitHub 提交固定版本，随预装资源离线安装。升级时一起核对提交、补丁和锁文件。

在仓库根目录用固定版本 pnpm 构建，传入新的递增版本。以下是 Windows x64 命令。

```powershell
$version = Read-Host 'New, approved version; never reuse a published version'
$env:DSH_PACKAGING_PRESET = 'test'
$env:DSH_PACKAGING_CONFIG_DIR = (Resolve-Path apps/desktop/novaflow-release).Path
node node_modules/pnpm/bin/pnpm.mjs --filter @deepseek-ai/dsh-desktop exec tsx scripts/package-target.ts win-x64 --unsigned --build-version $version
```

macOS Apple Silicon 在 macOS 上执行以下命令，`$version` 为同一个发行版本。

```sh
DSH_PACKAGING_PRESET=test DSH_PACKAGING_CONFIG_DIR="$PWD/apps/desktop/novaflow-release" NODE_USE_ENV_PROXY=1 node node_modules/pnpm/bin/pnpm.mjs --filter @deepseek-ai/dsh-desktop exec tsx scripts/package-target.ts mac-arm64 --unsigned --build-version "$version"
```

test 预设将发布配置与上游测试策略服务隔离。ArkFlow 安装包文件名使用版本、平台和架构，签名状态由构建和发布记录注明。Windows 可能显示未知发布者。签名使用 ArkFlow 自己的证书并沿用现有签名流程。

临时签名的 DMG 在 Finder 中显示安装向导，引导将 `ArkFlow.app` 拖入「应用程序」。若 macOS 提示应用已损坏，双击镜像中的 `Fix Damaged App.command`。该工具复用 GitHub Stars Manager 的修复脚本，修复对象为 ArkFlow。它清除应用的隔离标记和扩展属性，严格签名校验失败时才重新做临时签名。若修复工具本身也被拦截，在「隐私与安全性」中点「仍要打开」。向导背景的普通和 Retina 图层由 `dmg/render-guide.py` 在 macOS 上通过 Pillow 和 `tiffutil` 生成。

公开制品使用 ArkFlow 前缀。Windows 沿用原可执行文件名和安装目录。两端沿用原应用 ID、数据路径、包 ID 和授权协议。新版本使用 `Azheyc/ArkFlow-dsh` 仓库，旧客户端通过 GitHub 原仓库名的跳转继续更新。两份 Mac 清单都列出字节一致的旧 DMG 别名，其 URL 必须保留 `Azheyc/NovaFlow-dsh`，供已发布的客户端精确匹配。两个 DMG 条目均带大小和 SHA-512 校验值。

图标母版位于 `resources/novaflow/app-icon.svg`。运行 `node --import tsx apps/desktop/scripts/render-novaflow-brand.ts` 可重新生成系统和客户端素材。Dock、应用图标、开屏、插件、favicon 和安装器共用连续圆角底板。托盘和动画使用透明舟形。Apple touch 和可遮罩网页图标保留满幅底色，由系统裁切。更换素材后，用 `dmg/render-guide.py` 更新 Finder 安装向导。

## 发布

Windows 与 Mac 共用客户端更新弹窗。简短说明随下载和安装步骤切换，日志在一页能放下时完整显示，超出当前窗口的阅读区域才出现翻页按钮。

使用临时签名的 macOS 客户端在更新弹窗从镜像下载 DMG 并显示进度。大小与 SHA-512 校验通过后，点击「打开安装包」，退出 ArkFlow，将新版拖入「应用程序」替换。旧客户端仍可能打开发布页。Windows 沿用原安装流程。

在仓库根目录分别为两个平台运行 `node apps/desktop/scripts/prepare-novaflow-release.mjs <产物目录> <版本> <更新日志文件>`。两个平台的清单和 GitHub Release 正文共用一份面向用户的更新日志。稳定版和预览版清单包含对应版本的日志与按版本固定的镜像下载地址。Mac 清单中 ZIP 排在首位，供正式签名客户端更新。用两个平台产物的摘要合并生成一份 `SHA256SUMS`。

保留现有版本比较、下载进度、NSIS 安装与重启行为。镜像需支持 HTTPS Release 资产与差分下载的字节范围请求；上游更新器仍保留完整下载回退。不会回退至 DeepSeek 更新源。保留旧 Release 资产可访问。

## 发布检查清单

1. 确认新版本号和源码提交，运行相关测试及完整构建。保持工作树干净，使产物可追溯。
2. 在各自的平台构建 `win-x64` 和 `mac-arm64`。两端都等打包命令成功退出，包内运行时检查通过，再收集产物。Windows 打包脚本与 `start-novaflow.ps1` 共享运行时目录，依次执行。macOS 校验 DMG 和 ZIP 完整性。
3. 对每个平台的 `apps/desktop/.desktop-build/targets/<目标>/unsigned-artifacts` 目录生成更新元数据。校验版本、安装包名、安装包 SHA-512 和按版本固定的 URL。
4. 将目标源码推送到 novaflow remote。创建指向确切提交的 GitHub 草稿 Release。上传 EXE、DMG、ZIP、生成的 blockmap、四份频道文件和合并的 `SHA256SUMS`。
5. 比较 GitHub 资产摘要与本地哈希，再发布为 Latest。核对镜像元数据、完整安装包 SHA-256 和 blockmap 字节。由于更新源使用 releases/latest/download，只标记为 GitHub prerelease 不会成为普通 latest 更新源。
6. 记录版本、提交、检查与限制。分发文件的校验记录和真实版本间升级结果分别记录。

## 数据与已知限制

不得删除现有 review 配置来测试。首次安装使用独立 home 与 Electron user-data 目录。当前未签名安装包无法通过 Windows 签名证书确认发布者身份。HTTPS 与更新文件哈希检查传输和内容一致性，不能代替代码签名。镜像不可用时应报告更新检查失败，不能当作没有新版本。
