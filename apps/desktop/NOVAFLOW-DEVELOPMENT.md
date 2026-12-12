# ArkFlow development

English | [中文](NOVAFLOW-DEVELOPMENT.zh.md)

This reference maps ArkFlow customization to its owning source and validation. The client uses upstream [`dsh-v0.2.2-rc.5`](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.2.2-rc.5) and lives in the independent deepseek-harness checkout. Read [`AGENTS.md`](../../AGENTS.md) before making changes.

## Branding and upgrade compatibility

The desktop icon shows a white boat on a black tile. The [brand generator](scripts/render-novaflow-brand.ts) reads the sails and hull from the [vector master](resources/novaflow/app-icon.svg) and applies the continuous-corner outline. Check the sidebar, home screen, Finder, Dock and Windows installer against a light background to verify the transparent corners.

The macOS bundle is `ArkFlow.app`. When upgrading from `NovaFlow.app`, quit and rename the installed bundle before replacing it in Finder. Both versions use `vip.ycnovaflow.desktop` and the same profile directories. Windows uses `NovaFlow.exe`. Publish a byte-identical `NovaFlow-…-mac-arm64.dmg` alias for older macOS updaters. Verify downloads and digests through both update feeds. See the [desktop release manual](novaflow-release/README.md).

## Feature ownership

