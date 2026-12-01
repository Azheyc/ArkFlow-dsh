import { randomUUID } from 'node:crypto'
import { lstat, mkdir, mkdtemp, readFile, rm, rmdir } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { withFileLock, writeFileAtomic } from '@deepseek-ai/dsh-atomic-write'
import { resolveDshHome } from '@deepseek-ai/dsh-home-paths'
import { NovaError, ORIGIN, PREFIX } from './protocol.js'
import { checkedManifest, digest, maxZip, SkillSyncError, unchanged, unpackSkill } from './company-skill-package.js'

const hashPattern = /^sha256:[a-f0-9]{64}$/
const skillId = /^skl_[a-f0-9]{16}$/
const companyScope = /^company:[1-9]\d*$/
const reasons = new Set(['install_failed', 'download_failed', 'hash_mismatch', 'name_conflict', 'local_changes', 'unsupported'])
const fail = code => { throw new SkillSyncError(code) }
const validVersion = value => Number.isSafeInteger(value) && value > 0
const reasonOf = error => reasons.has(error?.code) ? error.code : 'install_failed'
const emptyView = () => ({ available: false, busy: false, skills: [], error: null })

async function jsonData(response) {
  const body = await response.json().catch(() => fail('download_failed'))
  if (body?.code !== 0 || !body.data) fail('download_failed')
  return body.data
}
function readCatalog(data) {
  if (data.schema_version !== 1 || !Array.isArray(data.skills)) fail('unsupported')
  const ids = new Set()
  for (const item of data.skills) {
    if (!skillId.test(item?.skill_id) || ids.has(item.skill_id) || typeof item.display_name !== 'string' ||
        (item.description !== undefined && typeof item.description !== 'string') ||
        !validVersion(item.current_version) || !hashPattern.test(item.package_hash) || !validVersion(item.size_bytes) ||
        !['automatic', 'on_demand'].includes(item.sync_mode)) fail('unsupported')
    ids.add(item.skill_id)
  }
  return data.skills
}
const saveState = (filename, data) => writeFileAtomic(filename, JSON.stringify(data), { mode: 0o600 })
function catalogRows(items, installed, errors = new Map()) {
  return items.map(item => ({ id: item.skill_id, name: item.display_name, description: item.description,
    mode: item.sync_mode, version: item.current_version, publisher: item.owner_display_name, category: item.category_name, isMine: item.is_mine, installed: installed[item.skill_id]?.version || null,
    error: errors.get(item.skill_id) || null }))
}
async function loadState(file) {
  let text
  try { text = await readFile(file, 'utf8') } catch (error) {
    if (error.code === 'ENOENT') return { installed: {}, receipt: null }
    throw error
  }
  const state = JSON.parse(text)
  if (!state.installed || typeof state.installed !== 'object' || Array.isArray(state.installed)) fail('install_failed')
  for (const [id, entry] of Object.entries(state.installed)) {
    if (!skillId.test(id) || !/^copy-[a-zA-Z0-9]{6}$/.test(entry.slot) || !validVersion(entry.version) ||
        !hashPattern.test(entry.hash) || typeof entry.name !== 'string') fail('install_failed')
    checkedManifest(entry.files)
  }
  return state
}

