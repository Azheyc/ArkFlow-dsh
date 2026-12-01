import { createHash } from 'node:crypto'
import { lstat, mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import yauzl from 'yauzl'

export const maxZip = 16 << 20
const maxExpanded = 64 << 20
export const digest = bytes => createHash('sha256').update(bytes).digest('hex')
export class SkillSyncError extends Error {
  constructor(code, status) { super(code); this.code = code; this.status = status }
}
function requireMatch(value) {
  if (!value) throw new SkillSyncError('hash_mismatch')
}
function safePath(path) {
  return typeof path === 'string' && path.split('/').every(part => part && part !== '.' && part !== '..' &&
    !/[\\<>:"|?*\x00-\x1f]/.test(part) && !/[. ]$/.test(part) && !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part))
}
export function checkedManifest(files) {
  requireMatch(Array.isArray(files) && files.length > 0 && files.length <= 2000)
  const paths = new Map(), dirs = new Map()
  let total = 0
  for (const file of files) {
    requireMatch(safePath(file?.path) && /^[a-f0-9]{64}$/.test(file.sha256) && Number.isSafeInteger(file.size) && file.size >= 0)
    total += file.size
    const parts = file.path.split('/')
    for (let i = 1; i <= parts.length; i++) {
      const path = parts.slice(0, i).join('/'), key = path.normalize('NFC').toLowerCase()
      requireMatch(!paths.has(key) && (!dirs.has(key) || (dirs.get(key) === path && i !== parts.length)))
      if (i === parts.length) paths.set(key, file)
      else dirs.set(key, path)
    }
  }
  requireMatch(total <= maxExpanded && files.some(file => file.path === 'SKILL.md'))
  return files
}
async function readBounded(stream, size, signal) {
  const chunks = []
  let bytes = 0
  for await (const chunk of stream) {
    signal.throwIfAborted()
    bytes += chunk.length
    requireMatch(bytes <= size)
    chunks.push(chunk)
  }
  requireMatch(bytes === size)
  return Buffer.concat(chunks, bytes)
}
export async function unpackSkill(response, item, files, directory, signal) {
  requireMatch(item.size_bytes <= maxZip && response.headers.get('content-length') === String(item.size_bytes) &&
    response.headers.get('x-novaflow-package-hash') === item.package_hash && response.body)
  const bytes = await readBounded(response.body, item.size_bytes, signal)
  requireMatch('sha256:' + digest(bytes) === item.package_hash)
  const pending = new Map(checkedManifest(files).map(file => [file.path, file]))
  const zip = await yauzl.fromBufferPromise(bytes, { strictFileNames: true })
  try {
    requireMatch(zip.entryCount === pending.size)
    for await (const entry of zip.eachEntry()) {
      signal.throwIfAborted()
      const file = pending.get(entry.fileName), mode = entry.externalFileAttributes >>> 16, type = mode & 0o170000
      requireMatch(file && [0, 0o100000].includes(type) && !entry.isEncrypted() && entry.uncompressedSize === file.size)
      const content = await readBounded(await zip.openReadStreamPromise(entry), file.size, signal)
      requireMatch(digest(content) === file.sha256)
      const target = join(directory, file.path)
      await mkdir(dirname(target), { recursive: true, mode: 0o700 })
      await writeFile(target, content, { flag: 'wx', mode: mode & 0o111 ? 0o700 : 0o600 })
      pending.delete(file.path)
    }
    requireMatch(!pending.size)
  } finally { zip.close() }
}

/** Verify the current tree, including unexpected files and links, before advancing its pointer. */
export async function unchanged(directory, files) {
  const pending = new Map(checkedManifest(files).map(file => [file.path, file]))
  const directories = new Set(files.flatMap(file => {
    const parts = file.path.split('/')
    return parts.slice(1).map((_, index) => parts.slice(0, index + 1).join('/'))
  }))
  async function visit(prefix) {
    const base = join(directory, prefix)
    if (!(await lstat(base)).isDirectory()) return false
    for (const entry of await readdir(base, { withFileTypes: true })) {
      const path = prefix ? prefix + '/' + entry.name : entry.name
      if (entry.isDirectory()) {
        if (!directories.has(path) || !await visit(path)) return false
      } else {
        const file = pending.get(path), target = join(directory, path)
        if (!entry.isFile() || !file || (await lstat(target)).size !== file.size || digest(await readFile(target)) !== file.sha256) return false
        pending.delete(path)
      }
    }
    return true
  }
  try { return await visit('') && !pending.size } catch (error) { if (error.code === 'ENOENT') return false; throw error }
}
