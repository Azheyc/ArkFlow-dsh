import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { dump, load } from 'js-yaml'
import { chromium } from 'playwright'
import { expect, it, vi } from 'vitest'
import { desktopClientMetadata } from '../../desktop/src/client-metadata.ts'
import { DesktopHostProcess } from '../../desktop/src/host-process.ts'
import { authenticateWebHost } from '../../desktop/src/web-document.ts'
import { connectDesktopWelcome } from '../../desktop/src/welcome-backend.ts'
import { builtHost, prepareDesktopHome } from '../../desktop/tests/harness.ts'
import { writeComposerDraft, ZH_BROWSER_LOCALE } from './support.ts'

const issuer = 'https://www.ycnovaflow.vip'
const prefix = '/api/novaflow/v1'
const secret = 'private-provider-details'
const accountBalance = '账户余额不足'
const unavailable = '模型服务暂时不可用，请稍后重试'
const invalidKey = 'API 密钥无效'
const wallet = { type: 'new_api_error', code: 'insufficient_user_quota', message: '用户额度不足' }
const upstream = { type: 'new_api_error', code: 'do_request_failed', message: secret }

const scenarios = [
  { status: 403, body: { error: wallet }, code: 'ACCOUNT_BALANCE_INSUFFICIENT', label: accountBalance },
  { frame: { type: 'error', code: wallet.code, message: wallet.message }, code: 'ACCOUNT_BALANCE_INSUFFICIENT', label: accountBalance },
  { status: 500, body: { error: upstream }, code: 'ARKFLOW_MODEL_UNAVAILABLE', label: unavailable },
  { frame: { type: 'response.failed', response: { status: 'failed', error: upstream } }, code: 'ARKFLOW_MODEL_UNAVAILABLE', label: unavailable },
  { status: 401, body: { error: { type: 'upstream_error', code: 'invalid_api_key', message: secret } }, code: 'ARKFLOW_MODEL_UNAVAILABLE', label: unavailable },
  { status: 403, body: { reason: 'DESKTOP_ACCESS_FORBIDDEN' }, code: 'ARKFLOW_ACCESS_FORBIDDEN', label: '当前账户无权使用所选模型或分组' },
  { status: 401, body: { error: { type: 'new_api_error', code: '', message: '无效的令牌' } }, code: 'AUTH', label: invalidKey, apiKey: true },
  { status: 401, body: { reason: 'DESKTOP_AUTHORIZATION_INVALID' }, code: 'ARKFLOW_AUTHORIZATION_INVALID', label: 'ArkFlow 登录已失效，请重新登录' },
] as const

