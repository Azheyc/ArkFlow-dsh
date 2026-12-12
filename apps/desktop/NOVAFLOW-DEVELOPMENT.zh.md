# ArkFlow 开发文档

[English](NOVAFLOW-DEVELOPMENT.md) | 中文

本文列出 ArkFlow 定制功能对应的源码与验证入口。客户端基于官方 [`dsh-v0.2.2-rc.5`](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.2.2-rc.5)，源码位于独立的 deepseek-harness 仓库。开始前阅读 [`AGENTS.md`](../../AGENTS.md)。

## 品牌与升级兼容

桌面图标使用黑底白舟。修改图形时，从[矢量母版](resources/novaflow/app-icon.svg)取帆和船体，由[品牌生成脚本](scripts/render-novaflow-brand.ts)套用连续圆角底板。核对侧栏、首页、Finder、Dock 及 Windows 安装图标，浅色背景下四角应透明。

macOS 应用包为 `ArkFlow.app`。从 `NovaFlow.app` 升级时，先退出并重命名旧应用，再用 Finder 替换。两个版本使用相同的应用标识 `vip.ycnovaflow.desktop` 和用户数据目录。Windows 使用 `NovaFlow.exe`。发布时为旧版 macOS 更新器提供与 ArkFlow 主文件字节相同的 `NovaFlow-…-mac-arm64.dmg`，分别从新旧更新入口核对下载与摘要。详见[桌面发布手册](novaflow-release/README.zh.md)。

## 功能归属

