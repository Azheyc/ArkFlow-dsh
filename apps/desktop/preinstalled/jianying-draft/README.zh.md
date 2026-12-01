# 剪映草稿

[English](README.md) | 中文

## 在会话中生成草稿

在 NovaFlow 对话中可以说「用当前工作区的 `opening.mp4`、`cover.png` 和 `subtitles.srt`，生成名为『开场』的 1080 × 1920 剪映草稿」。客户端将 `jianying_create_draft` 注册为会话工具，可直接通过自然语言调用。上游 pyJianYingDraft 0.3.1 未提供 `SKILL.md`，因此技能列表中没有这个插件的条目。

工具将视频和图片按顺序排在主轨，将音频排在独立音轨，并导入 UTF-8 编码的 SRT 字幕。媒体片段可按毫秒指定截取起点和时长，图片默认显示三秒。工具生成 `draft_content.json` 和 `draft_meta_info.json`，并返回草稿目录、内容文件路径和时间线时长。

默认输出位置为当前会话工作区。指定输出目录时，目录须已存在，且当前会话有写入权限。遇到同名草稿时，请换一个名称。草稿引用素材的原始路径，请保留源文件。

新建草稿可离线完成，随包 Python 即可运行。打开草稿、编辑已有工程和导出视频由兼容版本的剪映专业版处理。连接正在运行的剪映、查询工程和控制编辑器由单独安装的剪映 MCP 连接器提供。 [剪映 MCP 的模型适配](../../../novaflow-plugin/src/model-bridge.js)

## 桌面打包与维护

预装脚本将 `novaflow-jianying-draft` 和插件配置写入内置清单。桌面运行时脚本按目标平台安装锁定的 Python wheel 包，保留许可证并更新 `runtime.json`。Host 从 `DSH_PRIMARY_RUNTIME` 定位 Python，以隔离模式运行生成器，通过标准输入传递单次 JSON 请求。 [预装脚本](../../scripts/prepare-novaflow-preinstalled.ts) · [运行时脚本](../../scripts/prepare-primary-runtime.ts) · [Wheel 锁文件](python-lock.json)

遇到 `JIANYING_RUNTIME_UNAVAILABLE` 时，核对当前开发版使用的 `runtime.json` 是否记录 `pyJianYingDraft`。开发环境需准备对应平台的桌面运行时，并同步预装资源。单独安装系统 Python 或 FFmpeg 无法替代随包运行时。 [开发验证](../../tests/novaflow-jianying-draft.e2e.ts)
