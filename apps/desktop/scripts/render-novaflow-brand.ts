/** Generate ArkFlow desktop, installer and shared UI artwork from the supplied mark. */
import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import sharp from 'sharp'
import { packIco, renderTrayIconEntries } from './render-tray-icon.ts'
import { renderNovaFlowAnimation } from './render-novaflow-animation.ts'

const root = new URL('../../../', import.meta.url)
const write = async (path: string, data: string | Buffer): Promise<void> => writeFile(new URL(path, root), data)
const artwork = new URL('apps/desktop/resources/novaflow/', root)
const appIcon = await readFile(new URL('app-icon.svg', artwork), 'utf8')
const sails = [...appIcon.matchAll(/<path id="(?:upper-sail|middle-sail|hull)" d="([^"]+)"/gu)]
const transform = /<g fill="#FFFFFF" transform="(matrix\([^)]+\))"/u.exec(appIcon)?.[1]
if (sails.length !== 3 || transform === undefined) throw new Error('ArkFlow artwork requires three paths and their placement matrix')
const matrix = transform.slice(7, -1).split(/\s+/u).map(Number)
if (matrix.length !== 6 || !matrix.every(Number.isFinite)) throw new Error('Invalid ArkFlow placement matrix')
// Scale the boat around its existing visual center on the 1024-unit tile.
const boatScale = 1.09
const boatCenter = 486
const centerOffset = boatCenter * (1 - boatScale)
const [a, b, c, d, e, f] = matrix.map((value, index) =>
  Number((value * boatScale + (index >= 4 ? centerOffset : 0)).toFixed(8)),
) as [number, number, number, number, number, number]
const clientTransform = `matrix(${[a, b, c, d, e, f].join(' ')})`
const path = sails.map(([, outline]) => outline).join(' ')
if (/[^MCLZ0-9.\s-]/u.test(path)) throw new Error('ArkFlow paths must use absolute move, line and cubic commands')
// Apply the placement to the exported path so consumers can render it by itself.
const placedPath = path.replace(/(-?[\d.]+)\s+(-?[\d.]+)/gu, (_, x: string, y: string) =>
  `${(a * Number(x) + c * Number(y) + e).toFixed(8)} ${(b * Number(x) + d * Number(y) + f).toFixed(8)}`)
const wordmark = await readFile(new URL('wordmark.svg', artwork), 'utf8')
const wordmarkPath = /<path d="([^"]+)"/u.exec(wordmark)?.[1]
if (wordmarkPath === undefined) throw new Error('ArkFlow wordmark requires a path')
// Share the continuous-corner outline across the client and exported icons.
const clientTilePath = 'M300 0H724C820 0 866 0 917 27C951 45 979 73 997 107C1024 158 1024 204 1024 300V724C1024 820 1024 866 997 917C979 951 951 979 917 997C866 1024 820 1024 724 1024H300C204 1024 158 1024 107 997C73 979 45 951 27 917C0 866 0 820 0 724V300C0 204 0 158 27 107C45 73 73 45 107 27C158 0 204 0 300 0Z'
const glyph = `<g transform="${clientTransform}"><path d="${path}" fill="#fff"/></g>`
const mark = appIcon.replace(/<rect[^>]+\/>/u, '').replace(transform, clientTransform)
await write('apps/desktop/resources/novaflow/mark.svg', mark)
await write('apps/desktop/resources/novaflow/original.png', await sharp(Buffer.from(appIcon)).png({ compressionLevel: 9 }).toBuffer())
const tileArtwork = `<path id="brand-tile" d="${clientTilePath}" fill="#000000"/><g id="brand-glyph">${glyph}</g>`
const tile = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">${tileArtwork}</svg>\n`
const tileBuffer = Buffer.from(tile)
const png = await sharp(tileBuffer).png({ compressionLevel: 9 }).toBuffer()
for (const name of ['icon', 'icon-windows']) {
  await write(`apps/desktop/resources/${name}.svg`, tile)
  await write(`apps/desktop/resources/${name}.png`, png)
}
// Match the macOS system icon footprint: 824 units with 100 units of transparent padding per side.
const macTile = tile.replace(tileArtwork, `<g transform="translate(100 100) scale(0.8046875)">${tileArtwork}</g>`)
const macTileBuffer = Buffer.from(macTile)
await write('apps/desktop/resources/icon-macos.svg', macTile)
await write('apps/desktop/resources/icon-macos.png', await sharp(macTileBuffer).png({ compressionLevel: 9 }).toBuffer())
await write('apps/desktop/resources/tray-windows.ico', packIco(await renderTrayIconEntries(Buffer.from(mark))))
const rasterize = (size: number): Promise<Buffer> => sharp(tileBuffer).resize(size, size).png().toBuffer()
await write('apps/desktop/resources/icon-windows.ico', packIco(await Promise.all(
  [16, 24, 32, 48, 64, 128, 256].map(async size => ({ size, png: await rasterize(size) })),
)))
// ICNS uses big-endian lengths and PNG chunks identified by their icon size.
const macChunks = await Promise.all(Object.entries({ icp4: 16, icp5: 32, icp6: 64, ic07: 128, ic08: 256, ic09: 512, ic10: 1024 })
  .map(async ([type, size]) => {
    const image = await sharp(macTileBuffer).resize(size, size).png().toBuffer()
    const header = Buffer.alloc(8)
    header.write(type, 'ascii')
    header.writeUInt32BE(header.length + image.length, 4)
    return Buffer.concat([header, image])
  }))
