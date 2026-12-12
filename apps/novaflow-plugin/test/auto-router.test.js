import assert from 'node:assert/strict'
import test from 'node:test'
import { createAutoRouter, effortFor, localCategory } from '../src/auto-router.js'

const user = (text, id = 'user-1') => ({ id, role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text }] })
const sol = 'gpt-6.2-sol', astra = 'gpt-6.3-astra', opus = 'claude-opus-5-5'
const route = (id, provider = 'primary', ratio = 1) => ({ id, provider, ratio })
const args = (text, turn = 1, sessionId = 'session-A') => ({ provider: 'jev', model: 'auto', sessionId, turn, messages: [user(text)] })
const ok = { type: 'finish', reason: { kind: 'stop' } }
const err = code => ({ type: 'finish', reason: { kind: 'error', failure: { code, message: 'detail', requestId: 'platform-request' } } })
const text = { type: 'text-delta', index: 0, text: 'hello' }
const collect = stream => Array.fromAsync(stream)
function fixture({ models = [sol, astra, opus].map(id => route(id)), classify = () => 'simple', reply = () => [text, ok] } = {}) {
  const state = { accountKey: 'first', models }, judgments = [], attempts = [], records = []
  const router = createAutoRouter({
    llm: { async prepareCall(config) { return { config, stream(options) { attempts.push(options); return reply(options) } } } },
    routingState: () => state,
    classify(input) { judgments.push(input); return classify(input) }, onRoute(row) { records.push(row) },
  })
  return { router, state, judgments, attempts, records }
}

test('local classification distinguishes the deliverable, not just the domain', () => {
  for (const [task, expected] of [
    ['打开浏览器搜索这个产品', 'simple'], ['执行现成 Python 脚本', 'simple'], ['设计 CAD 重建方案', 'plan'],
    ['给我 CAD 重建方案，随后按方案完成建模', 'complex'], ['先给方案，再完成实现', 'complex'], ['按上一个方案改图', 'complex'],
    ['跨文件重构编辑器', 'complex'], ['写一条短视频脚本', 'copy'], ['润色浏览器操作说明', 'copy'], ['写品牌宣传稿', 'copy'],
    ['用 Seedream 把参考图改成水彩风', 'media'], ['用 Seedance 续写这段镜头', 'media'], ['给 100 张图加固定水印', 'simple'],
    ['只交付截取视频的剪辑代码', 'editing'], ['按指定顺序拼接视频并替换音轨', 'editing'], ['从采访素材中挑选片段，剪成有起承转合的品牌短片', 'creative'],
    ['只写一份 15 秒广告分镜', 'copy'], ['优化这段生图提示词', 'copy'], ['按严格品牌风格写口播稿', 'structured'], ['写重要发布会的创意终稿', 'creative'],
    ['把会议记录整理为纪要', 'brief'], ['只改错字，校对这篇宣传稿', 'brief'], ['常规翻译', 'brief'], ['只抽取发票字段', 'brief'],
    ['把这篇产品讲解文章翻译成英文', 'brief'], ['对这篇文案做复杂的文字重组', 'structured'],
    ['按截图还原产品网页', 'plan'], ['做一份美观的产品发布 PPT', 'plan'], ['写 PPT 大纲文字', 'copy'], ['只调间距', 'simple'], ['设计跨页面状态', 'plan'], ['多图对比', 'copy'],
    ['对齐多份材料解释矛盾的证据', 'evidence'], ['调研多个来源，做事实核查', 'simple'], ['多来源图文综合', 'evidence'],
    ['关键技术结论冲突，排查根因', 'complex'], ['用公式计算平均数', 'simple'], ['按非标准约束做多步推导', 'complex'],
    ['给我单团队排期和功能清单', 'simple'], ['给我跨系统迁移方案', 'plan'], ['CAD 单个参数调整', 'simple'],
  ]) assert.equal(localCategory(task), expected, task)
  assert.equal(localCategory('按这个方案做', 'plan'), 'complex')
  assert.equal(localCategory('继续', 'copy'), 'copy')
})

test('planning, complex, media editing, creative and evidence work all execute on GPT-6.3 Astra', async () => {
  for (const category of ['plan', 'complex', 'editing', 'creative', 'evidence', 'copy', 'structured']) {
    const f = fixture({ classify: () => category })
    await collect(f.router.stream(args(category)))
    assert.equal(f.attempts.at(-1).model, astra, category)
    assert.equal(f.records.at(-1).category, category)
  }
})

