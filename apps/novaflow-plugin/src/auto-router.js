import { createHash } from 'node:crypto'
import { AUTO_DEFAULT_EFFORT, MODEL_CAPACITY } from './model-policy.js'

// Route a session turn through the current account's native LLM providers. Execution
// receives the complete request. Only the short classification input is redacted.
const modelsByCategory = {
  simple: ['gpt-6.2-sol'],
  complex: ['gpt-6.2-astra'],
  plan: ['claude-opus-5-5'],
  media: ['gpt-6.2-sol'], editing: ['gpt-6.2-astra'], creative: ['claude-opus-5-5'],
  brief: ['claude-haiku-5-5', 'claude-haiku-5.5'], structured: ['claude-sonnet-5-5'], evidence: ['claude-opus-5-5'],
  copy: ['claude-sonnet-5-5'],
}
const serviceFailures = new Set(['ARKFLOW_MODEL_UNAVAILABLE', 'RATE_LIMIT', 'SERVER', 'HTTP_502', 'HTTP_503', 'HTTP_504'])
const retryPolicy = Object.freeze({ mode: 'normal', maxRetries: 0, retryableCodes: Object.freeze(['RATE_LIMIT', 'SERVER']), initialDelayMs: 500, maxDelayMs: 10000, jitterRatio: 0 })
const accountFailures = new Set(['ACCOUNT_BALANCE_INSUFFICIENT', 'ACCOUNT_QUOTA', 'QUOTA', 'ACCOUNT_SIGN_IN_REQUIRED', 'ARKFLOW_AUTHORIZATION_INVALID', 'ARKFLOW_ACCESS_FORBIDDEN', 'AUTH'])
const autoDescription = [
  'Sol 处理明确、简单的执行，也负责调用图片和视频生成。Astra 负责要求高、约束多的复杂实现。',
  'Opus 负责 PPT、网页等追求美观的设计、创意终稿、复杂方案和多来源证据综合。',
  'Sonnet 负责中文文案、结构化写作和图文理解，Haiku 处理简答、摘要和翻译。',
  '所示倍率为执行分组倍率。路由判定另计费，额度消耗可能较高。',
].join('\n')
const autoEfforts = Object.freeze(['low', 'medium', 'high', 'xhigh'].map(id => Object.freeze({ id, name: id.charAt(0).toUpperCase() + id.slice(1) })))
const autoModel = Object.freeze({
  provider: 'jev', id: 'auto', name: '自动路由', inputModalities: ['text', 'image'],
  context: Object.freeze({ contextWindow: MODEL_CAPACITY.contextWindow }),
  defaultMaxTokens: MODEL_CAPACITY.maxTokens,
  reasoning: Object.freeze({ efforts: autoEfforts, defaultEffort: AUTO_DEFAULT_EFFORT }),
})
const effortOrder = ['off', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']

/** Translate the auto route's effort into the nearest effort the executing model supports. */
export function effortFor(requested, reasoning) {
  if (requested === undefined || !reasoning) return undefined
  const ids = reasoning.efforts.map(effort => effort.id)
  if (ids.includes(requested)) return requested
  const target = effortOrder.indexOf(requested)
  const nearest = ids.map(id => [id, effortOrder.indexOf(id)]).filter(([, rank]) => rank > effortOrder.indexOf('none'))
    .sort((a, b) => Math.abs(a[1] - target) - Math.abs(b[1] - target) || a[1] - b[1])[0]
  return nearest?.[0] ?? reasoning.defaultEffort
}

function routeError(code, message) {
  return Object.assign(new Error(message), { code, failure: { code, message } })
}
function userInput(message) {
  return message.role === 'user' && (!message.source || message.source.kind === 'user')
}
function brief(message) {
  const text = typeof message.content === 'string' ? message.content : message.content
    .filter(block => block.type === 'text').map(block => block.text).join('\n')
  return text.replace(/\bBearer\s+\S+/gi, 'Bearer [REDACTED]')
    .replace(/\b(?:sk-|nf(?:ds|dr|dev|b)_)[\w.-]+/gi, '[REDACTED]')
    .replace(/((?:api[_-]?key|token|secret|password|passwd|pwd)["']?\s*[:=]\s*)["']?[^\s,;"']+["']?/gi, '$1[REDACTED]')
    .trim()
}
export function localCategory(task, previous, context = '') {
  if (/^(?:请|好[的，, ]*)?(?:按.{0,8}(?:做|执行)|开始执行|开始做|执行上[述面].*|implement it)[。！.!\s]*$/i.test(task)) {
    if (previous === 'plan') return 'complex'
    if (previous) return previous
    const priorCategory = context && localCategory(context, undefined)
    return priorCategory === 'plan' || !priorCategory ? 'complex' : priorCategory
  }
  if (/^(?:请)?(?:继续|接着|下一步|刚才的继续|continue|go on)[。！.!\s]*$/i.test(task)) return previous || (context ? localCategory(context, undefined) : 'simple')
  const plan = /方案|规划|架构设计|技术选型|迁移计划|roadmap|propos(?:e|al)|\bplan\b/i.test(task)
  const implement = /实施|落地|实现|改图|重构|修复|开发|建模|编辑\s*CAD|implement|refactor|debug/i.test(task)
  const asksPlan = /只(?:给|需|要)|先(?:给|做).*方案|设计.*方案|(?:制定|提供|给我|比较|列出).*(?:方案|计划)|(?:outline|design|propose|draft).*\bplan\b/i.test(task)
  const thenExecute = /(?:再|然后|随后|并且|并|同时|then|and)\s*(?:按.{0,8})?(?:实施|实现|执行|完成|交付|改图|修改|写代码|implement|execute|build)/i.test(task)
  const text = /文案|润色|宣传稿|口播|分镜|(?:短?视频|广告)脚本|品牌故事|帖文|推文|新闻稿|讲解稿|产品讲解|提示词|文章|创意终稿|copywriting|video script|storyboard|voiceover script|prompt for/i.test(task)
  const textOnly = /(?:只|仅)(?:需要|交付|输出|写|要|需).{0,16}(?:稿|分镜|文字|提示词|脚本)/.test(task)
  const cut = /剪成|剪辑|粗剪|剪出|编排镜头|视频编辑|成片|剪片|制作.*短片|edit .*video|cut .*footage/i.test(task)
  if (/只(?:需|要)?[改做]?纠错|只改错字|按格式改写|抽取.{0,8}字段|字段抽取|提取.{0,6}(?:字段|原文信息)/.test(task)) return 'brief'
  if (/复杂.{0,8}(?:摘要|翻译|改写)|复杂的?文字重组/.test(task)) return 'structured'
  if (/(?:翻译|总结|摘要|整理成纪要|summari[sz]e|translate)/i.test(task) && !/并.{0,4}(?:润色|分析|综合)|品牌(?:语气|风格)|跨图表|多来源/.test(task)) return 'brief'
  if (!textOnly && cut && /叙事|节奏|挑选片段|多轨|卡点|起承转合|采访.*片段|narrative|multi.track/i.test(task)) return 'creative'
  if (/裁图|裁剪图片|拼图|水印|图片.{0,8}(?:缩放|格式转换)|(?:resize|crop|convert) .*images?/i.test(task) && !cut && !text) return 'simple'
  if (!textOnly && (/剪辑代码|截取.*视频|视频.*截取|替换音轨|套用.{0,4}字幕|固定时长.*轮播|按.{0,8}顺序拼接.*(?:片段|视频)|ffmpeg.*(?:视频|video)|trim .*video/i.test(task) || (cut && !text))) return 'editing'
  if (text && /重要.{0,16}终稿|关键创意|旗舰.{0,8}终稿|flagship campaign/i.test(task)) return 'creative'
  if (text && /品牌(?:语气|风格|调性)|篇章结构|品牌规范|brand voice/i.test(task)) return 'structured'
  if (text) return 'copy'
  if (/生成.{0,14}(?:海报|图片|图像|视频|插画|测试图)|画一张|生成一张图|参考图.*改成|图生图|图生视频|续写.*镜头|(?:用|使用|with)\s*(?:seedream|seedance)|generate .*?(image|video|poster)/i.test(task)) return 'media'
  if (/改色|改字|调间距|单个参数|只调.{0,6}参数|批量裁图|缩放|拼图|加.{0,4}水印|图片.*格式转换/.test(task)) return 'simple'
  if (/跨页面状态|长期维护.*前端重构|前端重构.*长期维护/.test(task)) return 'plan'
  if (/PPT|幻灯片|演示文稿/i.test(task) && /大纲|讲稿|逐页文字|文字稿/.test(task)) return 'copy'
  if (/PPT|幻灯片|演示文稿|网页设计|设计.{0,6}(?:网页|落地页|界面|海报)|截图还原|前端交互|还原.*(?:网页|截图)|美观|presentation|slides?\b|front.end interaction/i.test(task)) return 'plan'
  if (/技术结论.*(?:冲突|矛盾)|非标准约束|多步推导|结果持续矛盾|深入验证|高要求.*(?:开发|执行)/.test(task)) return 'complex'
  if (/跨图表|对齐多份|多来源图文|矛盾的证据|证据.*(?:矛盾|冲突)|cross.chart/i.test(task)) return 'evidence'
  if (/图表解读|解读.*图表|长文档理解|多图对比|(?:对比|比较).{0,5}张图|分析长文档/.test(task)) return 'copy'
  if (plan && (thenExecute || (implement && !asksPlan))) return 'complex'
  if (plan && /复杂|跨系统|多方约束|架构|技术选型|迁移|长期重构|CAD|3D|architectur|migration/i.test(task)) return 'plan'
  if (/跨文件|跨仓|复杂代码|数据建模|复杂算法|3D|多模块|CAD|建模|按.{0,8}方案改图|multi-file/i.test(task)) return 'complex'
  if (/浏览器|运行.*脚本|调研|事实核查|统计|排期|公式|代码|修复|需求拆解|功能清单|格式转换.*图片|browser|run .*script/i.test(task) || plan) return 'simple'
  if (/摘要|纪要|翻译|格式转换|抽取|纠错|简答|是什么|什么意思|[?？]$|summari[sz]e|translate|^what is/i.test(task)) return 'brief'
  return 'simple'
}
function candidates(state, id) {
  const ratio = row => Number.isFinite(row.ratio) ? row.ratio : -Infinity
  return state.models.filter(row => row.id === id && row.provider !== 'jev')
    .sort((a, b) => ratio(b) - ratio(a) || a.provider.localeCompare(b.provider, 'en'))
}
function requireState(state, accountKey) {
  if (!state?.accountKey || (accountKey !== undefined && state.accountKey !== accountKey)) {
    throw routeError('ACCOUNT_SIGN_IN_REQUIRED', '请重新登录 ArkFlow 后再使用自动路由。')
  }
  return state
}
function modelFor(category, state) {
  const model = modelsByCategory[category].find(id => candidates(state, id).length)
  if (!model) throw routeError('ARKFLOW_ACCESS_FORBIDDEN', `当前账户没有可用于此任务的模型（${modelsByCategory[category].join('、')}）。`)
  return model
}
function beforeOutput(chunk) {
  if (chunk.type === 'block-start' || chunk.type === 'usage') return true
  if (chunk.type === 'text-delta' || chunk.type === 'reasoning-delta') return chunk.text === ''
  const block = chunk.type === 'block-end' && chunk.block
  return block && (block.type === 'text' || block.type === 'reasoning') && block.text === ''
}
function assertRoute(provider, model) {
  if (provider !== 'jev' || model !== 'auto') throw routeError('UNKNOWN_MODEL', '未知的自动路由模型。')
}

// Keep pi-ai's native tool/reasoning replay envelope under its actual producer.
// The agent loop stores provider=jev on messages; the inner runtime validates
// replay ownership again when we restore this source for the selected adapter.
function wrapReplay(chunk, route) {
  if (!chunk.replayState) return chunk
  return { ...chunk, replayState: { ...chunk.replayState, response: {
    kind: 'arkflow-auto', provider: route.provider, model: route.id, inner: chunk.replayState.response,
  } } }
}
function restoreReplay(messages) {
  return messages.map(message => {
    const state = message.source?.replayState
    if (message.role !== 'assistant' || message.source?.provider !== 'jev' || state?.response?.kind !== 'arkflow-auto') return message
    const { provider, model, inner } = state.response
    return { ...message, source: { ...message.source, provider, model, replayState: { ...state, response: inner } } }
  })
}

/** A native adapter for jev/auto. Its retry policy leaves failover to one group-attempt loop. */
export function createAutoRouter({ llm, routingState, classify, onRoute }) {
  const recent = new Map()
  // The agent owns its AbortSignal for the entire turn. Even when hundreds of
  // other sessions displace an idle session in the LRU, an active turn is pinned.
  const activeTurns = new WeakMap()
  let currentAccount

  async function decide(options, accountKey, task, context, previous) {
    let category
    let source = 'jev'
    try {
      category = await classify({ task, context, signal: options.signal })
      if (!Object.hasOwn(modelsByCategory, category)) throw new Error('Invalid JEV classification')
    } catch (error) {
      options.signal?.throwIfAborted()
      if (error?.routerFatal || accountFailures.has(error?.code)) {
        throw error.failure ? error : routeError(error.code, error.message)
      }
      category = localCategory(task, previous, context)
      source = 'local'
    }
    return { category, source, model: modelFor(category, requireState(routingState(), accountKey)) }
  }

  function turnDecision(options, state, accountKey) {
    if (currentAccount !== accountKey) { recent.clear(); currentAccount = accountKey }
    const messages = options.messages
    const index = messages.findLastIndex(userInput)
    const turn = options.turn ?? messages[index]?.id
    const session = options.sessionId
    const last = session ? recent.get(session) : undefined
    if (options.purpose) {
      // Titles and compaction are auxiliary calls, not new user instructions.
      if (last) return last.decision
      return { category: 'simple', source: 'auxiliary', model: modelFor('simple', state) }
    }
    const active = options.signal && activeTurns.get(options.signal)
    const matches = entry => entry && entry.accountKey === accountKey && session && entry.session === session && turn !== undefined && entry.turn === turn
    if (matches(active)) return active.decision
    if (matches(last)) return last.decision

    const task = index < 0 ? '' : brief(messages[index]).slice(0, 4000)
    const context = messages.slice(0, Math.max(index, 0)).filter(m => userInput(m) || m.role === 'assistant')
      .slice(-4).map(m => `${m.role}: ${brief(m).slice(0, 600)}`).join('\n')
    const decision = decide(options, accountKey, task, context, last?.category)
    if (session && turn !== undefined) {
      const entry = { accountKey, session, turn, decision }
      decision.then(result => { entry.category = result.category }, () => {})
      recent.delete(session)
      recent.set(session, entry)
      if (recent.size > 512) recent.delete(recent.keys().next().value)
      if (options.signal) activeTurns.set(options.signal, entry)
    }
    return decision
  }

  async function* stream(options) {
    assertRoute(options.provider, options.model)
    options.signal?.throwIfAborted()
    const state = requireState(routingState())
    const accountKey = state.accountKey
    const selection = await turnDecision(options, state, accountKey)
    const rows = candidates(requireState(routingState(), accountKey), selection.model)
    if (!rows.length) throw routeError('ARKFLOW_ACCESS_FORBIDDEN', `当前账户已无权使用 ${selection.model}。`)
    const preferred = rows.findIndex(row => row.provider === selection.preferred)
    if (preferred > 0) rows.unshift(...rows.splice(preferred, 1))
    const messages = restoreReplay(options.messages)
    const { temperature, maxTokens, stop, reasoningEffort, onExecutionModel, ...streamOptions } = options
    options.signal?.throwIfAborted()
    if (!options.purpose) onExecutionModel?.(selection.model)
    const controls = Object.fromEntries(Object.entries({ temperature, maxTokens, stop }).filter(([, value]) => value !== undefined))
    const withEffort = (base, info) => {
      const effort = effortFor(reasoningEffort, info.reasoning)
      return effort === undefined ? base : { ...base, reasoningEffort: effort }
    }
    for (const [index, row] of rows.entries()) {
      options.signal?.throwIfAborted()
      requireState(routingState(), accountKey)
      const record = (success, code) => onRoute?.({ accountKey, sessionId: options.sessionId, turn: options.turn, category: selection.category, source: selection.source,
        provider: row.provider, groupName: row.groupName, model: row.id, ratio: row.ratio, success, ...(code ? { code } : {}) })
      const pending = []
      let delivered = false
      let terminal
      try {
        const prepared = await llm.prepareCall({ ...controls, provider: row.provider, model: row.id }, options.signal, withEffort)
        requireState(routingState(), accountKey)
        // Each execution route needs its own upstream session affinity. Keep the
        // Harness session identity for tool permissions and attachment access.
        const providerSessionId = options.sessionId && createHash('sha256')
          .update(JSON.stringify(['arkflow-auto', options.sessionId, row.provider, row.id])).digest('hex')
        for await (const chunk of prepared.stream({ ...streamOptions, ...prepared.config, messages, providerSessionId })) {
          options.signal?.throwIfAborted()
          requireState(routingState(), accountKey)
          if (chunk.type === 'finish') { terminal = chunk; break }
          if (!delivered && beforeOutput(chunk)) {
            pending.push(chunk)
            continue
          }
          delivered = true
          yield* pending.splice(0)
          yield chunk
        }
        if (!terminal) throw routeError('STREAM_CLOSED', '模型响应在返回完成状态前中断。')
      } catch (error) {
        record(false, error?.code)
        if (options.signal?.aborted || delivered || index === rows.length - 1 || !serviceFailures.has(error?.code)) throw error
        continue
      }
      const kind = terminal.reason.kind
      const code = terminal.reason.failure?.code
      const ok = kind !== 'error' && kind !== 'aborted'
      record(ok, code)
      if (kind === 'error' && !delivered && serviceFailures.has(code) && index + 1 < rows.length) continue
      if (ok) selection.preferred = row.provider
      yield* pending
      yield wrapReplay(terminal, row)
      return
    }
  }
  return {
    providerInfo: provider => ({ id: provider, name: '自动路由', description: autoDescription }),
    executionPriceRange() {
      const state = routingState()
      if (!state) return undefined
      const ratios = []
      for (const choices of Object.values(modelsByCategory)) {
        const routes = choices.map(id => candidates(state, id)).find(rows => rows.length)
        for (const row of routes ?? []) {
          if (!Number.isFinite(row.ratio)) return undefined
          ratios.push(row.ratio)
        }
      }
      return ratios.length ? [Math.min(...ratios), Math.max(...ratios)] : undefined
    },
    providerRetryPolicy: () => retryPolicy,
    imageRequestPricing: () => undefined,
    imageRequestTarget: (_provider, _model, image) => ({ width: image.width, height: image.height, maxBytes: image.bytes }),
    async listModels(provider) { return provider === 'jev' ? [autoModel] : [] },
    async resolveModel(provider, model) { assertRoute(provider, model); return autoModel },
    async prepareCall(provider, model) { assertRoute(provider, model); return { model: autoModel, stream } },
    stream,
  }
}