const macHeader = Buffer.alloc(8)
macHeader.write('icns', 'ascii')
macHeader.writeUInt32BE(macHeader.length + macChunks.reduce((length, chunk) => length + chunk.length, 0), 4)
await write('apps/desktop/resources/icon-macos.icns', Buffer.concat([macHeader, ...macChunks]))
for (const target of ['apps/desktop/renderer/assets/novaflow.svg', 'apps/desktop/renderer/assets/welcome-brand.svg', 'apps/novaflow-plugin/icon.svg']) {
  await write(target, tile)
}
const favicon = tile.replace('width="1024" height="1024" viewBox=', 'width="256" height="256" viewBox=')
for (const target of [
  'apps/desktop/resources/novaflow/favicon.svg',
  'apps/web/public/favicon.svg',
  'apps/web/public/favicon-dark.svg',
]) await write(target, favicon)
await write('website/public/favicon.svg', favicon.replace(clientTransform, transform))
await write('packages/client/ui-primitives/src/brand-artwork.ts',
  `/** ArkFlow tile outline generated by apps/desktop/scripts/render-novaflow-brand.ts. */\nexport const NOVAFLOW_TILE_PATH = '${clientTilePath}'\n\n/** ArkFlow boat silhouette on the shared 1024-unit canvas. */\nexport const NOVAFLOW_LOGO_PATH = '${placedPath}'\n\n/** ArkFlow official outlined lettering. */\nexport const NOVAFLOW_WORDMARK_PATH = '${wordmarkPath}'\n`)
execFileSync(process.execPath, ['--import', 'tsx/esm', fileURLToPath(new URL('apps/web/scripts/render-app-icons.ts', root))],
  { cwd: fileURLToPath(root), stdio: 'inherit' })
for (const dark of [false, true]) {
  for (const scale of [1, 2]) {
    const header = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="196" viewBox="0 0 600 196"><svg x="48" y="48" width="100" height="100" viewBox="0 0 1024 1024">${tileArtwork}</svg><svg x="176" y="54" width="322" height="88" viewBox="0 0 88 24"><path d="${wordmarkPath}" fill="${dark ? '#fff' : '#000'}"/></svg></svg>`
    const name = `brand${dark ? '-dark' : ''}${scale === 2 ? '-2x' : ''}.png`
    await write(`apps/desktop/installer/assets/${name}`, await sharp(Buffer.from(header)).resize(600 * scale, 196 * scale).png({ compressionLevel: 9 }).toBuffer())
  }
}
const sidebar = `<svg xmlns="http://www.w3.org/2000/svg" width="164" height="314"><rect width="164" height="314" fill="#000"/><svg x="18" y="80" width="128" height="128" viewBox="0 0 1024 1024">${glyph}</svg><svg x="26" y="215" width="112" height="31" viewBox="0 0 88 24"><path d="${wordmarkPath}" fill="#fff"/></svg></svg>`
await write('apps/desktop/installer/assets/uninstaller-sidebar.png', await sharp(Buffer.from(sidebar)).png({ compressionLevel: 9 }).toBuffer())
console.info(`ArkFlow artwork generated from ${fileURLToPath(new URL('app-icon.svg', artwork))}`)
await renderNovaFlowAnimation()
