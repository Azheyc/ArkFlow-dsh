# Jianying drafts

English | [中文](README.zh.md)

## Create a draft in a conversation

In NovaFlow, ask “Use `opening.mp4`, `cover.png`, and `subtitles.srt` in this workspace to create a 1080 × 1920 Jianying draft named Opening.” The client registers `jianying_create_draft` as a conversation tool that can respond to a natural-language request. Upstream pyJianYingDraft 0.3.1 supplies no `SKILL.md`, so this plugin has no entry in the Skills list.

The tool arranges videos and images in order on the main track, arranges audio on a separate track, and imports UTF-8 SRT subtitles. Each media clip can specify a source offset and a duration in milliseconds. An image defaults to three seconds. The tool writes `draft_content.json` and `draft_meta_info.json` and returns the draft directory, content file path, and timeline duration.

The conversation workspace is the default destination. A custom destination must already exist and be writable by the conversation. Choose a new name if the draft already exists. Keep the original media in place because the draft references their local paths.

The bundled Python can generate new drafts offline. A compatible version of Jianying Professional opens drafts, edits existing projects, and exports videos. A separately installed Jianying MCP connector connects to the running editor, queries projects, and controls the editor. [Jianying MCP model compatibility](../../../novaflow-plugin/src/model-bridge.js)

## Desktop packaging and maintenance

The seed script adds `novaflow-jianying-draft` and its plugin configuration to the built-in manifest. The desktop runtime script installs the pinned Python wheels for the target platform, retains their licenses, and updates `runtime.json`. The Host resolves Python from `DSH_PRIMARY_RUNTIME` and runs the generator in isolated mode with one JSON request over stdin. [Seed script](../../scripts/prepare-novaflow-preinstalled.ts) · [Runtime script](../../scripts/prepare-primary-runtime.ts) · [Wheel lock](python-lock.json)

For `JIANYING_RUNTIME_UNAVAILABLE`, check the `runtime.json` used by the development build for a `pyJianYingDraft` entry. Prepare the desktop runtime for the target platform and sync the preinstalled resources in the development environment. A system Python or FFmpeg installation cannot substitute for the bundled runtime. [Development validation](../../tests/novaflow-jianying-draft.e2e.ts)