it.skipIf(!existsSync(builtHost))('shows the source of ArkFlow HTTP and SSE failures in actual conversations', async () => {
  const root = mkdtempSync(join(tmpdir(), 'arkflow-model-failures-'))
  let scenario: typeof scenarios[number] = scenarios[0]
  let callback = ''
  const requests: Array<{ path: string; authorization: string | undefined }> = []
  const access = `nfds_${'a'.repeat(43)}`
  const apiKey = 'arkflow-api-key-fixture'
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = []
    for await (const chunk of req) chunks.push(chunk)
    const text = Buffer.concat(chunks).toString('utf8')
    if (req.url === '/v1/responses') {
      requests.push({ path: req.url, authorization: req.headers.authorization })
      if ('frame' in scenario) {
        res.writeHead(200, { 'content-type': 'text/event-stream' })
        res.write(': ping\n\n')
        res.end(`event: ${scenario.frame.type}\ndata: ${JSON.stringify(scenario.frame)}\n\n`)
      } else res.writeHead(scenario.status, { 'content-type': 'application/json' }).end(JSON.stringify(scenario.body))
      return
    }
    let data: unknown
    switch (req.url) {
      case `${prefix}/desktop/auth/start`: {
        const input = JSON.parse(text)
        callback = `${input.redirect_uri}?${new URLSearchParams({ code: `nfdc_${'c'.repeat(43)}`, state: input.state, iss: issuer })}`
        data = { request_id: 'fixture', authorize_url: `${issuer}/desktop/authorize?request=fixture`, expires_in: 600 }
        break
      }
      case `${prefix}/desktop/auth/exchange`:
        data = { token_type: 'Bearer', access_token: access, refresh_token: `nfdr_${'r'.repeat(43)}`, session_id: `nfdev_${'s'.repeat(43)}`, expires_in: 900, refresh_expires_in: 2592000 }
        break
      case `${prefix}/creator/bootstrap`: data = { user_id: 7, display_name: 'Fixture user', identity_scope: 'personal' }; break
      case `${prefix}/creator/models`: data = { items: [{ model_id: 'gpt-6.2-sol', group_id: '[gpt]稳定分组', kind: 'text', supported_endpoint_types: ['openai-response'] }] }; break
      default: res.writeHead(404).end(); return
    }
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ code: 0, data }))
  })
  let host: DesktopHostProcess | undefined
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined
  try {
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('Expected a loopback listener')
    const origin = `http://127.0.0.1:${address.port}`
    const { project, paths } = await prepareDesktopHome(root)
    const preload = join(root, 'mock-platform.mjs')
    writeFileSync(preload, `const original = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.origin === ${JSON.stringify(issuer)}) return original(${JSON.stringify(origin)} + url.pathname + url.search, init);
  if (url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') throw new Error('External requests disabled in this test');
  return original(input, init);
};\n`)
    const config = join(paths.profile, 'cordis.patch.yml')
    const rows = load(readFileSync(config, 'utf8'))
    if (!Array.isArray(rows)) throw new Error('Expected a profile overlay sequence')
    // The compression proxy runs in a separate process outside this fetch fixture.
    rows.push({ id: 'bili-native', disabled: true })
    rows.push({ id: 'workspace-controller', config: { documentsDirectory: join(root, 'Documents') } })
    rows.push({ id: 'llm-pi-ai', config: { providers: { 'fixture-api-key': {
      api: 'openai-responses', baseURL: `${origin}/v1`, apiKeyEnv: 'ARKFLOW_FIXTURE_API_KEY',
      models: [{ id: 'fixture-key-model', name: 'Fixture API Key Model' }],
    } } } })
    writeFileSync(config, dump(rows))
    host = new DesktopHostProcess(process.execPath, project, paths.profile, undefined, {
      ...process.env, DSH_AGENTS_HOME: join(root, 'agents'),
      NODE_OPTIONS: `--import=${pathToFileURL(preload).href}`, ARKFLOW_FIXTURE_API_KEY: apiKey,
    })
    const { url } = await host.start()
    const account = connectDesktopWelcome(url, await authenticateWebHost(url))
    await account.account.start(desktopClientMetadata('zh-CN'))
    expect((await fetch(callback)).status).toBe(200)
    expect(await account.read()).toMatchObject({ loggedIn: true })

    browser = await chromium.launch()
    const page = await browser.newPage({ locale: ZH_BROWSER_LOCALE })
    await page.addInitScript(() => { Object.defineProperty(globalThis, 'dshDesktop', { value: { protocolVersion: 1 } }) })
    await page.goto(url)
    const model = page.getByRole('button', { name: /^选择模型/ })
    const input = page.locator('[data-composer-input][contenteditable="true"]')
    await model.waitFor({ timeout: 15_000 })
    for (const [index, next] of scenarios.entries()) {
      scenario = next
      const modelName = 'apiKey' in next ? 'Fixture API Key Model' : 'gpt-6.2-sol'
      const current = await model.getAttribute('aria-label')
      if (!current?.includes(modelName)) {
        await model.click()
        await page.getByRole('menuitem', { name: /^模型/ }).click()
        await page.getByRole('menuitemradio', { name: modelName, exact: true }).click()
      }
      await expect.poll(() => model.getAttribute('aria-label')).toContain(modelName)
      const before = requests.length
      const feedback = page.getByRole('status').filter({ hasText: new RegExp(`\\b${next.code}\\b`) })
      const previousFailures = await feedback.count()
      await writeComposerDraft(page, input, `测试 ${index + 1}`)
      await input.press('Enter')
      await expect.poll(async () => ({ called: requests.length > before, failures: await feedback.count(), status: await page.getByRole('status').allTextContents() }), { timeout: 15_000, message: `Turn ${index + 1}` })
        .toEqual({ called: true, failures: previousFailures + 1, status: expect.arrayContaining([expect.stringContaining(next.label)]) })
      expect(requests[before]?.authorization).toBe(`Bearer ${'apiKey' in next ? apiKey : access}`)
      expect(await page.getByText(secret).count()).toBe(0)
      expect((await account.read()).loggedIn).toBe(next.code !== 'ARKFLOW_AUTHORIZATION_INVALID')
    }
  } finally {
    await browser?.close()
    await host?.stop()
    await new Promise<void>((resolve) => { server.close(() => resolve()); server.closeAllConnections() })
    vi.unstubAllEnvs()
    rmSync(root, { recursive: true, force: true })
  }
}, 120_000)
