# ArkFlow desktop releases

English | [中文](README.zh.md)

This directory contains public packaging settings only. The application id selects ArkFlow branding, its mirrored GitHub feed, and no upstream mandatory-update policy. Signing credentials must never be placed here. Windows C++ Build Tools and the Windows SDK are required.

## Build

Before packaging, run `node --import tsx apps/desktop/scripts/check-novaflow-plugin-versions.ts --refresh` and commit the refreshed registry pins and lockfile. Both target builds check npm `latest`. For the customized market, DSH-IM, DS Bot, dsh-auto-memory, billion-context and Media Desk, assess upstream features, conflicts and test coverage, then request maintainer approval before merging. ArkFlow-owned plugins follow this repository.

Model Rankings (`dsh-model-rank`) is pinned to a GitHub commit and installs from the offline bundle. Review the commit, patch and lockfile together when upgrading it.

Build from the repository root with the pinned pnpm and a new increasing version. This command builds Windows x64.

```powershell
$version = Read-Host 'New, approved version; never reuse a published version'
$env:DSH_PACKAGING_PRESET = 'test'
$env:DSH_PACKAGING_CONFIG_DIR = (Resolve-Path apps/desktop/novaflow-release).Path
node node_modules/pnpm/bin/pnpm.mjs --filter @deepseek-ai/dsh-desktop exec tsx scripts/package-target.ts win-x64 --unsigned --build-version $version
```

Build macOS Apple Silicon on macOS with the same release version in `$version`.

```sh
DSH_PACKAGING_PRESET=test DSH_PACKAGING_CONFIG_DIR="$PWD/apps/desktop/novaflow-release" NODE_USE_ENV_PROXY=1 node node_modules/pnpm/bin/pnpm.mjs --filter @deepseek-ai/dsh-desktop exec tsx scripts/package-target.ts mac-arm64 --unsigned --build-version "$version"
```

The test preset isolates release settings from the upstream test policy service. ArkFlow installer names use the version, platform and architecture. Build and release records indicate signing status. Windows may show an unknown publisher. Signing uses ArkFlow's own certificate and the existing signing pipeline.

The ad-hoc DMG shows a Finder guide for dragging `ArkFlow.app` into Applications. If macOS reports that the app is damaged, double-click `Fix Damaged App.command` in the disk image. The helper is GitHub Stars Manager’s repair script with ArkFlow as its target. It removes the app’s quarantine and extended attributes and re-signs ad hoc only when strict signature verification fails. If macOS also blocks the helper, choose Open Anyway in Privacy & Security. On macOS, `dmg/render-guide.py` renders the standard and Retina backgrounds with Pillow and `tiffutil`.

The public artifacts use the ArkFlow prefix. Windows keeps its existing executable and install directory. Both platforms retain the original app ID, data paths, package IDs and authorization protocol. Current releases use `Azheyc/ArkFlow-dsh`. Keep GitHub’s redirect from `Azheyc/NovaFlow-dsh` for already-installed clients. The Mac feed includes a byte-identical `NovaFlow-<version>-mac-arm64.dmg` alias so released clients can still download the installer. Both DMG entries require size and SHA-512 metadata. The legacy DMG URL in both Mac feeds must use the original repository name, which released Mac clients compare exactly.

The icon master is `resources/novaflow/app-icon.svg`. Run `node --import tsx apps/desktop/scripts/render-novaflow-brand.ts` to regenerate native and client artwork. The Dock, bundled application icons, startup, plugin, favicon and installer graphics share one continuous-corner tile. Tray and animation artwork use the transparent mark. Apple touch and maskable web icons retain a full background for the launcher to mask. Regenerate the Finder guide with `dmg/render-guide.py` after changing the artwork.

## Publish

Windows and Mac share the client's update dialog. A short description follows the download and installation steps. Release notes appear on one page when they fit, with page controls only when the text exceeds the reading area.

On ad-hoc signed macOS builds, the update dialog downloads the DMG from the mirror and shows progress. After size and SHA-512 verification, choose **Open installer**, quit ArkFlow and drag the new app into Applications. Older clients may still open the release page. Windows uses its existing installer.

From the repository root, run `node apps/desktop/scripts/prepare-novaflow-release.mjs <artifact-directory> <version> <release-notes-file>` for each platform. Use the same user-facing notes file for both feeds and the GitHub release body. The stable and nightly feeds carry the notes for that version and immutable mirror asset URLs. Keep the ZIP first in the Mac feed for signed clients. Combine the platform checksums in one `SHA256SUMS`.

Existing version comparison, download progress, NSIS installation and restart behavior remain intact. The mirror must support HTTPS release assets and byte-range requests for differential downloads; the upstream updater retains its full-download fallback. There is no fallback to DeepSeek's release feed. Keep old release assets accessible.

## Release checklist

1. Confirm a new version and the source commit. Run relevant tests and the full build. Keep the working tree clean for a traceable artifact.
2. Build `win-x64` and `mac-arm64` on their respective platforms. Collect artifacts only after packaging and packaged-runtime checks finish successfully. Run Windows packaging and `start-novaflow.ps1` sequentially because they share a runtime directory. Check the integrity of the macOS DMG and ZIP.
3. Generate update metadata from each `apps/desktop/.desktop-build/targets/<target>/unsigned-artifacts` directory. Check the version, file names, installer SHA-512 and immutable version URLs.
4. Push the intended source to the novaflow remote. Create a draft GitHub release targeting that exact commit. Upload the EXE, DMG, ZIP, generated blockmaps, four channel files and combined `SHA256SUMS`.
5. Compare GitHub asset digests with local hashes, then publish as Latest. Verify mirrored metadata, full installer SHA-256 and blockmap bytes. Since the feed uses releases/latest/download, marking a release only as a GitHub prerelease will not make it the ordinary latest feed.
6. Record the version, commit, checks and limitations. Record distribution file checks and actual version-to-version upgrade results separately.

## Data and known limits

Do not test by deleting the existing review profile. Use a separate home and Electron user-data directory for fresh-install tests. The current unsigned package cannot establish publisher authenticity through a Windows signing certificate. HTTPS and update file hashes check transport and consistency, but do not replace code signing. Mirror outages must be reported as failed update checks, not as absence of newer releases.
