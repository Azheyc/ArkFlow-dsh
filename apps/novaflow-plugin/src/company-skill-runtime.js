import { FileSystemSkillProvider } from '@deepseek-ai/dsh-skill-filesystem'
import { constants } from 'node:fs'
import { open, readdir, realpath } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { zipSync } from 'fflate'
import { checkedManifest, digest, maxZip } from './company-skill-package.js'
import { NovaError } from './protocol.js'

const providerName = 'novaflow-company'
const config = roots => ({ providerName, includeDefaultRoots: false, watch: false, customSkillDirs: roots })

/** Use the same frontmatter parser, invocation policy and resource lookup as local skills. */
export function companySkillRuntime(ctx) {
  let unmount, currentRoots = []
  function mount(roots) {
    if (roots.length === currentRoots.length && roots.every((root, i) => root === currentRoots[i])) return
    unmount?.()
    unmount = undefined
    currentRoots = []
    if (!roots.length) return
    unmount = ctx.skills.registerProvider(control => {
      const fs = new FileSystemSkillProvider(ctx, control, config(roots))
      return {
        name: providerName,
        async list(options) {
          const result = await fs.list(options)
          const candidates = Array.isArray(result) ? result : result.candidates
          // Local and bundled definitions still win if added after synchronization.
          const ranked = candidates.map(candidate => ({ ...candidate, rank: 1000 }))
          return Array.isArray(result) ? ranked : { ...result, candidates: ranked }
        },
        get: fs.get.bind(fs),
      }
    })
    currentRoots = roots
  }
  return {
    mount,
    async sources(signal) {
      return (await ctx.skills.list({ signal })).filter(skill => skill.path).map(skill => skill.name)
    },
    async preview(name, signal) {
      const skill = (await ctx.skills.list({ signal })).find(item => item.name === name && item.path)
      if (!skill) throw new NovaError('catalog_changed')
      const base = await realpath(dirname(skill.path)), entries = Object.create(null), files = []
      let expanded = 0
      async function collect(relative, path) {
        signal.throwIfAborted()
        if (await realpath(dirname(path)) !== dirname(path)) throw new NovaError('local_changes')
        const file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW || 0))
        try {
          const stat = await file.stat()
          if (!stat.isFile() || stat.nlink !== 1 || stat.size > (64 << 20) - expanded || files.length >= 2000) throw new NovaError('unsupported')
          const bytes = await file.readFile()
          if (stat.size !== bytes.length) throw new NovaError('local_changes')
          expanded += bytes.length
          entries[relative] = bytes
          files.push({ path: relative, size: bytes.length, sha256: digest(bytes) })
        } finally { await file.close() }
      }
      async function walk(prefix) {
        for (const entry of await readdir(join(base, prefix), { withFileTypes: true })) {
          if (entry.name.startsWith('.') || /^(node_modules|__pycache__|id_rsa|id_ed25519|credentials\.json|secrets\.ya?ml)$/i.test(entry.name) || entry.isSymbolicLink()) continue
          const path = prefix ? prefix + '/' + entry.name : entry.name
          if (entry.isDirectory()) await walk(path)
          else if (entry.isFile()) await collect(path, join(base, path))
        }
      }
      if (basename(skill.path) === 'SKILL.md') await walk('')
      else await collect('SKILL.md', join(base, basename(skill.path)))
      checkedManifest(files)
      const bytes = zipSync(entries, { level: 0, mtime: new Date(2000, 0, 1) })
      if (bytes.length > maxZip) throw new NovaError('unsupported')
      return { name, description: skill.description || '', bytes, files }
    },
    async inspect(root, signal) {
      const control = new AbortController()
      const fs = new FileSystemSkillProvider(ctx, { signal: control.signal, invalidate() {} }, config([root]))
      try {
        const result = await fs.list({ signal })
        if (Array.isArray(result) && result.length === 1) return result[0].name
      } finally { control.abort(); await fs.dispose() }
    },
    async localNames(signal) {
      const skills = await ctx.skills.list({ signal })
      return new Set(skills.filter(skill => skill.provider !== providerName).map(skill => skill.name))
    },
  }
}
