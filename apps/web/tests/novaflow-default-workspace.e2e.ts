import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { dump, load } from 'js-yaml'
import { chromium, type Browser, type Response } from 'playwright'
import { expect, it, vi } from 'vitest'
import { DesktopHostProcess } from '../../desktop/src/host-process.ts'
import { builtHost, prepareDesktopHome } from '../../desktop/tests/harness.ts'
import { newEnglishPage } from './support.ts'

function isTeamState(response: Response, bootstrap?: boolean): boolean {
  const request = response.request()
  if (new URL(response.url()).pathname !== '/api/bot' || request.method() !== 'POST') return false
  const body = request.postDataJSON() as { endpoint?: string; payload?: { bootstrap?: boolean } } | null
  return body?.endpoint === 'state' && (bootstrap === undefined || body.payload?.bootstrap === bootstrap)
}

const settle = { timeout: 15_000 }

it.skipIf(!existsSync(builtHost))('starts in the default workspace and switches to team mode and back', async () => {
  const root = mkdtempSync(join(tmpdir(), 'novaflow-default-workspace-'))
  let host: DesktopHostProcess | undefined
  let browser: Browser | undefined
  try {
    const { project, paths } = await prepareDesktopHome(root)
    const documents = join(root, 'Documents')
    const patch = join(paths.profile, 'cordis.patch.yml')
    const rows = load(readFileSync(patch, 'utf8'))
    if (!Array.isArray(rows)) throw new Error('Expected a profile overlay sequence')
    rows.push({ id: 'workspace-controller', config: { documentsDirectory: documents } })
    rows.push({ id: 'ui-settings', config: { enabled: true } })
    writeFileSync(patch, dump(rows))
    host = new DesktopHostProcess(process.execPath, project, paths.profile)
    const { url } = await host.start()
    browser = await chromium.launch()
    const page = await newEnglishPage(browser)
    const updateChecks: string[] = []
    page.on('request', (request) => {
      if (new URL(request.url()).pathname !== '/api/bot' || request.method() !== 'POST') return
      const body = request.postDataJSON() as { endpoint?: string } | null
      if (body?.endpoint === 'update-check') updateChecks.push(body.endpoint)
    })
    await page.addInitScript(() => {
      Object.defineProperty(globalThis, 'dshDesktop', { value: { protocolVersion: 1 } })
      document.addEventListener('DOMContentLoaded', () => {
        document.documentElement.setAttribute('data-dsh-entered-from-welcome', '')
        window.dispatchEvent(new Event('dsh:entered-from-welcome'))
      }, { once: true })
    })

    const [initialPoll] = await Promise.all([page.waitForResponse(isTeamState), page.goto(url)])
    expect(await initialPoll.json()).toMatchObject({ ok: true, value: { bots: [] } })
    const workspace = page.locator('[data-row-key^="workspace:"]').filter({ hasText: 'Default workspace' })
    const workspaceChip = page.getByRole('button', { name: 'Choose workspace', exact: true }).filter({ hasText: 'Default workspace' })
    await expect.poll(() => workspace.isVisible(), settle).toBe(true)
    await expect.poll(() => workspaceChip.isVisible(), settle).toBe(true)
    await page.locator('[data-slot="sidebar.session.action"]').getByRole('button', { name: 'New session', exact: true }).click(settle)
    await expect.poll(() => workspaceChip.isVisible(), settle).toBe(true)
    expect(await page.getByText('团队工作区', { exact: true }).count()).toBe(0)
    expect(await page.getByRole('button', { name: 'Standard mode', exact: true }).count()).toBe(0)
    await page.getByRole('button', { name: 'Account and balance', exact: true }).click(settle)
    const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
    await settings.getByRole('button', { name: 'General', exact: true }).click()
    expect(await settings.getByRole('switch', { name: 'Show coding view' }).count()).toBe(0)
    expect(await settings.getByRole('button', { name: 'Agent presets', exact: true }).count()).toBe(0)
    await settings.getByRole('button', { name: 'Skills', exact: true }).click(settle)
    await settings.getByRole('tab', { name: 'Company skill sync' }).click(settle)
    await settings.getByRole('tabpanel', { name: 'Company skill sync' })
      .getByText('Sign in with a company account', { exact: true }).waitFor(settle)
    await settings.getByRole('button', { name: 'Close', exact: true }).last().click()


    const team = page.getByRole('button', { name: 'Enter team mode' })
    await expect.poll(() => team.evaluate(button => getComputedStyle(button).marginBlockEnd), settle).toBe('12px')
    expect(await team.locator('.bt-mark').evaluate(mark => getComputedStyle(mark).getPropertyValue('--bt-ink-blue').trim())).toBe('#2563EB')
    const [teamPoll] = await Promise.all([
      page.waitForResponse(response => isTeamState(response, true)),
      team.click(settle),
    ])
    expect(await teamPoll.json()).toMatchObject({ ok: true, value: { bots: [expect.objectContaining({ name: 'Chief' })] } })
    await expect.poll(() => page.getByText('Chief', { exact: true }).first().isVisible(), settle).toBe(true)

    const footer = page.locator('.bt-leftcol-foot')
    const account = footer.getByRole('button', { name: 'Account', exact: true })
    await account.click(settle)
    const menu = page.getByRole('menu', { name: 'Account', exact: true })
    await expect.poll(() => menu.getByRole('menuitem', { name: 'Settings', exact: true }).isVisible(), settle).toBe(true)
    expect(await menu.getByRole('menuitem', { name: /Connectors|Switch to classic Agent mode|Sign in to DS Bot/ }).count()).toBe(0)
    await menu.getByRole('menuitem', { name: 'Settings', exact: true }).click(settle)
    const teamSettings = page.getByRole('dialog', { name: 'Settings', exact: true })
    await teamSettings.getByRole('button', { name: 'Skip', exact: true }).click(settle)
    await teamSettings.getByRole('button', { name: 'General', exact: true }).click(settle)
    await teamSettings.getByText('Default model', { exact: true }).waitFor(settle)
    expect(await teamSettings.getByText('Agent preset', { exact: true }).count()).toBe(0)
    await teamSettings.getByRole('button', { name: 'Close settings', exact: true }).click(settle)

    const back = footer.getByRole('button', { name: 'Switch to classic Agent mode', exact: true })
    await back.click(settle)
    await expect.poll(() => team.isVisible(), settle).toBe(true)
    expect(updateChecks).toEqual([])
  } finally {
    await browser?.close()
    await host?.stop()
    vi.unstubAllEnvs()
    rmSync(root, { recursive: true, force: true })
  }
})
