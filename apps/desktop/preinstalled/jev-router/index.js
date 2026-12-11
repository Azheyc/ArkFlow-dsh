export const name = 'jev-harness'
export const inject = ['connection']

/** Register the account-scoped native adapter and an owner-only read endpoint. */
export function apply(ctx) {
  ctx.inject(['llm', 'arkflowRouter'], scoped => {
    let owner, sequence = 0
    const recent = []
    const refreshOwner = () => {
      const key = scoped.arkflowRouter.accountKey()
      if (owner !== key) { owner = key; recent.length = 0 }
      return key
    }
    const adapter = scoped.arkflowRouter.createAdapter(scoped.llm, event => {
      if (!refreshOwner() || owner !== event.accountKey || event.source === 'auxiliary') return
      recent.unshift({
        id: ++sequence, time: Date.now(), category: event.category, source: event.source,
        model: event.model, group: event.groupName || event.provider, ratio: event.ratio,
        success: event.success, code: event.code,
      })
      if (recent.length > 100) recent.pop()
    })
    scoped.effect(() => scoped.llm.registerAdapter(['jev'], adapter), 'jev: managed auto model')
    scoped.effect(() => scoped.connection.fetch.register({
      path: '/api/arkflow-router/history', methods: ['GET'], requestBody: 'buffered',
      async fetch(request) {
        const admitted = scoped.connection.admit({ headers: request.headers })
        if ('rejection' in admitted || admitted.peer.principal.kind !== 'owner' || admitted.peer.interactions !== 'answer') {
          return new Response(null, { status: 403 })
        }
        refreshOwner()
        return Response.json(recent, { headers: { 'cache-control': 'no-store, private' } })
      },
    }), 'jev: read route history')
  })
}