test('GPT-6.3 Astra errors return directly without switching model or group', async () => {
  const announced = []
  const f = fixture({ models: [route(astra, 'a', 2), route(astra, 'b', 1), route(opus, 'c', 1)],
    classify: () => 'copy', reply: () => [err('ARKFLOW_MODEL_UNAVAILABLE')] })
  const request = { ...args('写一条宣传文案'), onExecutionModel: model => announced.push(model) }
  assert.deepEqual(await collect(f.router.stream(request)), [err('ARKFLOW_MODEL_UNAVAILABLE')])
  assert.deepEqual(f.attempts.map(row => [row.provider, row.model]), [['a', astra]])
  assert.deepEqual(announced, [astra])
  assert.deepEqual(f.records.map(row => [row.model, row.success]), [[astra, false]])
})

test('each user turn classifies once; tools and parallel sessions keep their own route', async () => {
  const f = fixture({ classify: ({ task }) => ({ '写稿': 'copy', '规划': 'plan', '执行': 'complex' })[task] })
  const first = args('规划')
  const another = args('写稿', 1, 'session-B')
  await Promise.all([collect(f.router.stream(first)), collect(f.router.stream(first)), collect(f.router.stream(another))])
  await collect(f.router.stream({ ...first, messages: [user('tool snapshot', 'later')] }))
  await collect(f.router.stream(args('执行', 2)))
  assert.equal(f.judgments.length, 3)
  assert.deepEqual(f.attempts.filter(row => row.sessionId === 'session-A').map(row => row.model), [astra, astra, astra, astra])
  assert.equal(f.attempts.find(row => row.sessionId === 'session-B').model, astra)
  await collect(f.router.stream({ ...args('title'), purpose: 'session-title' }))
  assert.equal(f.judgments.length, 3)
  assert.equal(f.router.providerRetryPolicy().maxRetries, 0)
})

test('prefers the highest multiplier group and returns its error without retrying', async () => {
  const f = fixture({ models: [route(astra, 'unknown', undefined), route(astra, 'cheaper', 0.6), route(astra, 'expensive', 2)],
    classify: () => 'structured', reply: () => [err('RATE_LIMIT')] })
  delete f.state.models[0].ratio
  const request = args('写稿')
  assert.deepEqual(await collect(f.router.stream(request)), [err('RATE_LIMIT')])
  assert.deepEqual(f.records.map(row => [row.provider, row.success]), [['expensive', false]])
  assert.equal(f.judgments.length, 1)
  f.state.models = [route(sol)]
  await assert.rejects(collect(f.router.stream(request)), { code: 'ARKFLOW_ACCESS_FORBIDDEN' })
  f.state.models = [route(astra, 'available')]
  await collect(f.router.stream(args('另一篇', 2)))
  assert.equal(f.attempts.at(-1).model, astra)
})

test('another Astra group is not tried when the selected group fails', async () => {
  const f = fixture({ models: [route(astra, 'a', 1), route(astra, 'b', 2), route(sol)], classify: () => 'structured', reply: () => [err('ARKFLOW_MODEL_UNAVAILABLE')] })
  assert.deepEqual(await collect(f.router.stream(args('脚本'))), [err('ARKFLOW_MODEL_UNAVAILABLE')])
  assert.deepEqual(f.attempts.map(row => row.provider), ['b'])
})

test('terminal account and caller errors stop immediately; partial content or tools prevent replay', async () => {
  const failureCodes = ['ACCOUNT_BALANCE_INSUFFICIENT', 'QUOTA', 'ARKFLOW_AUTHORIZATION_INVALID', 'ARKFLOW_ACCESS_FORBIDDEN', 'INVALID_REQUEST']
  const partials = [text, { type: 'reasoning-delta', index: 0, text: 'Thinking' }, { type: 'tool-call-delta', index: 0, id: 'edit', name: 'browser', argumentsDelta: '{}' }]
  for (const chunks of [...failureCodes.map(code => [err(code)]), ...partials.map(chunk => [chunk, err('SERVER')])]) {
    const f = fixture({ models: [route(sol, 'first', 2), route(sol, 'second', 1)], reply: () => chunks })
    assert.deepEqual(await collect(f.router.stream(args('浏览器'))), chunks)
    assert.equal(f.attempts.length, 1)
  }
})

test('fatal or cancelled JEV response cannot enter local fallback, including cached duplicate dispatch', async () => {
  const failure = Object.assign(new Error('额度不足'), { code: 'ACCOUNT_BALANCE_INSUFFICIENT', routerFatal: true })
  const f = fixture({ classify() { throw failure } })
  for (let i = 0; i < 2; i++) await assert.rejects(collect(f.router.stream(args('CAD'))), { code: failure.code })
  assert.deepEqual(f.attempts, [])
  assert.equal(f.judgments.length, 1)
  const controller = new AbortController()
  const c = fixture({ classify() { controller.abort(); throw new Error('cancelled') } })
  await assert.rejects(collect(c.router.stream({ ...args('执行'), signal: controller.signal })), { name: 'AbortError' })
  assert.deepEqual(c.attempts, [])
})

