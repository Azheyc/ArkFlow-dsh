// Inserted into the pinned Skills Manager client factory by prepareLocalSkillsManager.
function companyText(zh, en) { return (Gr() || 'zh').startsWith('zh') ? zh : en }
function companyError(code) {
  const messages = {
    name_conflict: ['本地已有同名技能', 'A local skill has the same name'],
    local_changes: ['已保留本地修改', 'Local edits were preserved'],
    hash_mismatch: ['技能包校验失败', 'Package verification failed'],
    install_failed: ['安装失败', 'Installation failed'],
    download_failed: ['无法从平台下载', 'Download unavailable'],
    unsupported: ['暂不支持此技能或目录格式', 'Unsupported skill or catalog'],
    receipt_failed: ['同步结果上报失败', 'Could not report sync status'],
    catalog_changed: ['目录已变化，请重新选择', 'Catalog changed. Select the skill again.'],
    access_denied: ['当前账号无权访问公司目录', 'This account cannot access the company catalog'],
    upload_failed: ['上传未完成，可重试同一份预览', 'Upload incomplete. Retry the same preview.'],
  }
  return companyText(...(messages[code] || ['无法连接技能同步服务', 'Skill sync service unavailable']))
}
function NovaFlowCompanySkills({ react, Button, resolveURL }) {
  const o = react.createElement
  const [view, setView] = react.useState(null)
  const [failure, setFailure] = react.useState(null)
  const [pending, setPending] = react.useState(false)
  const [draft, setDraft] = react.useState(null)
  const lifetime = react.useRef(null), serial = react.useRef(0)
  async function request(action, fields = {}) {
    const signal = lifetime.current?.signal
    if (!signal || signal.aborted) return
    const id = ++serial.current
    try {
      const response = await fetch(resolveURL('/api/novaflow-account'), { method: 'POST', credentials: 'same-origin', redirect: 'error',
        headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'company_skills_' + action, ...fields }), signal })
      const result = await response.json()
      if (!response.ok || !result.ok) throw new Error(result?.error?.code)
      if (id === serial.current && !signal.aborted) {
        if (action === 'sources') setDraft({ ...fields, names: result.value.names })
        else if (action === 'preview') setDraft({ ...fields, ...result.value })
        else { setView(result.value); if (action === 'publish' || result.value.owner !== view?.owner) setDraft(null) }
        setFailure(null)
      }
    } catch (error) {
      if (id === serial.current && !signal.aborted) setFailure(error.message)
    }
  }
  react.useEffect(() => {
    const controller = new AbortController()
    lifetime.current = controller
    void request('refresh')
    return () => controller.abort()
  }, [])
  react.useEffect(() => {
    if (pending) return
    const timer = setInterval(() => { void request('state') }, view?.busy ? 800 : 5000)
    return () => clearInterval(timer)
  }, [pending, view?.busy])
  async function act(action, fields) {
    setPending(true)
    try { await request(action, fields) } finally { if (!lifetime.current?.signal.aborted) setPending(false) }
  }
  const busy = pending || view?.busy
  const error = failure || view?.error
  const skills = view?.skills || []
  const context = { owner: view?.owner, scope: view?.scope }
  return o('section', { id: 'dssm-scope-panel', role: 'tabpanel', 'aria-labelledby': 'dssm-tab-company', 'aria-busy': Boolean(busy) },
    view?.available || failure ? o('div', { className: 'dssm-filter-actions', style: { justifyContent: 'flex-end', marginBottom: 8 } },
      view?.scope ? o(Button, { size: 'sm', disabled: busy, onClick: () => act('sources', context) }, companyText('分享本机技能', 'Share local skill')) : null,
      o(Button, { variant: 'outline', size: 'sm', disabled: busy, onClick: () => act('refresh') },
        busy ? companyText('正在同步…', 'Syncing…') : companyText('立即同步', 'Sync now'))) : null,
    error ? o('div', { className: 'dssm-feedback dssm-error', role: 'alert' }, companyError(error)) : null,
    draft && draft.owner === view?.owner ? o('div', { className: 'dssm-source' },
      draft.names ? o('div', null, draft.names.length ? draft.names.map(name => o(Button, { key: name, disabled: busy, onClick: () => act('preview', { ...context, id: draft.id, version: draft.version, name }) }, name)) : companyText('暂无可分享的本机技能', 'No local skills to share')) : null,
      draft.files ? o('div', null, o('strong', null, draft.name), o('ul', null, draft.files.map(file => o('li', { key: file.path }, file.path + ' · ' + file.size + ' B'))),
        o(Button, { disabled: busy, onClick: () => act('publish', { ...context, ticket: draft.ticket }) }, draft.id ? companyText('确认发布新版本', 'Publish revision') : companyText('确认分享到公司', 'Share with company'))) : null,
      o(Button, { variant: 'outline', onClick: () => setDraft(null) }, companyText('取消', 'Cancel'))) : null,
    skills.length ? o('div', { className: 'dssm-source' }, skills.map(skill => {
      const installed = skill.installed === skill.version
      return o('div', { key: skill.id, className: 'dssm-skill-row' },
        o('div', { className: 'dssm-skill-copy' }, o('strong', { className: 'dssm-name' }, skill.name),
          skill.description ? o('span', { className: 'dssm-skill-desc', title: skill.description }, skill.description) : null,
          o('span', { className: 'dssm-skill-desc' }, [skill.mode === 'automatic' ? companyText('自动同步', 'Automatic') : companyText('按需安装', 'On demand'),
            skill.publisher, skill.category, 'v' + skill.version, skill.error ? companyError(skill.error) : installed ? companyText('已安装', 'Installed') : skill.installed ? companyText('已安装 v', 'Installed v') + skill.installed : null].filter(Boolean).join(' · '))),
        skill.isMine || view.canManage ? o(Button, { size: 'sm', variant: 'outline', disabled: busy, onClick: () => act('sources', { ...context, id: skill.id, version: skill.version }) }, companyText('发布新版本', 'Publish revision')) : null,
        skill.mode === 'on_demand' && !installed ? o(Button, { size: 'sm', variant: 'outline', disabled: busy,
          onClick: () => act('install', { id: skill.id, version: skill.version, scope: view.scope, owner: view.owner, revision: view.revision }) },
          skill.installed ? companyText('更新', 'Update') : companyText('安装', 'Install')) : null)
    })) : !error ? o('div', { className: 'dssm-empty', role: 'status' }, !view || busy ? companyText('正在读取公司技能…', 'Loading company skills…') :
      view.available ? companyText('暂无公司技能', 'No company skills') : companyText('请使用企业账号登录', 'Sign in with a company account')) : null)
}