export function createCompanySkills({ account, runtime, root = join(resolveDshHome(), 'novaflow-company-skills'),
  fetcher = fetch, version = process.env.DSH_CLIENT_VERSION || 'development' }) {
  let active, inflight, disposed = false, view = emptyView()
  function reset() {
    active?.controller.abort()
    active = undefined
    inflight = undefined
    view = emptyView()
    runtime.mount([])
  }
  function observe(state) {
    const role = state.hasCredential && !account.signingOut && !account.disposed && state.account?.role
    if (disposed || typeof role !== 'string' || !/^enterprise:[1-9]\d*$/.test(role)) {
      if (active) reset()
      return
    }
    if (active?.role === role && active.generation === account.generation) return
    reset()
    active = { role, generation: account.generation, key: randomUUID(), controller: new AbortController() }
    view = { ...emptyView(), available: true, owner: active.key }
    void run()
  }
  async function request(session, path, body, prefix = '/skill-sync') {
    const token = await account.accessToken()
    session.controller.signal.throwIfAborted()
    const multipart = body instanceof FormData
    const response = await fetcher(ORIGIN + PREFIX + prefix + path, {
      headers: { Authorization: 'Bearer ' + token, ...(body && !multipart ? { 'Content-Type': 'application/json' } : {}) },
      method: body ? 'POST' : 'GET', body: multipart ? body : body && JSON.stringify(body), redirect: 'error',
      signal: AbortSignal.any([session.controller.signal, AbortSignal.timeout(45_000)]),
    }).catch(() => fail('download_failed'))
    if (!response.ok) {
      await response.body?.cancel()
      throw new SkillSyncError('download_failed', response.status)
    }
    return response
  }
  async function applyItem(session, dir, file, state, item, localNames, mount) {
    const id = item.skill_id, previous = state.installed[id], signal = session.controller.signal
    async function checkPrevious() {
      if (previous) {
        const slot = join(dir, previous.slot)
        if (!(await lstat(slot).catch(() => null))?.isDirectory() || !await unchanged(join(slot, 'skill'), previous.files)) fail('local_changes')
      }
      if (previous && localNames.has(previous.name)) fail('name_conflict')
    }
    await checkPrevious()
    if (previous?.hash === item.package_hash) {
      if (previous.version !== item.current_version) {
        signal.throwIfAborted()
        await saveState(file, { ...state, installed: { ...state.installed, [id]: { ...previous, version: item.current_version } } })
        previous.version = item.current_version
      }
      return
    }
    if (item.size_bytes > maxZip) fail('unsupported')
    const path = '/skills/' + id
    const detail = await jsonData(await request(session, path))
    const revision = detail.versions?.find(v => v.version === item.current_version)
    if (detail.skill_id !== id || revision?.package_hash !== item.package_hash || revision.size_bytes !== item.size_bytes) fail('hash_mismatch')
    const files = checkedManifest(revision.files)
    const slot = await mkdtemp(join(dir, 'copy-'))
    let committed = false
    try {
      const zip = await request(session, `${path}/versions/${item.current_version}/download`)
      await unpackSkill(zip, item, files, join(slot, 'skill'), signal)
      const name = await runtime.inspect(slot, signal)
      if (!name) fail('unsupported')
      if (localNames.has(name) || Object.entries(state.installed).some(([key, row]) => key !== id && row.name === name)) fail('name_conflict')
      await checkPrevious()
      signal.throwIfAborted()
      const entry = { slot: basename(slot), name, hash: item.package_hash, version: item.current_version, files }
      // Only the atomically persisted pointer exposes a validated directory to agents.
      const installed = { ...state.installed, [id]: entry }
      await saveState(file, { ...state, installed })
      committed = true
      state.installed = installed
      mount()
    } finally { if (!committed) await rm(slot, { recursive: true, force: true }) }
    if (previous) {
      const old = join(dir, previous.slot)
      const oldSkill = join(old, 'skill')
      if (await unchanged(oldSkill, previous.files)) {
        await rm(oldSkill, { recursive: true, force: true })
        // An extra file beside the previous skill belongs to the user.
        await rmdir(old).catch(error => { if (error.code !== 'ENOTEMPTY') throw error })
      }
    }
  }
  async function sync(session, selection, canRefetch = true) {
    const signal = session.controller.signal
    const memberCache = join(root, 'membership-' + digest(session.role) + '.json')
    let response, data
    try {
      response = await request(session, '/catalog')
      data = await jsonData(response)
    } catch (error) {
      signal.throwIfAborted()
      if ([401, 403].includes(error.status)) {
        runtime.mount([])
        view = { ...emptyView(), available: true, owner: session.key }
        session.scope = undefined
        await rm(memberCache, { force: true })
      } else if (!session.scope) {
        // The authenticated membership is stable across device grants. Only its own
        // last accepted company catalog can restore local skills during an outage.
        const text = await readFile(memberCache, 'utf8').catch(err => { if (err.code !== 'ENOENT') throw err })
        if (text) {
          const cached = JSON.parse(text), items = readCatalog(cached)
          if (!companyScope.test(cached.scope) || !hashPattern.test(cached.revision)) fail('install_failed')
          const dir = join(root, digest(session.role + '/' + cached.scope))
          const { installed } = await loadState(join(dir, 'state.json'))
          signal.throwIfAborted()
          runtime.mount(Object.values(installed).map(row => join(dir, row.slot)))
          session.scope = cached.scope
          view = { ...view, scope: cached.scope, revision: cached.revision, skills: catalogRows(items, installed) }
        }
      }
      throw error
    }
    const delivery = response.headers.get('x-novaflow-delivery')
    if (!companyScope.test(data.scope) || !hashPattern.test(data.revision) || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(delivery)) fail('unsupported')
    signal.throwIfAborted()
    if (session.scope !== data.scope) {
      if (session.scope) await rm(memberCache, { force: true })
      signal.throwIfAborted()
      runtime.mount([])
      view = { ...emptyView(), owner: session.key, available: true, busy: true }
      session.scope = data.scope
    }
    const dir = join(root, digest(session.role + '/' + data.scope)), file = join(dir, 'state.json')
    await mkdir(dir, { recursive: true, mode: 0o700 })
    let refetch = false
    await withFileLock(file, async () => {
      const state = await loadState(file)
      const mount = () => {
        signal.throwIfAborted()
        runtime.mount(Object.values(state.installed).map(row => join(dir, row.slot)))
      }
      mount()
      let items, error = null, manualError = null
      const errors = new Map()
      try { items = readCatalog(data) } catch (err) { error = reasonOf(err) }
      if (items) {
        if (items.length && session.metadataRevision !== data.revision) {
          const identity = await jsonData(await request(session, '/bootstrap', undefined, '/plugin'))
          session.canManage = identity.role === 'company_admin'
          const metadata = new Map(), seen = new Set()
          let cursor = ''
          do {
            const page = await jsonData(await request(session, '/skills?cursor=' + encodeURIComponent(cursor), undefined, '/plugin'))
            for (const skill of page.items) metadata.set(skill.skill_id, { owner_display_name: skill.owner_display_name, category_name: skill.category_name, category_id: skill.category_id, is_mine: skill.is_mine, source: skill.source, source_url: skill.source_url, license: skill.license, tags: skill.tags })
            cursor = page.next || ''
            if (seen.has(cursor)) fail('unsupported')
            seen.add(cursor)
          } while (cursor)
          signal.throwIfAborted()
          session.metadata = metadata
          session.metadataRevision = data.revision
        }
        items = items.map(item => ({ ...item, ...session.metadata?.get(item.skill_id) }))
        await saveState(memberCache, { schema_version: 1, scope: data.scope, revision: data.revision, skills: items })
        signal.throwIfAborted()
        const chosen = selection && items.find(row => row.skill_id === selection.id && row.current_version === selection.version &&
          selection.revision === data.revision && selection.owner === session.key && selection.scope === data.scope)
        if (selection && !chosen) manualError = 'catalog_changed'
        let localNames
        try { localNames = await runtime.localNames(signal) } catch { signal.throwIfAborted(); error = 'install_failed' }
        for (const item of items) {
          signal.throwIfAborted()
          if (item.sync_mode !== 'automatic' && item !== chosen) continue
          try {
            if (!localNames) fail('install_failed')
            await applyItem(session, dir, file, state, item, localNames, mount)
          } catch (err) {
            signal.throwIfAborted()
            const reason = reasonOf(err)
            errors.set(item.skill_id, reason)
            if (item.sync_mode === 'automatic') error ??= reason
            if ([403, 404].includes(err.status)) refetch = true
          }
        }
        mount()
      }
      view = { available: true, busy: true, owner: session.key, scope: data.scope, revision: data.revision,
        error: manualError || error, canManage: session.canManage === true, skills: items ? catalogRows(items, state.installed, errors) : view.skills }
      const previous = state.receipt?.delivery_id === delivery ? state.receipt : null
      const status = error ? 'failed' : 'success'
      const same = previous && previous.status === status && previous.reason === (error || undefined) && previous.client_version === version
      const receipt = same ? previous : { revision: data.revision, delivery_id: delivery, sequence: (previous?.sequence || 0) + 1,
        client_version: version, status, ...(error ? { reason: error } : {}) }
      if (!same) { state.receipt = receipt; await saveState(file, state) }
      if (!(refetch && canRefetch)) {
        try {
          const reply = await jsonData(await request(session, '/receipts', receipt))
          if (reply.accepted !== true) fail('receipt_failed')
        } catch (err) {
          signal.throwIfAborted()
          if (err.status === 409) refetch = true
          view = { ...view, error: view.error || 'receipt_failed' }
        }
      }
    }, { signal })
    if (refetch && canRefetch) await sync(session, selection, false)
  }
  function run(selection) {
    const session = active
    if (!session) return Promise.resolve(view)
    if (inflight) return selection ? inflight.then(() => active === session ? run(selection) : emptyView()) : inflight
    view = { ...view, busy: true, error: null }
    inflight = sync(session, selection).catch(error => {
      if (active === session) view = { ...view, error: error.status === 403 ? 'access_denied' : reasonOf(error) }
    }).finally(() => {
      if (active === session) { view = { ...view, busy: false }; inflight = undefined }
    }).then(() => active === session ? view : emptyView())
    return inflight
  }
  return {
    observe, refresh: () => run(), state: () => view,
    async share(action, input) {
      const session = active
      if (!session?.scope || input.owner !== session.key || input.scope !== session.scope) throw new NovaError('catalog_changed')
      const signal = session.controller.signal
      if (action === 'sources') return { names: await runtime.sources(signal) }
      if (action === 'preview') {
        const target = input.id && view.skills.find(skill => skill.id === input.id && skill.version === input.version)
        if (input.id && !target) throw new NovaError('catalog_changed')
        if (target && !target.isMine && !session.canManage) throw new NovaError('access_denied')
        const snapshot = await runtime.preview(input.name, signal)
        signal.throwIfAborted()
        const ticket = randomUUID()
        session.draft = { ...snapshot, ticket, target, scope: session.scope }
        return { ticket, files: snapshot.files, name: snapshot.name }
      }
      const draft = session.draft
      if (action !== 'publish' || !draft || input.ticket !== draft.ticket || session.scope !== draft.scope) throw new NovaError('catalog_changed')
      const form = new FormData()
      form.set('idempotency_key', draft.ticket)
      form.set('package', new Blob([draft.bytes], { type: 'application/zip' }), 'skill.zip')
      if (draft.target) {
        form.set('expected_version', String(draft.target.version))
        form.set('display_name', draft.target.name)
        form.set('description', draft.target.description || '')
        const meta = session.metadata?.get(draft.target.id)
        for (const field of ['category_id', 'source', 'source_url', 'license']) if (meta?.[field]) form.set(field, meta[field])
        for (const tag of meta?.tags || []) form.append('tags', tag)
      }
      else { form.set('display_name', draft.name); form.set('description', draft.description) }
      try { await jsonData(await request(session, draft.target ? '/skills/' + draft.target.id + '/versions' : '/contributions', form)) }
      catch (error) { throw new NovaError(error.status === 409 ? 'catalog_changed' : error.status === 403 ? 'access_denied' : 'upload_failed') }
      signal.throwIfAborted()
      if (session.draft === draft) session.draft = undefined
      if (inflight) await inflight
      return active === session ? run() : emptyView()
    },
    install(input) {
      if (!active || input.owner !== active.key || !skillId.test(input.id) || !validVersion(input.version) ||
          !companyScope.test(input.scope) || !hashPattern.test(input.revision)) throw new NovaError('catalog_changed')
      return run(input)
    },
    dispose() { disposed = true; reset() },
  }
}