test('judge degradation uses local fallback and short context; no injected tool output or credential enters the classifier', async () => {
  const f = fixture({ classify() { throw new Error('Timeout') } })
  const original = args('写短视频脚本，Bearer test-token-123456')
  const injected = { ...user('system prompt private note'), source: { kind: 'runtime-context' } }
  original.messages = [user(' earlier user input'), { role: 'tool', content: [{ type: 'text', text: 'private tool output' }] }, ...original.messages, injected]
  original.tools = [{ name: 'browser' }]
  const received = await collect(f.router.stream(original))
  assert.deepEqual(received, [text, ok])
  assert.equal(f.records[0].source, 'local')
  assert.equal(f.records[0].model, astra)
  assert.match(f.judgments[0].task, /短视频脚本/)
  assert.doesNotMatch(JSON.stringify(f.judgments), /test-token|private/)
  assert.deepEqual(f.attempts[0].messages, original.messages)
  assert.deepEqual(f.attempts[0].tools, original.tools)
})

test('switching accounts during judgment cannot execute with the new account', async () => {
  const wait = Promise.withResolvers()
  const f = fixture({ classify() { return wait.promise } })
  const running = collect(f.router.stream(args('打开网页')))
  f.state.accountKey = 'second'
  wait.resolve('simple')
  await assert.rejects(running, { code: 'ACCOUNT_SIGN_IN_REQUIRED' })
  assert.equal(f.attempts.length, 0)
  await collect(f.router.stream(args('打开网页')))
  assert.equal(f.judgments.length, 2)
})

test('tool followup replays native metadata under the actual provider without exposing it to the classifier', async () => {
  const meta = { response: { kind: 'pi-ai', responseId: 'resp' }, blocks: [{ type: 'tool-call', thoughtSignature: 'sig' }] }
  const f = fixture({ reply: () => [{ type: 'finish', reason: { kind: 'tool-calls' }, replayState: meta }] })
  const first = args('打开网页')
  const [finished] = await collect(f.router.stream(first))
  const history = [...first.messages, { role: 'assistant', source: { kind: 'model', provider: 'jev', model: 'auto', replayState: finished.replayState }, content: [] }]
  await collect(f.router.stream({ ...first, messages: history }))
  assert.deepEqual(f.attempts[1].messages.at(-1).source, { kind: 'model', provider: 'primary', model: sol, replayState: meta })
  assert.equal(f.judgments.length, 1)
})

test('shipped LLM runtime discovers auto and preserves actual tool calls, controls and failure facts through both adapters', async t => {
  const { createRequire } = await import('node:module')
  const { pathToFileURL } = await import('node:url')
  const require = createRequire(import.meta.url)
  const path = require.resolve('@deepseek-ai/dsh-llm')
  const { Context } = await import(pathToFileURL(createRequire(path).resolve('@deepseek-ai/cordis')).href)
  const { default: LlmRuntime, LlmAdapter } = await import(pathToFileURL(path).href)
  const ctx = new Context()
  t.after(() => ctx.fiber.dispose())
  await ctx.plugin(LlmRuntime)
  const invoked = []
  const tools = [{ name: 'draw', description: 'Draw', parameters: { type: 'object' } }]
  const toolCall = { type: 'block-end', index: 0, block: { type: 'tool-call', id: 'tool-1', name: 'draw', arguments: '{}' } }
  class Execution extends LlmAdapter {
    async resolveModel(provider, model) {
      const ids = provider === 'primary' ? ['low', 'medium', 'high', 'xhigh'] : ['low', 'max']
      return { provider, id: model, name: model, reasoning: { efforts: ids.map(id => ({ id, name: id })), defaultEffort: 'low' } }
    }
    async *stream(options) {
      invoked.push(options)
      yield toolCall; yield { type: 'finish', reason: { kind: 'tool-calls' } }
    }
  }
  ctx.llm.registerAdapter(['primary', 'backup'], new Execution())
  const classified = []
  ctx.llm.registerAdapter(['jev'], createAutoRouter({ llm: ctx.llm,
    routingState: () => ({ accountKey: 'fixture', models: [route(astra), route(astra, 'backup', 0.5)] }),
    classify: input => { classified.push(input); return 'complex' },
  }))
  const [auto] = await ctx.llm.listModels('jev')
  assert.equal(auto.name, '自动路由')
  const group = ctx.llm.listProviders().find(row => row.id === 'jev')
  assert.match(group.description, /额度消耗可能较高/)
  assert.deepEqual(group.priceMultiplierRange, [0.5, 1])
  assert.equal((await ctx.llm.resolveModelInfo('jev', 'auto')).reasoning.defaultEffort, 'high')
  const prepared = await ctx.llm.prepareCall({ provider: 'jev', model: 'auto', temperature: 0, maxTokens: 128, stop: ['XY'] })
  assert.equal(prepared.config.reasoningEffort, 'high')
  const output = await collect(prepared.stream({ ...args('帮我改图'), ...prepared.config, tools }))
  assert.deepEqual(output, [toolCall, { type: 'finish', reason: { kind: 'tool-calls' } }])
  assert.equal(classified.length, 1)
  assert.deepEqual(invoked.map(o => [o.provider, o.model, o.maxTokens, o.temperature, o.stop, o.tools, o.reasoningEffort]), [
    ['primary', astra, 128, 0, ['XY'], tools, 'high'],
  ])
})

