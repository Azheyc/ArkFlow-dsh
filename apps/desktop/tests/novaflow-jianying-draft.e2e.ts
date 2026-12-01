import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { readPrimaryRuntime, workspaceDependencyPaths } from '@deepseek-ai/dsh-tool-workspace-dependencies'
import { expect, it, vi } from 'vitest'
import { DesktopHostProcess } from '../src/host-process.ts'
import { authenticateWebHost } from '../src/web-document.ts'
import { prepareDesktopHome } from './harness.ts'

const runtime = process.env.DSH_JIANYING_TEST_RUNTIME
const toolName = 'jianying_create_draft'

it.skipIf(!runtime)('creates a draft through the freshly seeded Desktop tool and preserves the workspace-write policy', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'novaflow-jianying-')))
  const workspace = join(root, 'workspace')
  let outside: string | undefined
  const draftName = '新草稿'
  const draft = { draftName, width: 1080, height: 1920, visualClips: [{ path: '封面.png' }],
    audioClips: [{ path: '声音.wav', sourceStartMs: 100, durationMs: 500 }], subtitlePath: '字幕.srt' }
  const results: string[] = []
  let schemas: unknown[] = []
  const respond = async (request: IncomingMessage, response: ServerResponse) => {
    const chunks = []
    for await (const chunk of request) chunks.push(chunk as Buffer)
    const body = JSON.parse(Buffer.concat(chunks).toString()) as {
      tools?: { name: string }[]
      messages: { role: string; content: { type: string; text?: string }[] }[]
    }
    const latest = body.messages.findLast(message => message.role === 'user')?.content ?? []
    const toolResults = latest.filter(block => block.type === 'tool_result')
    const hasDraftTool = body.tools?.some(tool => tool.name === toolName) === true
    if (hasDraftTool) schemas = body.tools ?? []
    if (toolResults.length) results.push(JSON.stringify(toolResults))
    const call = hasDraftTool && toolResults.length === 0
    const input = latest.some(block => block.text?.includes('Outside the workspace')) ? { ...draft, outputDirectory: outside } : draft
    const events = [
      { type: 'message_start', message: { id: randomUUID(), model: 'deepseek-flash', usage: { input_tokens: 8, output_tokens: 0 } } },
      { type: 'content_block_start', index: 0, content_block: call ? { type: 'tool_use', id: randomUUID(), name: toolName, input: {} } : { type: 'text', text: 'Done' } },
      ...(call ? [{ type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) } }] : []),
      { type: 'content_block_stop', index: 0 },
      { type: 'message_delta', delta: { stop_reason: call ? 'tool_use' : 'end_turn' }, usage: { output_tokens: 4 } },
      { type: 'message_stop' },
    ]
    response.writeHead(200, { 'content-type': 'text/event-stream' })
    response.end(events.map(event => `data: ${JSON.stringify(event)}\n\n`).join(''))
  }
  const server = createServer((request, response) => {
    void respond(request, response).catch((error: unknown) => {
      response.destroy(error instanceof Error ? error : new Error('Test model request failed', { cause: error }))
    })
  })
  let host: DesktopHostProcess | undefined
  try {
    // macOS workspace-write allows system temporary directories even outside the workspace.
    outside = await realpath(await mkdtemp(join(homedir(), '.novaflow-jianying-test-')))
    await Promise.all([mkdir(workspace), new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))])
    const address = server.address()
    if (!runtime || !address || typeof address === 'string') throw new Error('Missing draft test runtime or model port')
    const { python } = workspaceDependencyPaths(runtime, await readPrimaryRuntime(runtime))
    execFileSync(python, ['-I', '-B', '-X', 'utf8', '-c', `
import wave
from PIL import Image
Image.new('RGB', (32, 32), 'blue').save('封面.png')
with wave.open('声音.wav', 'wb') as wav:
    wav.setparams((1, 2, 8000, 0, 'NONE', 'not compressed'))
    wav.writeframes(bytes(16000))
`], { cwd: workspace })
    await writeFile(join(workspace, '字幕.srt'), '1\n00:00:00,000 --> 00:00:00,800\n剪映草稿测试\n')
    const { project, paths } = await prepareDesktopHome(root)
    host = new DesktopHostProcess(process.execPath, project, paths.profile, undefined, {
      ...process.env,
      DSH_AGENTS_HOME: join(root, 'agents'), DSH_PERMISSION_MODE: 'workspace-write',
      DEEPSEEK_API_KEY: 'draft-fixture', DEEPSEEK_BASE_URL: `http://127.0.0.1:${address.port}`,
    }, undefined, runtime)
    const { url } = await host.start()
    const cookie = await authenticateWebHost(url)
    const rpc = async <Value>(method: string, request: object): Promise<Value> => {
      const response = await fetch(new URL(`/api/${method}`, url), { method: 'POST', headers: { cookie, 'content-type': 'application/json' },
        body: JSON.stringify({ type: 'client-request', rpcId: randomUUID(), method, payload: { args: { request } } }),
      })
      const { result } = await response.json() as { result: { ok: boolean; value: Value } }
      expect(result.ok, method).toBe(true)
      return result.value
    }
    const prompt = async (text: string) => {
      const before = results.length
      const { sessionId } = await rpc<{ sessionId: string }>('session/create', { cwd: workspace, agentPreset: 'standard' })
      await rpc('session/prompt', { sessionId, requestId: randomUUID(), mode: 'queue', content: [{ type: 'text', text }] })
      await expect.poll(() => results.length, { timeout: 20_000 }).toBe(before + 1)
      return results[before]!
    }
    expect(await prompt('Create the draft')).toContain('draft_content.json')
    expect(schemas).toContainEqual(expect.objectContaining({ name: toolName }))
    const contentFile = join(workspace, draftName, 'draft_content.json')
    const content = await readFile(contentFile, 'utf8')
    const timeline = JSON.parse(content) as { tracks: { type: string }[] }
    expect(timeline).toMatchObject({ canvas_config: { width: 1080, height: 1920 }, duration: 3_000_000 })
    expect(timeline.tracks.map(track => track.type).sort()).toEqual(['audio', 'text', 'video'])
    const metadata: unknown = JSON.parse(await readFile(join(workspace, draftName, 'draft_meta_info.json'), 'utf8'))
    expect(metadata).toMatchObject({ draft_name: draftName, tm_duration: 3_000_000 })
    expect(await prompt('Use the same draft name again')).toContain('草稿已存在')
    expect(await readFile(contentFile, 'utf8')).toBe(content)
    expect(await prompt('Outside the workspace')).toMatch(/permission|permitted|denied|sandbox/i)
    expect(await readdir(outside)).toEqual([])
  } finally {
    await host?.stop()
    server.closeAllConnections()
    await new Promise<void>((resolve) => { server.close(() => { resolve() }) })
    await rm(root, { recursive: true, force: true })
    if (outside) await rm(outside, { recursive: true, force: true })
    vi.unstubAllEnvs()
  }
}, 90_000)
