window.__ModuleLoader__.load({
  id: '@zrxparley/dsh-jev-harness',
  factory(require) {
    const { createElement: h } = require('react')
    const panel = 'jev-harness-workbench'
    const namespace = 'arkflow.jev'
    const translations = {
      zh: { title: '路由记录', empty: '暂无路由记录', loading: '加载中…', failed: '路由记录加载失败', simple: '简单执行', complex: '复杂执行', plan: '方案规划', copy: '文案创作', jev: 'JEV 判定', local: '本地判定', ok: '成功', error: '失败' },
      en: { title: 'Routing history', empty: 'No recent routes', loading: 'Loading…', failed: 'Could not load routing history', simple: 'Simple execution', complex: 'Complex execution', plan: 'Planning', copy: 'Writing', jev: 'JEV decision', local: 'Local decision', ok: 'Succeeded', error: 'Failed' },
    }
    Object.assign(translations.zh, { media: '媒体生成', editing: '规则剪辑', creative: '创意制作', brief: '简答与文本整理', structured: '品牌写作与前端设计', copy: '写作与图文理解', evidence: '多来源分析' })
    Object.assign(translations.en, { media: 'Media generation', editing: 'Video editing', creative: 'Creative production', brief: 'Short answers and text processing', structured: 'Brand writing and interface design', copy: 'Writing and interpretation', evidence: 'Evidence synthesis' })
    const secondary = { color: 'var(--dsw-alias-label-secondary)', fontSize: 13, lineHeight: '20px', overflowWrap: 'anywhere' }
    const card = {
      border: '0.5px solid var(--dsw-alias-settings-card-stroke)', background: 'var(--dsw-alias-settings-card-fill)',
      borderRadius: 'var(--dsw-radius-xl)', padding: '12px 14px', overflowWrap: 'anywhere',
    }
    function History({ useResource, t }) {
      const { status, value } = useResource('dsh-resource://arkflow-router/history')
      const rows = status === 'live' && value
      let content
      if (rows?.length) {
        content = h('ol', { style: { listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8 } }, rows.map(row => h('li', {
          key: row.id, style: card,
        }, h('div', { style: { fontSize: 14, lineHeight: '22px', fontWeight: 500 } }, row.model), h('div', { style: secondary }, [
          row.group, Number.isFinite(row.ratio) ? `${row.ratio}×` : null,
          t(row.category), t(row.source), t(row.success ? 'ok' : 'error'), row.code,
          new Date(row.time).toLocaleTimeString(),
        ].filter(Boolean).join(' · ')))))
      } else {
        content = h('p', { role: status === 'failed' ? 'alert' : 'status', style: { ...secondary, margin: 0 } },
          t(status === 'live' ? 'empty' : status === 'failed' || status === 'none' ? 'failed' : 'loading'))
      }
      return h('section', { style: { display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 720, color: 'var(--dsw-alias-label-primary)' } },
        h('h2', { style: { margin: 0, fontSize: 16, lineHeight: '24px', fontWeight: 500 } }, t('title')), content)
    }
    // Preserve the tiered-lines sidebar icon from the upstream JEV panel.
    function Icon({ size = 18 }) {
      return h('svg', { 'aria-hidden': true, width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' },
        h('path', { d: 'M4 6h16M4 12h11M4 18h6' }))
    }
    function waitForRefresh(signal) {
      return new Promise(resolve => {
        const done = () => { clearTimeout(timer); signal.removeEventListener('abort', done); resolve() }
        const timer = setTimeout(done, 4000)
        if (signal.aborted) done()
        else signal.addEventListener('abort', done, { once: true })
      })
    }
    return {
      inject: ['slots', 'locale', 'resources'],
      apply(ctx) {
        const t = ctx.locale.bind(namespace)
        ctx.effect(function* () {
          yield ctx.locale.register(namespace, translations)
          yield ctx.resources.register({ protocol: 'arkflow-router', async *open(_address, { signal }) {
            while (!signal.aborted) {
              try {
                const response = await fetch('/api/arkflow-router/history', { credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal })
                if (!response.ok) throw new Error(String(response.status))
                yield { ok: true, value: await response.json() }
              } catch {
                if (signal.aborted) return
                yield { ok: false, error: { code: 'jev/history-read', message: 'Could not read routing history', data: {} } }
              }
              await waitForRefresh(signal)
            }
          } })
          yield ctx.slots.inject('settings.section', () => ctx.slots.register({ name: 'settings.section', id: panel, order: 11, locale: namespace, label: () => t('title') }, History))
          yield ctx.slots.inject('settings.section.icon', () => ctx.slots.register({ name: 'settings.section.icon', id: panel }, Icon))
        }, 'jev: route history')
      },
    }
  },
})
