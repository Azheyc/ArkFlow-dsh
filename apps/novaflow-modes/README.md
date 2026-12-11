# ArkFlow session modes

English | [中文](README.zh.md)

The Host adds the ArkFlow client identity to the shared system prompt in every shipped mode. DeepSeek Harness remains the framework name, and skills, commands and paths retain their upstream names.

New sessions use Standard. ArkFlow hides the Agent preset picker, session header label, Settings page, and plugin creation entry. Existing sessions use their recorded presets.

ArkFlow disables the coding view and omits its switch, Session Log upload and the update channel selector from General settings. The update check remains available there.

ArkFlow defaults to **Final answer only** when work details collapse. A saved reply-display preference takes precedence.

The Host registers the skills in `skills/` as a global bundled filesystem source. Story writing, asset extraction, character boards, scene references and S10 cinematic storyboarding are available to every preset with skill loading. The bundled skills keep their names and supporting files.

In Settings → Skills → Global skills, expand DSH or search by the Chinese skill name. Desktop startup links the five Chinese directory entries to their bundled skills. Details retain the original `laotang-` invocation names. Existing user directories with matching names take precedence.

Modeling (`novaflow-modeling`) and Content platform (`novaflow-media-creation`) resolve to Standard for saved sessions and defaults. All modes share the same prompt library, including modeling prompts.

The built `novaflow-client-identity.e2e.ts` verifies skill discovery and invocation in Standard and a restored Content platform session. `welcome-flow.e2e.ts` checks the preset roster, offline installation and protected account management.