| Area | Source and owning documentation |
| --- | --- |
| Welcome, automatic authorization validation | src/novaflow-account-backend.ts, src/client/WelcomePage.tsx; [account integration](../novaflow-plugin/INTEGRATION.md) |
| Account, balance, model synchronization | apps/novaflow-plugin; [integration](../novaflow-plugin/INTEGRATION.md) takes precedence over historical standalone-plugin instructions |
| Automatic model routing | [Routing integration](preinstalled/jev-router/README.md) and `apps/novaflow-plugin/src/auto-router.js`. The account supplies the execution catalog and JEV connection. The client owns the routing rules. Sol handles straightforward execution, Astra handles complex implementation, planning, creative and text work, and Haiku handles short answers and conversions. Execution uses one authorized model and group, and returns its error directly. The composer shows the execution model during and after the turn. Model selection and execution are billed separately. |
| Model controls | `apps/novaflow-plugin/client.js` registers model refresh in the composer model picker and Settings → Models. The settings page shows the time since the last successful sync. The picker’s rankings button opens Model Rankings. |
| Offline plugin seeding | preinstalled/package.json, scripts/prepare-novaflow-preinstalled.ts, src/novaflow-preinstalled.ts |
| Plugin market account access | The account plugin uses the platform’s `identity_scope` to control market activation. Enterprise sign-in removes the market routes and client entry. Account changes re-evaluate access. |
| Built-in plugins in Settings | `apps/novaflow-plugin/cordis.patch.yml` leaves the built-in inventory section unmounted. Official plugin configuration remains in the sidebar Plugins page. |
| Archived conversations | `prepareLocalArchiveManager()` removes the GitHub and issue links from the built-in archive page header. |
| Connect phone | `prepareLocalIm()` adapts the [`@xmanrui/dsh-im`](https://github.com/xmanrui/dsh-im) client for the offline seed. The plugin registers its sidebar entry when enabled and omits the IM bots section from desktop Settings. Desktop updates replace the bundled files with the same package name and bot configuration. |
| ArkFlow Media Desk | Desktop builds compile `novaflow-media-desk` from `preinstalled/media-desk/source/` for offline installation. The source is based on [dsh-media-desk v2.7.2](https://github.com/woniuniuniu/dsh-media-desk/tree/v2.7.2) and ships its MIT license. |
| Shared skills and legacy presets | [ArkFlow skills and presets](../novaflow-modes/README.md) |
| Home prompts and settings | [Prompt presets](../../plugins/prompt-presets/README.md). Edit `catalog.js` to release built-ins shared by every mode. `index.js` saves the custom library. `client.jsx` shows suggestions in new conversations and opens the custom editor in Settings. |
| Model endpoints and requests | [Model synchronization](../novaflow-plugin/src/native-models.js) migrates managed URLs, [request authentication](../novaflow-plugin/src/model-bridge.js) supplies the platform token and group header, and the [adapter entry](../../packages/llm/llm-pi-ai/src/index.ts) connects inference and discovery. |
| Logo and home animation | resources/novaflow, scripts/render-novaflow-brand.ts, scripts/render-novaflow-animation.ts, packages/client/ui-brand-official |
| macOS and Windows installers and mirrored updates | [release manual](novaflow-release/README.md), scripts/novaflow-distribution.mjs |
| Update dialog | [Release card](src/client/release-card.tsx), [update dialog](src/update-dialog.ts), [Mac DMG download](src/updates/novaflow-dmg.ts) |

Paths in the table are relative to apps/desktop unless prefixed with apps/ or packages/, which refer to the repository root. The account extension is protected client functionality; keep community-plugin management independent. Login does not install plugins. ArkFlow uses the Standard preset for new conversations and hides the preset selector and Agent presets section. DS Bot’s team workspace uses a separate entry.

## Development workflow

Use the repository's pinned pnpm and required Node version. On Windows, use the workspace's `develop.ps1` to prepare and build, then `start-novaflow.ps1` to launch. `build` produces Host, Client and Desktop artifacts and checks their types. Run tests for the affected feature, rebuild stale artifacts, then restart only this workspace's development processes and confirm the new Host is ready.

The workspace review launcher preserves .desktop-build/novaflow-review and uses debugger ports 9329, 9322 and 9330. Ordinary upstream development uses .desktop-build/development and ports 9229, 9222 and 9230. Test fresh installation with a separate home, never by clearing an existing user's login, conversations or model settings. Logs can contain local authentication tokens and must remain private.

On macOS, the ArkFlow development shortcut runs `node --import tsx apps/desktop/scripts/prepare-novaflow-preinstalled.ts apps/desktop/.desktop-build/novaflow-review/project` from the repository before opening Electron. The command refreshes the review runtime's preinstalled resources with the current lockfile and leaves the review profile and session directories in place.

## Bundled plugin upgrades

Read versions from the [seed manifest](preinstalled/package.json) and [lockfile](preinstalled/pnpm-lock.yaml). `prepareNovaFlowPreinstalled()` applies the market patch, prepares the IM and Media Desk variants, and compiles the prompt plugin. Read the shipped inventory from the generated `novaflow-preinstalled/package.json`.

The build caches a separate seed for each target OS and architecture. Only the manifest's plugins and their private dependencies are copied from the pnpm installation into the deliverable. `dsh-ops` includes the target worker and its receipt. Windows x64 also includes Niubash, Git and the Linux x64 worker used for offline WSL reads.

| Plugin | Behavior and source to preserve when merging upstream |
| --- | --- |
| Company skill sync | `preinstalled/skills-manager/company-panel.js` adds the company tab to the pinned Skills Manager. The account Host uses the device grant for `/skill-sync`, verifies ZIP and file hashes, and registers installed skills only for the active membership and company. Run `test/company-skills.test.js` in the account plugin and `welcome-flow.e2e.ts` when changing this integration. |
| FFmpeg | The seed installs `dsh-ffmpeg` and its npm dependencies. Audio and video tools use the system `ffmpeg` and `ffprobe` on PATH or configured through `ffmpegPath` and `ffprobePath` in the plugin config. Run `ffmpeg_health` to check both executables. |
| Jianying drafts | ArkFlow preinstalls `novaflow-jianying-draft`, and the desktop runtime supplies its pinned Python dependencies. [Tool and packaging reference](preinstalled/jianying-draft/README.md) |
| Team mode | The pinned DS Bot patch keeps the standard interface and its Settings after sign-in. Enter team mode creates the team workspace only when needed. DS Bot uses the ArkFlow model catalog and leaves local agents and its own connection pages unavailable. DSH-IM handles channel setup and team Bot selection. The default web providers remain Exa and HTTP. DS Bot does not check for DS Bot or DSH updates; ArkFlow checks for desktop updates separately. |
| Context compression | ArkFlow uses [billion-context](https://github.com/ranxianglei/billion-context) and [acp-kernel](https://github.com/ranxianglei/acp-kernel) to manage session context. The native DSH plugin uses a local compression proxy. The bundled build disables the WebUI HTML routes, conversation context tab, Settings section and plugin configuration panel while retaining compression and health endpoints. Desktop releases manage the package version. |
| Persistent memory | Settings → Memory opens the full dsh-auto-memory management panel. The bundled patch creates its data directory before acquiring the settings lock. The Relaxed default uses a 32 KB injection budget and excludes never-read memories after 100 days. End-of-session extraction uses a minimum importance of 1 and writes at most five entries. Existing user overrides take precedence. |
| Plugin market | The pinned market patch keeps paged catalog loading and host-compatible update selection. It removes sponsor placement and the top-level update-check notice, protects desktop bundles, and keeps the sidebar entry opt-in. The market is unavailable for enterprise accounts. In-flight install and update requests still return their result after a Host remount. |
| Connect phone | `prepareLocalIm()` retains the package name and bot settings, removes the GitHub and self-update actions, and always registers the sidebar entry while the plugin is enabled. The page subtitle is “ArkFlow at your fingertips”. |
| Model Rankings | The offline seed pins an upstream GitHub archive and applies the local patch. The panel opens to Overall Intelligence. The model picker is the entry point. Keep Local Access hidden. |
| Media Desk | Preserve the separate Infinite canvas entry, per-canvas DSH sessions and ArkFlow Image integration. The default directory is `$DSH_HOME/media-desk/files`. Users can change or restore it, and older files resolve to their original roots. Image nodes offer 1K and 2K and use the image model selected in client settings. |
| Prompt presets | `plugins/prompt-presets/` supplies one built-in library across all modes and shows only custom presets in Settings. Desktop updates replace built-ins and retain user presets. |
| Exa and Agent presets | `seedExaSearchDefault()` defaults unconfigured search to Exa. The Standard preset is pinned by `apps/novaflow-modes/index.js`. |

Media Desk opens Inspiration on first use. The separate Infinite canvas entry opens the last-used canvas, falling back to the first item if needed. `POST /media-desk/canvas/open` checks the list in the save queue and creates one Untitled canvas when the list is empty. Preserve node and toolbar interactions in `preinstalled/media-desk/source/client/board/` and canvas sessions, generation jobs and storage in `src/canvas*.js` when merging upstream.

1. Check the latest npm versions before release with the [plugin version check](scripts/check-novaflow-plugin-versions.ts). Update the manifest and lockfile for unmodified plugins. For customized plugins, review upstream features and local changes, obtain merge approval, then port patches and run regression checks. Regenerate the seed and resolve patch or adaptation failures before packaging.
2. Before packaging, run `novaflow-preinstalled.spec.ts`, `welcome-flow.e2e.ts` and `novaflow-market-install.e2e.ts`. Check offline seeding in a fresh profile, settings and enabled states in an existing profile, and operation results after a market remount. Run the prompt or image plugin tests when those features change.

## Validation by change

The desktop build compiles the prompt plugin into the offline seed. To create a standalone archive, run the following PowerShell from the repository root. The directory returned by the preparation script contains the `client.js` entry loaded by the Host.

```powershell
$seed = node --import tsx --input-type=module -e "import {prepareNovaFlowPreinstalled} from './apps/desktop/scripts/prepare-novaflow-preinstalled.ts'; console.log(prepareNovaFlowPreinstalled())" | Select-Object -Last 1
if ($LASTEXITCODE -ne 0) { throw 'Plugin preparation failed' }
npm.cmd pack (Join-Path $seed 'node_modules/novaflow-dsh-prompt-presets') --pack-destination apps/desktop/.desktop-build
```

Run commands from the repository root. Prefix Vitest commands with node node_modules/pnpm/bin/pnpm.mjs exec. Use vitest.e2e.config.ts for welcome-flow.e2e.ts; build first. Set DSH_INSTALL_DIR to the absolute `apps/desktop-host` path before running node --test apps/novaflow-plugin/test/*.test.js.

| Change | Targeted validation |
| --- | --- |
| Account | Account Node tests; `balance-client.test.js` covers the enterprise application link and model refresh placement; desktop welcome/account renderer tests; built welcome-flow.e2e.ts with synthetic platform transport |
| Prompt presets | `node --test plugins/prompt-presets/catalog.test.mjs` covers read-only built-ins, migration across modes and concurrent saves. `novaflow-preinstalled.spec.ts` checks that seed upgrades preserve custom files. `welcome-flow.e2e.ts` checks the shared library on first launch. |
| Model synchronization | `native-models.test.js` covers endpoint migration, renamed groups, custom titles and explicit refresh. `media-service.test.js` covers media catalog metadata and stable selections. `model-bridge.test.js` covers destinations, authentication and group headers. `welcome-flow.e2e.ts` covers Host login and discovery. |
| Automatic routing | `auto-router.test.js` and `router-judge.test.js` verify catalog-based selection and failure handling. `arkflow-auto-router.e2e.ts` exercises a local platform fixture and checks the execution model during and after a turn. |
| Preinstallation | novaflow-preinstalled.spec.ts, project-manager.spec.ts, runtime-manifests.spec.ts; actual packaged first-profile initialization offline |
| Jianying drafts | `novaflow-jianying-draft.e2e.ts` uses a fresh profile and bundled Python to check tool discovery by the model, draft creation, overwrite protection, and conversation write permissions. |
| Plugin market | `novaflow-market-install.e2e.ts` installs and updates against a local test registry. After a market remount, the active Host supplies activation state and the original request completes version validation and returns its result. |
| Shared skills and retired presets | `novaflow-mode-isolation.spec.ts`, `novaflow-client-identity.e2e.ts` and the Host preset roster |
| Infinite canvas | The Media Desk plugin’s `test/*.test.js` covers documents and nodes. `novaflow-board-interaction.spec.tsx` covers node and toolbar interactions. `novaflow-board.e2e.ts` covers default storage, concurrent first opens, assistant edits and reopening after restart. |
| Updates | `novaflow-distribution.spec.ts` checks asset names, hashes and release notes in both channels. `novaflow-dmg.spec.ts` covers progress, checksum and partial files. `update-coordinator.spec.ts` checks download and installer handoff. `fixtures/update-dialogs.mjs` exercises the renderer. Check packaged `app-update.yml`, mirrored feeds and upgrades on both target systems. |
| Installer | scripts/test-windows-installer.mjs; complete package-target build including its packaged-runtime smoke |

Build the desktop artifacts and prepare the desktop runtime before running the Jianying draft test. Set `DSH_JIANYING_TEST_RUNTIME` to the target platform's `primary-runtime` directory containing `runtime.json`. The following command runs on macOS Apple Silicon. For release validation, also open a generated draft on each target system and check its timeline and media paths.

```sh
DSH_JIANYING_TEST_RUNTIME="$PWD/apps/desktop/.desktop-build/targets/mac-arm64/runtime/primary-runtime" \
  node node_modules/pnpm/bin/pnpm.mjs exec vitest run -c vitest.e2e.config.ts apps/desktop/tests/novaflow-jianying-draft.e2e.ts
```

Preinstalled packages inside ASAR require recursive read/write copying, not native cpSync. Apply archive manifest cleanup before sealing the runtime inventory. Preserve these checks when changing seeding or packaging. Mock-platform tests do not establish real account or paid-model availability.

## Releases and handoff

The current release baseline is [v0.2.2-rc.5.20261212.1](https://github.com/Azheyc/ArkFlow-dsh/releases/tag/v0.2.2-rc.5.20261212.1) for macOS Apple Silicon and Windows x64. The release tag identifies the installer source.

Follow the [ArkFlow release manual](novaflow-release/README.md). Source is published to Azheyc/ArkFlow-dsh main; the local customization branch can retain its own name. The upstream origin is reference-only; the novaflow remote is the fork. Never reuse an already published version or overwrite its assets. Current unsigned releases do not claim a verified publisher. Both update channels currently receive the same release through gh-proxy.com.

The five content skills ship in `apps/novaflow-modes/skills/` and register in the Host's global skill registry. The legacy Content platform and Modeling presets resolve to Standard. Persistent authorization depends on the platform accepting the documented credential protocol.

## Documentation maintenance

Keep current behavior in the owning documents linked above. Keep dated test results in the workspace verification records; do not rewrite historical failures as successful runs. Update both language counterparts and record their pairing after repository documentation changes. Generated catalogs must be regenerated through their scripts. Keep migration originals, credentials, user profiles, dependencies and build outputs out of source commits.