| 领域 | 源码与维护文档 |
| --- | --- |
| 开屏、自动校验授权 | src/novaflow-account-backend.ts、src/client/WelcomePage.tsx；[账户整合](../novaflow-plugin/INTEGRATION.zh.md) |
| 账户、余额、模型同步 | apps/novaflow-plugin；[整合说明](../novaflow-plugin/INTEGRATION.zh.md)优先于历史独立插件说明 |
| 自动模型路由 | [路由接入说明](preinstalled/jev-router/README.zh.md)与 `apps/novaflow-plugin/src/auto-router.js`。账户提供执行模型目录和 JEV 连接，客户端维护路由规则。Sol 处理简单执行，Astra 承担复杂实现、方案、创作和文本工作，Haiku 处理简答与转换。执行只使用一个授权模型和分组，调用失败直接返回错误。会话在运行中和结束后显示执行模型。模型选择与任务执行分别计费。 |
| 模型控件 | `apps/novaflow-plugin/client.js` 在会话模型选择器及「设置 → 模型」注册刷新入口。设置页显示距上次成功同步的时间。模型选择页提供排行榜入口。 |
| 离线预装 | preinstalled/package.json、scripts/prepare-novaflow-preinstalled.ts、src/novaflow-preinstalled.ts |
| 插件市场账户权限 | 账户插件根据平台的 `identity_scope` 控制市场加载。登录企业账号后，Host 撤下市场接口和客户端入口。权限随身份切换重新计算。 |
| 设置中的内置插件 | `apps/novaflow-plugin/cordis.patch.yml` 不加载内置插件清单分区。官方插件仍可在侧栏「插件」页面配置。 |
| 归档会话 | `prepareLocalArchiveManager()` 移除内置归档页标题旁的 GitHub 和问题反馈入口。 |
| 连接手机 | `prepareLocalIm()` 将 [`@xmanrui/dsh-im`](https://github.com/xmanrui/dsh-im) 的客户端适配纳入离线预装。插件启用时注册侧栏「连接手机」入口，客户端设置不显示「IM 机器人」。客户端更新替换本地插件文件，沿用现有包名和机器人配置。 |
| 自媒体工作台 | 从 `preinstalled/media-desk/source/` 编译 `novaflow-media-desk`，随客户端离线预装。该目录基于 [dsh-media-desk v2.7.2](https://github.com/woniuniuniu/dsh-media-desk/tree/v2.7.2)，MIT 许可随包保留。 |
| 全局技能与旧预设兼容 | [ArkFlow 技能与预设](../novaflow-modes/README.zh.md) |
| 首页提示词与设置 | [提示词插件](../../plugins/prompt-presets/README.zh.md)。维护所有模式共用的内置预设时编辑 `catalog.js`。`index.js` 保存自定义库，`client.jsx` 在新会话展示预设，并在设置中直接打开自定义编辑器。 |
| 模型地址与请求 | [模型同步](../novaflow-plugin/src/native-models.js)负责受管地址迁移；[请求鉴权](../novaflow-plugin/src/model-bridge.js)负责平台令牌和分组头；[适配器入口](../../packages/llm/llm-pi-ai/src/index.ts)接入推理与发现 |
| Logo 与首页动画 | resources/novaflow、scripts/render-novaflow-brand.ts、scripts/render-novaflow-animation.ts、packages/client/ui-brand-official |
| macOS、Windows 安装及镜像更新 | [发布手册](novaflow-release/README.zh.md)、scripts/novaflow-distribution.mjs |
| 更新弹窗 | [版本卡片](src/client/release-card.tsx)、[更新弹窗](src/update-dialog.ts)、[Mac DMG 下载](src/updates/novaflow-dmg.ts) |

表中路径默认相对于 apps/desktop；以 apps/ 或 packages/ 开头的路径相对于仓库根目录。账户扩展是受保护的客户端功能，社区插件管理保持独立。登录不安装插件。ArkFlow 新会话使用标准预设，隐藏预设选择器和 Agent 预设设置。DS Bot 团队工作区使用独立入口。

## 开发流程

使用仓库固定的 pnpm 和要求的 Node 版本。Windows 使用工作区的 `develop.ps1` 准备和构建，再用 `start-novaflow.ps1` 启动。`build` 生成 Host、Client、Desktop 产物并检查类型。按改动运行测试，产物过期时重新构建，然后只重启本工作区的开发进程，确认新 Host 就绪。

工作区 review 启动脚本保留 .desktop-build/novaflow-review，调试端口为 9329、9322、9330。上游普通开发入口使用 .desktop-build/development，端口为 9229、9222、9230。首次安装测试使用独立 home，不能清空已有用户的登录、会话或模型设置。日志可能含本地认证令牌，必须保留在私有本机目录。

macOS 的 ArkFlow 开发版快捷方式会在启动 Electron 前从仓库执行 `node --import tsx apps/desktop/scripts/prepare-novaflow-preinstalled.ts apps/desktop/.desktop-build/novaflow-review/project`。该命令按当前锁文件同步 review 运行时的预装资源，保留独立的用户配置和会话目录。

## 预装插件升级

以 [预装清单](preinstalled/package.json) 和 [锁文件](preinstalled/pnpm-lock.yaml) 为版本依据。`prepareNovaFlowPreinstalled()` 应用市场补丁、生成连接手机及自媒体工作台的本地版，并编译提示词插件。最终发货清单读取构建产物 `novaflow-preinstalled/package.json`。

预装资源按目标系统和架构分别缓存。打包时从 pnpm 安装目录提取清单中的插件及各自的私有依赖。`dsh-ops` 随包提供目标平台的 worker 和校验记录。Windows x64 另保留 Niubash、Git 和离线读取 WSL 文件所需的 Linux x64 worker。

| 插件 | 合并上游时保留的行为与源码 |
| --- | --- |
| 公司技能同步 | `preinstalled/skills-manager/company-panel.js` 在固定版本的技能插件中增加公司入口。账户 Host 使用设备授权请求 `/skill-sync`，核验 ZIP 和逐文件摘要，按当前成员和公司注册技能。修改此处时运行账户插件的 `test/company-skills.test.js` 和桌面端 `welcome-flow.e2e.ts`。 |
| FFmpeg | 预装资源包含 `dsh-ffmpeg` 和它的 npm 依赖。音视频工具使用系统 PATH 上的 `ffmpeg` 和 `ffprobe`，也可通过插件配置的 `ffmpegPath` 和 `ffprobePath` 指定。运行 `ffmpeg_health` 可检查两个可执行文件。 |
| 剪映草稿 | `novaflow-jianying-draft` 随客户端预装，桌面运行时提供锁定的 Python 依赖。 [工具能力与打包入口](preinstalled/jianying-draft/README.zh.md) |
| 团队模式 | 锁定版本的 DS Bot 补丁保留登录后的标准界面及其设置。进入团队模式时才按需创建团队工作区。DS Bot 使用 ArkFlow 模型目录，保留本地 Agent 和自有连接页面的限制。连接手机负责渠道配置和团队 Bot 选择。网页搜索和读取仍默认使用 Exa 和 HTTP。DS Bot 不检查自身或 DSH 的更新；ArkFlow 独立检查客户端更新。 |
| 上下文压缩 | ArkFlow 使用 [billion-context](https://github.com/ranxianglei/billion-context) 和 [acp-kernel](https://github.com/ranxianglei/acp-kernel) 处理会话上下文。DSH 原生插件通过本机代理压缩。预装构建关闭 WebUI 的 HTML 路由、会话上下文标签、设置和插件配置面板，保留压缩接口与健康检查。插件版本由桌面发布统一维护。 |
| 持久记忆 | 「设置 → 记忆」打开 dsh-auto-memory 的完整管理面板。内置补丁在获取设置锁之前创建数据目录。默认使用「宽松」配置，注入预算 32 KB，超过 100 天且从未读取的记忆退出自动注入。启用会话结束后抽取，重要度门槛为 1，单次最多写入 5 条。已有的用户设置优先。 |
| 插件市场 | 锁定版本的市场补丁保留目录分批加载和按宿主版本筛选更新，移除赞助展示及顶部检查失败提示，保护客户端内置插件。默认可从「插件」页进入市场，侧栏入口可手动开启。企业账号不可用。市场因 Host 重载时仍正常返回插件安装和更新结果。 |
| 连接手机 | `prepareLocalIm()`。保留包名和机器人配置，隐藏 GitHub 和插件自身更新入口，启用插件时始终显示「连接手机」。页面副标题为「让ArkFlow触手可及」。 |
| 模型排行榜 | 离线预装锁定上游 GitHub 归档及本地补丁。页面默认显示「综合智能」，从模型选择页进入，隐藏「本机接入」。 |
| 自媒体工作台 | 保留独立「无限画布」入口、每张画布独立的 DSH 会话和 ArkFlow Image 接入。默认目录是 `$DSH_HOME/media-desk/files`，用户可修改或恢复默认，旧文件按原目录读取。图像节点支持 1K、2K，使用客户端模型页选中的生图模型。 |
| 提示词预设 | `plugins/prompt-presets/`。所有模式共用内置库，设置只开放自定义预设，客户端升级替换内置库并保留用户自定义内容。 |
| Exa 与 Agent 预设 | `seedExaSearchDefault()` 为未配置的搜索提供方默认选 Exa。`apps/novaflow-modes/index.js` 固定使用标准预设。 |

自媒体工作台首次进入「灵感」。点击独立的「无限画布」入口会直接打开上次使用的画布，找不到时打开列表首项。`POST /media-desk/canvas/open` 在保存队列中检查画布列表，列表为空时只创建一张「未命名」。合并上游时在 `preinstalled/media-desk/source/client/board/` 保留节点编辑与工具栏交互，在 `src/canvas*.js` 保留画布会话、生成任务和存储流程。

1. 发布前使用 [插件版本检查脚本](scripts/check-novaflow-plugin-versions.ts) 检查 npm 最新版本。未二次开发的插件更新清单和锁文件。二次开发的插件先核对上游功能和本地差异，获得合并批准后再移植补丁和运行回归。重新生成预装资源，确认补丁和适配均成功后再打包。
2. 打包前运行 `novaflow-preinstalled.spec.ts`、`welcome-flow.e2e.ts` 和 `novaflow-market-install.e2e.ts`。验证全新 profile 的离线预装、旧 profile 的配置与启停状态保留，以及市场重载后的操作结果。涉及提示词或生图时，同时运行对应插件测试。

## 按改动选择验证

提示词随桌面安装时，构建脚本将插件源码编译到离线预装资源。生成独立安装包时，在源码仓库根目录运行以下 PowerShell。打包输入取自构建脚本实际返回的目录，其中包含宿主加载的 `client.js`。

```powershell
$seed = node --import tsx --input-type=module -e "import {prepareNovaFlowPreinstalled} from './apps/desktop/scripts/prepare-novaflow-preinstalled.ts'; console.log(prepareNovaFlowPreinstalled())" | Select-Object -Last 1
if ($LASTEXITCODE -ne 0) { throw 'Plugin preparation failed' }
npm.cmd pack (Join-Path $seed 'node_modules/novaflow-dsh-prompt-presets') --pack-destination apps/desktop/.desktop-build
```

命令在仓库根目录运行。Vitest 命令使用 node node_modules/pnpm/bin/pnpm.mjs exec 前缀。welcome-flow.e2e.ts 使用 vitest.e2e.config.ts，先完成构建。运行 node --test apps/novaflow-plugin/test/*.test.js 前，将 DSH_INSTALL_DIR 设为 `apps/desktop-host` 的绝对路径。

| 改动 | 针对性验证 |
| --- | --- |
| 账户 | 账户 Node 测试；`balance-client.test.js` 覆盖企业申请入口和模型刷新位置；桌面 welcome/account 渲染测试；模拟平台传输的真实 Host welcome-flow.e2e.ts |
| 提示词 | `node --test plugins/prompt-presets/catalog.test.mjs` 验证内置写入拒绝、跨模式旧数据迁移和并发保存。`novaflow-preinstalled.spec.ts` 验证更新预装包后保留自定义文件；`welcome-flow.e2e.ts` 核对首次启动的共享库。 |
| 模型同步 | `native-models.test.js` 验证地址迁移、分组改名、自定义标题及手动刷新。`media-service.test.js` 验证媒体模型分组元数据和已有选择。`model-bridge.test.js` 验证请求地址、鉴权和分组头。`welcome-flow.e2e.ts` 验证 Host 登录和模型发现。 |
| 自动模型路由 | `auto-router.test.js` 和 `router-judge.test.js` 核对授权目录选择及失败处理。`arkflow-auto-router.e2e.ts` 接入隔离平台，核对运行中和结束后显示的执行模型。 |
| 预装 | novaflow-preinstalled.spec.ts、project-manager.spec.ts、runtime-manifests.spec.ts；实际安装包的离线首次配置初始化 |
| 剪映草稿 | `novaflow-jianying-draft.e2e.ts` 使用新建 profile 和内置 Python，验证模型收到工具定义、生成草稿、同名保护和会话写权限。 |
| 插件市场 | `novaflow-market-install.e2e.ts` 使用本地测试仓库验证安装和更新。市场重载后由当前 Host 提供加载状态，原请求继续完成版本校验并返回结果。 |
| 全局技能与旧预设兼容 | `novaflow-mode-isolation.spec.ts`、`novaflow-client-identity.e2e.ts` 和 Host 预设列表 |
| 无限画布 | 工作台插件的 `test/*.test.js` 覆盖文档和节点。`novaflow-board-interaction.spec.tsx` 覆盖节点和工具栏交互，`novaflow-board.e2e.ts` 验证默认存储、并发首次打开、助手修改及重启复用。 |
| 更新 | `novaflow-distribution.spec.ts` 验证资产命名、摘要和两频道日志。`novaflow-dmg.spec.ts` 验证进度、摘要和不完整文件。`update-coordinator.spec.ts` 验证下载和安装交接。`fixtures/update-dialogs.mjs` 验证弹窗渲染。发布前核对包内 `app-update.yml`、镜像清单与两端实机升级。 |
| 安装器 | scripts/test-windows-installer.mjs；完整 package-target 构建及其打包运行时检查 |

剪映草稿测试需要先完成构建和桌面运行时准备。`DSH_JIANYING_TEST_RUNTIME` 指向目标平台包含 `runtime.json` 的 `primary-runtime` 目录。以下是在 macOS Apple Silicon 上的运行命令。发行验收还需在目标系统打开实测草稿，核对时间线和素材路径。

```sh
DSH_JIANYING_TEST_RUNTIME="$PWD/apps/desktop/.desktop-build/targets/mac-arm64/runtime/primary-runtime" \
  node node_modules/pnpm/bin/pnpm.mjs exec vitest run -c vitest.e2e.config.ts apps/desktop/tests/novaflow-jianying-draft.e2e.ts
```

ASAR 中的预装包必须递归读取并写出，不能使用原生 cpSync。生成运行时完整性清单前先应用归档元数据清理。修改预装或打包逻辑时保留这些验证。模拟平台测试不证明真实账号或付费模型已可用。

## 发布与交接

当前发布基线为 [v0.2.2-rc.5.20261212.1](https://github.com/Azheyc/ArkFlow-dsh/releases/tag/v0.2.2-rc.5.20261212.1)，提供 macOS Apple Silicon 与 Windows x64 安装包。开发分支中的后续提交以发行标签为安装包源码边界。

遵循 [ArkFlow 发布手册](novaflow-release/README.zh.md)。源码发布到 Azheyc/ArkFlow-dsh 的 main，本地定制分支可保留独立名称。上游 origin 仅供参考，novaflow remote 指向个人仓库。不得复用已发布版本或覆盖资产。当前未签名发行不声称具备已验证发布者身份，两个更新频道目前通过 gh-proxy.com 接收同一版本。

五项内容技能随 `apps/novaflow-modes/skills/` 打包，由 Host 注册到全局技能目录。旧内容平台和建模预设按标准模式运行。长期授权取决于平台接受文档约定的凭据协议。

## 文档维护

当前行为维护在上面链接的归属文档中。带日期的测试结果保留在工作区验收记录，不把历史失败改写为已经通过。仓库文档修改时同步双语并更新配对记录。生成目录必须通过脚本重新生成。原始迁移资料、凭据、用户配置、依赖和构建产物不进入源码提交。
