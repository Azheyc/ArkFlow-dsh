import { expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import yaml from 'js-yaml'
import sharp from 'sharp'
import type { UpdateInfo } from 'electron-updater'
import { createElectronBuilderConfig } from '../scripts/electron-builder-config.mjs'
import { resolveDesktopAutoUpdateConfig, resolveDesktopUploadConfig } from '../scripts/desktop-auto-update-environment.mjs'
import { resolveDesktopPolicyEnvironment } from '../scripts/desktop-policy-environment.mjs'

const env = { DSH_DESKTOP_APP_ID: 'vip.ycnovaflow.desktop', DSH_DESKTOP_UNSIGNED: '1' }
it('preserves the macOS application icon padding in the Dock PNG and every ICNS bitmap', async () => {
  const png = readFileSync(new URL('../resources/icon-macos.png', import.meta.url))
  const icns = readFileSync(new URL('../resources/icon-macos.icns', import.meta.url))
  const bitmaps = [png]
  for (let offset = 8; offset < icns.length;) {
    const length = icns.readUInt32BE(offset + 4)
    expect(length).toBeGreaterThan(8)
    bitmaps.push(icns.subarray(offset + 8, offset + length))
    offset += length
  }
  expect(bitmaps).toHaveLength(8)
  for (const bitmap of bitmaps) {
    const { data, info } = await sharp(bitmap).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    const { width, height, channels } = info
    expect(width).toBe(height)
    const center = Math.floor(height / 2) * width
    const row = Array.from({ length: width }, (_, x) => data[(center + x) * channels + 3]!)
    const edge = Math.round(width * 100 / 1024)
    // Downsampling can shift the half-opacity boundary by one pixel.
    const tolerance = width < 1024 ? 1 : 0
    expect(Math.abs(row.findIndex(alpha => alpha > 127) - edge)).toBeLessThanOrEqual(tolerance)
    expect(Math.abs(row.findLastIndex(alpha => alpha > 127) - (width - edge - 1))).toBeLessThanOrEqual(tolerance)
  }
})

it('keeps the Windows updater and NSIS flow on the mirrored NovaFlow release feed', () => {
  const config = createElectronBuilderConfig(env, 'win32', 'x64')
  expect(config.productName).toBe('ArkFlow')
  expect(config.artifactName).toBe('ArkFlow-${version}-${os}-${arch}.${ext}')
  expect(config.directories.output).toMatch(/[\\/]unsigned-artifacts$/u)
  expect(config.executableName).toBe('NovaFlow')
  expect(config.win.target).toEqual(['nsis'])
  const windowIcon = config.extraResources.find(resource => resource.to === 'icon.png')
  expect(readFileSync(windowIcon!.from).subarray(0, 8)).toEqual(Buffer.from('89504e470d0a1a0a', 'hex'))
  expect(config.nsis.differentialPackage).toBe(true)
  expect(config.nsis.shortcutName).toBe('ArkFlow')
  expect(config.publish).toEqual([{ provider: 'generic', url: 'https://gh-proxy.com/https://github.com/Azheyc/ArkFlow-dsh/releases/latest/download/', channel: 'nightly' }])
  expect(config.extraMetadata).not.toHaveProperty('dshMandatoryUpdatePolicy')
  expect(config.extraMetadata).toHaveProperty('name', '@novaflow/desktop')
  expect(config.win.forceCodeSigning).toBe(false)
  expect(config.extraMetadata).not.toHaveProperty('novaFlowManualMacUpdate')
})
it('uses the same mirror for both channels and refuses upstream publication', () => {
  for (const channel of ['stable', 'nightly']) {
    const update = resolveDesktopAutoUpdateConfig({ ...env, DSH_DESKTOP_UPDATE_CHANNEL: channel }, 'win32', 'x64')
    expect(update.channel).toBe(channel)
    expect(update.publicUrl).toContain('/Azheyc/ArkFlow-dsh/releases/latest/download/')
  }
  expect(resolveDesktopPolicyEnvironment(env)).toBeUndefined()
  expect(() => resolveDesktopUploadConfig(env, 'win32', 'x64')).toThrow('GitHub')
  const mac = createElectronBuilderConfig(env, 'darwin', 'arm64')
  expect(mac.productName).toBe('ArkFlow')
  expect(mac.extraMetadata).toHaveProperty('novaFlowManualMacUpdate', true)
  expect(mac.artifactName).toBe('ArkFlow-${version}-${os}-${arch}.${ext}')
  expect(mac.executableName).toBe('ArkFlow')
  expect(mac.appId).toBe('vip.ycnovaflow.desktop')
  expect(mac.dmg).toMatchObject({ contents: [
    { type: 'file' }, { type: 'link', path: '/Applications' },
    { type: 'file', path: expect.stringMatching(/Fix Damaged App\.command$/u) },
    { name: '.background.tiff' }, { name: '.VolumeIcon.icns' },
  ] })
  expect(mac.mac).toMatchObject({ target: ['dmg', 'zip'] })
  expect(mac.protocols[0].schemes).toEqual(['novaflow'])
  expect(mac.publish?.[0].url).toContain('/Azheyc/ArkFlow-dsh/releases/latest/download/')
  expect(() => resolveDesktopAutoUpdateConfig(env, 'darwin', 'x64')).toThrow('Unsupported NovaFlow')
})

it.each([
  { target: 'win-x64', extension: 'exe', channel: 'stable.yml' },
  { target: 'mac-arm64', extension: 'zip', channel: 'stable-mac.yml' },
])('publishes the public update filename for $target', ({ target, extension, channel }) => {
  const root = mkdtempSync(join(tmpdir(), 'novaflow-feed-'))
  try {
    const version = '0.2.2-rc.5.20261124.2'
    const base = `ArkFlow-${version}-${target}`
    const download = `${base}.${extension}`
    const legacy = `${base}-unsigned.${extension}`
    writeFileSync(join(root, legacy), 'old filename')
    writeFileSync(join(root, download), 'public download')
    writeFileSync(join(root, `${download}.blockmap`), 'update index')
    if (extension === 'zip') writeFileSync(join(root, `${base}.dmg`), 'disk image')
    const script = fileURLToPath(new URL('../scripts/prepare-novaflow-release.mjs', import.meta.url))
    const notes = '搜索结果现在支持按日期筛选。'
    const notesFile = join(root, 'notes.md')
    writeFileSync(notesFile, notes)
    execFileSync(process.execPath, [script, root, version, notesFile])
    const feed = readFileSync(join(root, channel), 'utf8')
    expect(feed).toContain(`/Azheyc/ArkFlow-dsh/releases/download/v${version}/${download}`)
    expect(feed).not.toContain(legacy)
    const info = yaml.load(feed) as UpdateInfo
    expect(info.releaseNotes).toBe(notes)
    expect(readFileSync(join(root, channel.replace('stable', 'nightly')), 'utf8')).toBe(feed)
    if (extension === 'zip') {
      const legacyDmg = `NovaFlow-${version}-mac-arm64.dmg`
      expect(info.files[1]).toMatchObject({ url: expect.stringContaining(`/${base}.dmg`),
        size: 10, sha512: createHash('sha512').update('disk image').digest('base64') })
      expect(info.files.find(file => file.url === `https://gh-proxy.com/https://github.com/Azheyc/NovaFlow-dsh/releases/download/v${version}/${legacyDmg}`)).toMatchObject({
        size: info.files[1]?.size, sha512: info.files[1]?.sha512,
      })
      expect(readFileSync(join(root, legacyDmg))).toEqual(readFileSync(join(root, `${base}.dmg`)))
    }
    const checksums = readFileSync(join(root, 'SHA256SUMS'), 'utf8')
    expect(checksums).toContain(`  ${download}.blockmap\n`)
    expect(checksums).not.toContain(legacy)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