test('auto effort maps to the nearest effort each executing model supports', () => {
  const levels = (...ids) => ({ efforts: ids.map(id => ({ id, name: id })), defaultEffort: ids[0] })
  assert.equal(effortFor('high', levels('low', 'high')), 'high')
  assert.equal(effortFor('xhigh', levels('low', 'medium', 'high', 'max')), 'high')
  assert.equal(effortFor('medium', levels('off', 'low', 'high')), 'low')
  assert.equal(effortFor('low', levels('off', 'max')), 'max')
  assert.equal(effortFor('high', undefined), undefined)
  assert.equal(effortFor(undefined, levels('low')), undefined)
})

test('installed JEV bundle registers with a late account service and exposes route metadata only to the current owner', async t => {
  const { createRequire } = await import('node:module')
  const { pathToFileURL } = await import('node:url')
  const require = createRequire(import.meta.url)
  const path = require.resolve('@deepseek-ai/dsh-llm')
  const { Context } = await import(pathToFileURL(createRequire(path).resolve('@deepseek-ai/cordis')).href)
  const { default: LlmRuntime } = await import(pathToFileURL(path).href)
  const bundle = await import('../../desktop/preinstalled/jev-router/index.js')
  const ctx = new Context()
  t.after(() => ctx.fiber.dispose())
  await ctx.plugin(LlmRuntime)
  let endpoint, record, owner = 'first', allowed = true
  const ready = Promise.withResolvers()
  ctx.provide('connection', {
    fetch: { register(route) { endpoint = route; ready.resolve(); return () => { endpoint = undefined } } },
    admit: () => ({ peer: { principal: { kind: allowed ? 'owner' : 'guest' }, interactions: 'answer' } }),
  })
  await ctx.plugin(bundle)
  assert.deepEqual(ctx.llm.listProviders(), [])
  ctx.provide('arkflowRouter', { accountKey: () => owner, createAdapter(llm, onRoute) {
    record = onRoute
    return createAutoRouter({ llm, routingState: () => null, classify: () => 'simple' })
  } })
  await ready.promise
  assert.equal((await ctx.llm.listModels('jev'))[0].id, 'auto')
  assert.deepEqual(endpoint.methods, ['GET'])
  const read = () => endpoint.fetch(new Request(`http://localhost${endpoint.path}`))
  record({ accountKey: 'first', source: 'jev', category: 'copy', provider: 'low', groupName: '文本稳定组', ratio: 1, model: astra, success: true, task: 'private', accessToken: 'private' })
  const [row] = await (await read()).json()
  assert.deepEqual(row, { id: 1, time: row.time, source: 'jev', category: 'copy', group: '文本稳定组', ratio: 1, model: astra, success: true })
  allowed = false
  assert.equal((await read()).status, 403)
  allowed = true
  owner = 'second'
  assert.deepEqual(await (await read()).json(), [])
  record({ accountKey: 'first', source: 'jev', model: sol, success: true })
  assert.deepEqual(await (await read()).json(), [])
})

test('provider cache affinity is stable within a route and isolated across models and groups', async () => {
  const f = fixture({ models: [route(sol,'a',2),route(sol,'b',1),route(astra,'b',1)],
    classify: ({ task }) => task === 'cad' ? 'complex' : 'simple',
    reply: () => [text, ok],
  })
  await collect(f.router.stream(args('browser',1)))
  await collect(f.router.stream(args('browser',1)))
  await collect(f.router.stream(args('cad',2)))
  const [a,reuse,c] = f.attempts.map(call => call.providerSessionId)
  assert.ok(f.attempts.every(call => call.sessionId === 'session-A'))
  assert.equal(a,reuse)
  assert.equal(new Set([a,c]).size,2)
})
