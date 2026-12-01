import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'
import { zipSync } from 'fflate'
import { createCompanySkills } from '../src/company-skills.js'
import { checkedManifest, digest } from '../src/company-skill-package.js'
import { companySkillRuntime } from '../src/company-skill-runtime.js'

const id = n => `skl_${String(n).padStart(16, '0')}`
function skill(n, version, mode) {
  const name = `company-${n}`
  const content = Buffer.from(`---\nname: ${name}\ndescription: A test skill\n---\nbody ${version}`)
  const archive = zipSync({ 'SKILL.md': content, 'resources/note': Buffer.from('note') })
  const item = { skill_id: id(n), display_name: name, slug: name, description: 'Description', sync_mode: mode,
    current_version: version, size_bytes: archive.length, package_hash: 'sha256:' + digest(archive) }
  const detail = { ...item, versions: [{ package_hash: item.package_hash, size_bytes: item.size_bytes, version,
    files: [{ path: 'SKILL.md', size: content.length, sha256: digest(content) }, { path: 'resources/note', size: 4, sha256: digest('note') }] }] }
  return { archive, item, detail }
}
async function setup(t) {
  const root = await mkdtemp(join(tmpdir(), 'nf-company-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const receipts = [], downloads = [], local = new Set()
  const config = { skills: [skill(1, 1, 'automatic'), skill(2, 1, 'on_demand')], scope: 'company:3', schema: 1 }
  const account = { generation: 0, accessToken: async () => 'fixture' }
  let delivery, lastRevision, mounted, receiptStatus = 200
  const ctx = { get() {}, logger: { warn() {} }, skills: {
    list: async () => [...local].map(name => ({ name, provider: 'local' })),
    registerProvider(factory) {
      const controller = new AbortController()
      mounted = factory({ signal: controller.signal, invalidate() {} })
      return () => { mounted = undefined; controller.abort() }
    },
  } }
  const fetcher = async (url, options) => {
    const path = new URL(url).pathname.split('/skill-sync')[1]
    assert.equal(options.headers.Authorization, 'Bearer fixture')
    const json = (data, headers) => Response.json({ code: 0, data }, { headers })
    if (url.includes('/plugin/bootstrap')) return json({ role: 'member' })
    if (url.includes('/plugin/skills?')) return json({ items: config.skills.map(row => ({ ...row.item, owner_display_name: '分享者', is_mine: true })) })
    if (path === '/catalog') {
      if (config.catalogStatus) return new Response('', { status: config.catalogStatus })
      const skills = config.skills.map(s => s.item), revision = 'sha256:' + digest(JSON.stringify([skills, config.scope, config.schema]))
      if (lastRevision !== revision) { delivery = randomUUID(); lastRevision = revision }
      return json({ schema_version: config.schema, scope: config.scope, revision, skills }, { 'x-novaflow-delivery': delivery })
    }
    if (path === '/receipts') {
      receipts.push(JSON.parse(options.body))
      return receiptStatus === 200 ? json({ accepted: true }) : new Response('', { status: receiptStatus })
    }
    const row = config.skills.find(s => s.item.skill_id === path.split('/')[2])
    if (!row) return new Response('', { status: 404 })
    if (path.endsWith('/download')) {
      downloads.push(row.item.skill_id)
      await config.delay?.()
      if (config.denied) return new Response('', { status: 403 })
      return new Response(row.archive, { headers: { 'content-length': String(row.item.size_bytes), 'x-novaflow-package-hash': row.item.package_hash } })
    }
    return json(row.detail)
  }
  const make = () => createCompanySkills({ account, root, runtime: companySkillRuntime(ctx), fetcher, version: '1.2' })
  const service = make()
  t.after(() => service.dispose())
  const login = (instance = service, role = 'enterprise:12') => instance.observe({ hasCredential: true, account: { role } })
  return { service, make, login, config, local, receipts, downloads, receiptStatus: value => { receiptStatus = value },
    entries: async () => mounted ? mounted.list({}) : [],
    install: (view, n = 2) => service.install({ owner: view.owner, scope: view.scope, revision: view.revision, id: id(n), version: view.skills.find(s => s.id === id(n)).version }) }
}

test('automatic install, on-demand selection, update, withdrawal and sign-out reach the filesystem provider', async t => {
  const f = await setup(t)
  f.login()
  let view = await f.service.refresh()
  assert.equal(view.error, null)
  assert.deepEqual(view.skills.map(s => s.installed), [1, null])
  assert.deepEqual(f.downloads, [id(1)])
  assert.equal(f.receipts.at(-1).status, 'success')
  view = await f.install(view)
  assert.deepEqual(view.skills.map(s => s.installed), [1, 1])
  f.config.skills = [skill(1, 2, 'automatic')]
  view = await f.service.refresh()
  assert.equal(view.skills[0].installed, 2)
  const entries = await f.entries()
  assert.deepEqual(entries.map(s => s.name).sort(), ['company-1', 'company-2'])
  assert.match(await readFile(entries.find(s => s.name === 'company-1').path, 'utf8'), /body 2$/)
  f.config.skills = [skill(1, 3, 'on_demand')]
  assert.equal((await f.service.refresh()).skills[0].installed, 2)
  f.service.observe({ hasCredential: false })
  assert.deepEqual(await f.entries(), [])
  assert.throws(() => f.install(view, 1), /catalog_changed/)
  f.login(f.service, 'enterprise:39'); f.config.scope = 'company:4'
  assert.equal((await f.service.refresh()).skills[0].installed, null)
})

test('same-name and local edits persist, recover with increasing receipts and retry identical delivery across restart', async t => {
  const f = await setup(t)
  f.local.add('company-1'); f.login()
  assert.equal((await f.service.refresh()).skills[0].error, 'name_conflict')
  assert.equal(f.receipts.at(-1).sequence, 1)
  f.local.clear(); f.receiptStatus(503)
  assert.equal((await f.service.refresh()).error, 'receipt_failed')
  const receipt = f.receipts.at(-1)
  assert.equal(receipt.sequence, 2); assert.equal(receipt.status, 'success')
  f.service.dispose(); f.receiptStatus(200)
  const again = f.make(); t.after(() => again.dispose()); f.login(again)
  await again.refresh(); assert.deepEqual(f.receipts.at(-1), receipt)
  const path = (await f.entries())[0].path
  await writeFile(path, 'local edit')
  f.config.skills[0] = skill(1, 2, 'automatic')
  assert.equal((await again.refresh()).error, 'local_changes')
  assert.equal(await readFile(path, 'utf8'), 'local edit')
  assert.equal(f.receipts.at(-1).reason, 'local_changes')
})

test('integrity errors and unsupported catalogs preserve the last verified skill; denied downloads re-read the catalog', async t => {
  const f = await setup(t); f.login(); await f.service.refresh()
  const path = (await f.entries())[0].path
  const bad = skill(1, 2, 'automatic'); bad.archive[0] ^= 1; f.config.skills[0] = bad
  assert.equal((await f.service.refresh()).error, 'hash_mismatch')
  f.config.skills[0] = skill(1, 2, 'automatic')
  f.config.skills[0].detail.versions[0].files[0].sha256 = digest('incorrect')
  assert.equal((await f.service.refresh()).error, 'hash_mismatch')
  f.config.denied = true
  const count = f.downloads.length
  assert.equal((await f.service.refresh()).error, 'download_failed')
  assert.equal(f.downloads.length - count, 2)
  f.config.schema = 2
  assert.equal((await f.service.refresh()).error, 'unsupported')
  assert.equal(f.receipts.at(-1).reason, 'unsupported')
  assert.match(await readFile(path, 'utf8'), /body 1$/)
})

test('changing accounts while a download is outstanding cannot mount a stale skill or send its receipt', async t => {
  const f = await setup(t), started = Promise.withResolvers(), resume = Promise.withResolvers()
  f.config.delay = () => { started.resolve(); return resume.promise }
  f.login(); const pending = f.service.refresh(); await started.promise
  f.service.observe({ hasCredential: false }); resume.resolve(); await pending
  assert.equal(f.service.state().available, false); assert.deepEqual(await f.entries(), []); assert.deepEqual(f.receipts, [])
})

test('manifest paths reject traversal, case and directory collisions across platforms', () => {
  for (const path of ['../SKILL.md', 'skill.md', 'SKILL.md/x', 'c:shortcut', 'NUL', 'x\\y', '/escape']) {
    const files = ['SKILL.md', path].map(path => ({ path, size: 1, sha256: digest('x') }))
    assert.throws(() => checkedManifest(files), /hash_mismatch/)
  }
})

test('a catalog outage after restart retains the verified membership catalog; revoked access withdraws it', async t => {
  const f = await setup(t); f.login(); await f.service.refresh(); f.service.dispose()
  const again = f.make(); t.after(() => again.dispose())
  f.config.catalogStatus = 503; f.login(again)
  let view = await again.refresh()
  assert.equal(view.error, 'download_failed'); assert.equal(view.skills[0].installed, 1)
  assert.equal((await f.entries())[0].name, 'company-1')
  f.config.catalogStatus = 403; view = await again.refresh()
  assert.equal(view.error, 'access_denied'); assert.deepEqual(view.skills, []); assert.deepEqual(await f.entries(), [])
  f.config.catalogStatus = 503; await again.refresh(); assert.deepEqual(await f.entries(), [])
})

test('a changed on-demand selection never installs a different version on the employee’s behalf', async t => {
  const f = await setup(t); f.login(); const old = await f.service.refresh()
  f.config.skills[1] = skill(2, 2, 'on_demand')
  const view = await f.install(old)
  assert.equal(view.error, 'catalog_changed'); assert.equal(view.skills[1].installed, null)
  assert.deepEqual(f.downloads, [id(1)])
})
