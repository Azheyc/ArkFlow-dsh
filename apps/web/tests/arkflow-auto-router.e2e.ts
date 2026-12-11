import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { dump, load } from 'js-yaml'
import { chromium, type Page } from 'playwright'
import { expect, it, vi } from 'vitest'
import { DesktopHostProcess } from '../../desktop/src/host-process.ts'
import { prepareDesktopHome } from '../../desktop/tests/harness.ts'
import { writeComposerDraft, ZH_BROWSER_LOCALE } from './support.ts'

// The fixture is emitted by the local platform billing acceptance run. Only
// its loopback platform and disposable device credential enter this Host.
const fixture = process.env.ARKFLOW_ROUTER_LOCAL_FIXTURE
const packageId = '@zrxparley/dsh-jev-harness'
const cases = [
  ['操作浏览器打开页面', 'gpt-6.2-sol'],
  ['给我 CAD 重建方案', 'claude-opus-5-5'],
  ['按方案改图，编辑 CAD', 'gpt-6.2-astra'],
  ['撰写新品宣传文案', 'claude-sonnet-5-5'],
] as const

it.skipIf(!fixture)('routes four desktop turns through a device-authenticated loopback platform', async () => {
  const local = JSON.parse(readFileSync(fixture!, 'utf8'))
  if (new URL(local.origin).hostname !== '127.0.0.1') throw new Error('Expected a local billing fixture')
  const root = mkdtempSync(join(tmpdir(), 'arkflow-router-'))
  let host: DesktopHostProcess | undefined
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined
  let page: Page | undefined
  const cdp = process.env.ARKFLOW_ROUTER_ELECTRON_CDP
  try {
    const { project, home, paths } = await prepareDesktopHome(root)
    const file = join(paths.profile, 'package.json')
    const manifest = JSON.parse(readFileSync(file, 'utf8'))
    expect(manifest.dsh.profile.bundles).toContain(packageId)
    expect(manifest.dependencies[packageId]).toMatch(/^link:\.\/\.novaflow-bundled\//)
    const overlay = join(paths.profile, 'cordis.patch.yml')
    const rows = load(readFileSync(overlay, 'utf8')) as unknown[]
    rows.push({ id: 'bili-native', disabled: true }, { id: 'workspace-controller', config: { documentsDirectory: join(root,'Documents') } })
    writeFileSync(overlay, dump(rows))
    writeFileSync(join(home, '.credentials.yaml'), dump({ version: 1, refs: {}, records: { 'novaflow-account/creator': { kind: 'grant', payload: local.grant } } }), { mode: 0o600 })
    const preload = join(root, 'fixture.mjs')
    writeFileSync(preload, `const original = globalThis.fetch; globalThis.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      if (url.origin === 'https://www.ycnovaflow.vip' && ['/v1/messages','/v1/responses'].includes(url.pathname)) await new Promise(resolve => setTimeout(resolve, 1200));
      if (url.origin === 'https://www.ycnovaflow.vip') return original(${JSON.stringify(local.origin)} + url.pathname + url.search, init);
      if (!['127.0.0.1','localhost'].includes(url.hostname)) throw new Error('External destination disabled');
      return original(input, init);
    }`)
    host = new DesktopHostProcess(process.execPath, project, paths.profile, undefined, {
      ...process.env, DSH_AGENTS_HOME: join(root, 'agents'),
      NODE_OPTIONS: `--import=${pathToFileURL(preload).href}`,
    })
    const { url } = await host.start()
    browser = cdp ? await chromium.connectOverCDP(cdp) : await chromium.launch()
    const context = cdp ? browser.contexts()[0]! : await browser.newContext({ locale: ZH_BROWSER_LOCALE })
    if (cdp) {
      const marker = `about:blank#arkflow-router-${process.pid}`
      const main = await (await fetch('http://127.0.0.1:9329/json/list')).json() as Array<{ webSocketDebuggerUrl:string }>
      const socket = new WebSocket(main[0]!.webSocketDebuggerUrl)
      try {
        await new Promise<void>((resolve, reject) => {
          socket.onopen = () => socket.send(JSON.stringify({ id:1,method:'Runtime.evaluate',params:{
            expression:`(async()=>{const {app,BrowserWindow}=process.getBuiltinModule('node:module').createRequire(process.execPath)('electron'); if(app.name!=='ArkFlow Dev') throw Error('Expected development app'); const w=new BrowserWindow({show:false,webPreferences:{partition:'arkflow-router-${process.pid}',sandbox:true,contextIsolation:true,nodeIntegration:false}}); await w.loadURL(${JSON.stringify(marker)}); return w.id})()`,
            awaitPromise:true, returnByValue:true,
          } }))
          socket.onmessage = (event) => { const msg=JSON.parse(String(event.data)); if(msg.id===1) { if(msg.result?.exceptionDetails||msg.error) reject(new Error('Unable to create isolated development window')); else resolve() } }
          socket.onerror = () => reject(new Error('Development app inspector unavailable'))
        })
        await expect.poll(() => browser!.contexts().flatMap(ctx => ctx.pages()).some(p => p.url()===marker)).toBe(true)
        page = browser.contexts().flatMap(ctx => ctx.pages()).find(p => p.url()===marker)!
      } finally { socket.close() }
    } else page = await context.newPage()
    await page.addInitScript(() => { Object.defineProperty(globalThis, 'dshDesktop', { value: { protocolVersion: 1 } }) })
    await page.goto(url)
    const model = page.getByRole('button', { name: /选择模型|Select model/i })
    await model.click({ timeout:20000 })
    const manual = page.getByRole('menuitem', { name: /^(模型|Model)/ }).first()
    const auto = page.getByRole('switch', { name: '自动模型路由', exact: true })
    const notice = page.getByRole('dialog', { name: '自动模型路由' })
    const help = page.getByRole('menuitem', { name: '查看选模规则' })
    const tip = page.getByRole('tooltip').filter({ hasText: '复杂执行用 Astra' })
    await auto.waitFor()
    expect(await auto.evaluate(el => el.previousElementSibling?.matches('button') ?? false)).toBe(false)
    const initialState = await auto.getAttribute('aria-checked')
    expect(await tip.count()).toBe(0)
    await help.hover(); await tip.waitFor()
    await manual.hover(); await tip.waitFor({ state:'hidden' })
    await help.click(); await tip.waitFor()
    expect(await auto.getAttribute('aria-checked')).toBe(initialState)
    expect(await notice.count()).toBe(0)
    await page.keyboard.press('Escape')
    await auto.focus(); await page.keyboard.press('ArrowDown'); await tip.waitFor()
    expect(await help.evaluate(el => el === document.activeElement)).toBe(true)
    await page.keyboard.press('ArrowDown'); await tip.waitFor({ state:'hidden' })
    expect(await auto.innerText()).not.toMatch(/倍率|×/)
    if (await auto.getAttribute('aria-checked') === 'true') await auto.click()
    else await manual.click()
    expect(await auto.count()).toBe(0)
    await page.getByRole('menuitemradio', { name: 'gpt-6.2-sol', exact: true }).first().click()
    await expect.poll(() => model.getAttribute('aria-expanded')).toBe('false')
    const input = page.locator('[data-composer-input][contenteditable="true"]')
    await model.click(); await auto.click()
    await notice.getByRole('button', { name: '关闭' }).click()
    await expect.poll(() => model.getAttribute('aria-label')).toContain('gpt-6.2-sol')
    await auto.click()
    expect(await notice.getByRole('term').allTextContents()).toEqual(['如何选择模型', '如何计费'])
    expect(await notice.innerText()).toContain('每条新指令会额外产生一次模型选择费用')
    expect(await notice.innerText()).toContain('额度消耗可能较高')
    expect(await notice.innerText()).not.toMatch(/倍率|×/)
    await notice.getByRole('button', { name: '确认' }).click()
    await expect.poll(() => model.getAttribute('aria-label')).toContain('自动模型路由')
    expect(await model.getAttribute('aria-expanded')).toBe('true')
    expect(await manual.getAttribute('aria-disabled')).toBe('true')
    await manual.click({ force:true })
    await page.getByText('请先关闭「自动模型路由」，再手动选择', { exact:true }).waitFor()
    expect(await auto.getAttribute('aria-checked')).toBe('true')
    await auto.click()
    await expect.poll(() => model.getAttribute('aria-label')).toContain('gpt-6.2-sol')
    expect(await model.getAttribute('aria-expanded')).toBe('true')
    expect(await manual.isEnabled()).toBe(true)
    await auto.click()
    await notice.getByRole('button', { name: '以后都不再显示' }).click()
    await expect.poll(() => model.getAttribute('aria-label')).toContain('自动模型路由')
    await auto.click()
    await expect.poll(() => model.getAttribute('aria-label')).toContain('gpt-6.2-sol')
    expect(await model.getAttribute('aria-expanded')).toBe('true')
    await auto.click()
    expect(await notice.count()).toBe(0)
    await expect.poll(() => auto.getAttribute('aria-checked')).toBe('true')
    expect(await model.getAttribute('aria-expanded')).toBe('true')
    for (const [text, expected] of cases) {
      await writeComposerDraft(page, input, text); await input.press('Enter')
      const liveModel = page.locator('[data-chat-running] [data-execution-model]')
      await expect.poll(() => liveModel.allTextContents(), { timeout: 12000 }).toEqual([expected])
      if (process.env.ARKFLOW_ROUTER_SCREENSHOT && text === cases[0]![0]) await page.locator('[data-chat-running]').screenshot({ path:process.env.ARKFLOW_ROUTER_SCREENSHOT + '.running.png' })
      await expect.poll(async () => page!.evaluate(async () => {
        const response = await fetch('/api/arkflow-router/history')
        if (!response.ok) return `HTTP ${response.status}`
        const [row] = await response.json();return row && { model:row.model,success:row.success,source:row.source }
      }), { timeout: 20000 }).toEqual({ model:expected,success:true,source:'jev' })
      await expect.poll(()=>page!.getByText('ok',{ exact:true }).count()).toBeGreaterThan(0)
      await expect.poll(() => page!.locator('[data-turn-tail] [data-execution-model]').last().textContent()).toBe(expected)
    }
    await page.reload()
    await expect.poll(() => page!.locator('[data-turn-tail] [data-execution-model]').allTextContents(), { timeout:15000 }).toEqual(cases.map(([, model]) => model))
    if (process.env.ARKFLOW_ROUTER_SCREENSHOT) await page.locator('[data-turn-tail]').last().screenshot({ path:process.env.ARKFLOW_ROUTER_SCREENSHOT + '.completed.png' })
    if (process.env.ARKFLOW_ROUTER_SCREENSHOT) await page.screenshot({ path:process.env.ARKFLOW_ROUTER_SCREENSHOT as `${string}.png` })
    const newSession = page.getByRole('button', { name: /^(新建会话|New session)$/i }).first()
    const sidebarOpener = page.getByRole('button', { name: /^(打开侧边栏|Open sidebar)$/i }).first()
    await newSession.or(sidebarOpener).first().waitFor()
    if (!await newSession.isVisible()) await sidebarOpener.click()
    await newSession.click()
    await expect.poll(() => page!.locator('[data-turn-tail]').count()).toBe(0)
    await model.click()
    if (await auto.getAttribute('aria-checked') === 'true') await auto.click()
    else await manual.click()
    await page.getByRole('menuitemradio', { name: 'gpt-6.2-sol', exact: true }).first().click()
    await expect.poll(() => model.getAttribute('aria-expanded')).toBe('false')
    await writeComposerDraft(page, input, '手动模型测试'); await input.press('Enter')
    await page.locator('[data-chat-running]').waitFor()
    expect(await page.locator('[data-chat-running] [data-execution-model]').count()).toBe(0)
    await page.locator('[data-turn-tail] [data-clock="end"]').first().waitFor()
    expect(await page.locator('[data-turn-tail] [data-execution-model]').count()).toBe(0)
    await model.click(); await auto.click()
    await expect.poll(() => model.getAttribute('aria-label')).toContain('自动模型路由')
    await writeComposerDraft(page, input, cases[0][0]); await input.press('Enter')
    await expect.poll(() => page!.locator('[data-chat-running] [data-execution-model]').allTextContents(), { timeout: 12000 }).toEqual([cases[0][1]])
    await expect.poll(() => page!.locator('[data-turn-tail] [data-execution-model]').allTextContents(), { timeout: 12000 }).toEqual([cases[0][1]])
  } catch (error) {
    if (page) console.error('Isolated window:', (await page.locator('body').innerText()).slice(0, 1800))
    throw error
  } finally {
    await page?.close()
    if (!cdp) await browser?.close()
    await host?.stop()
    vi.unstubAllEnvs()
    rmSync(root, { recursive: true, force: true })
  }
}, 150_000)
