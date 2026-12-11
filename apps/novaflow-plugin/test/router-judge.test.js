import test from 'node:test'
import assert from 'node:assert/strict'
import { classifyTask, routerCapability } from '../src/router-judge.js'
import { createAutoRouter } from '../src/auto-router.js'

const group = '稳定判定组'
const account = () => ({ state: {connected:true,account:{role:'personal'}},
  generation:1, controller:new AbortController(), accessToken:async ()=>'test-device',
  routerCapability: routerCapability({items:[],auto_router:{group_id:group,model_id:'actual-model',capability:'systemone'}}) })
const input = {task:'写宣传文案',context:'新品'}

test('each desktop choice reaches its exact authorized execution route through the device judge', async () => {
  const routes = {
    sol:'gpt-6.2-sol', astra:'gpt-6.2-astra', opus:'claude-opus-5-5', sonnet:'claude-sonnet-5-5',
    haiku:'claude-haiku-5.5',
  }
  const models = [...new Set(Object.values(routes))].map(id => ({id, provider:'test',ratio:1}))
  for (const [choice, model] of Object.entries(routes)) {
    let judgments = 0, calls = 0
    const adapter = createAutoRouter({routingState:()=>({accountKey:'fixture',models}),
      classify: request => classifyTask(account(), request, async (_, init) => {
        const { questions } = JSON.parse(init.body)
        assert.deepEqual(Object.keys(questions.route.criteria).sort(), Object.keys(routes).sort())
        assert.ok(questions.route.criteria[choice].length > 0)
        judgments++; return Response.json({answers:{route:{choice}}})
      }),
      llm:{ async prepareCall(config) {
        calls++; assert.equal(config.model,model,choice)
        return {config, stream:()=>[{type:'finish',reason:{kind:'stop'}}]}
      } },
    })
    const options = {provider:'jev',model:'auto',sessionId:'s',turn:1,messages:[{role:'user',content:'task'}]}
    await Array.fromAsync(adapter.stream(options)); await Array.fromAsync(adapter.stream(options))
    assert.equal(judgments,1); assert.equal(calls,2)
  }
})

test('sends client routing rules with the existing device credential and catalog binding',async () => {
  const result = await classifyTask(account(),input,async (url,init) => {
    assert.equal(url,'https://www.ycnovaflow.vip/v1/systemone')
    assert.deepEqual(init.headers, {
      Authorization: 'Bearer test-device',
      'X-NovaFlow-Group': encodeURIComponent(group),
      'Content-Type': 'application/json',
    })
    const { questions, ...request } = JSON.parse(init.body)
    assert.deepEqual(request, {model:'actual-model',state:input})
    assert.equal(questions.route.type, 'choice')
    assert.match(questions.route.instructions, /本轮最终交付/)
    return Response.json({answers:{route:{choice:'sonnet'}}})
  })
  assert.equal(result,'structured')
})

test('funding and access failures are fatal; upstream unavailability permits local classification', async () => {
  for (const [reason,status,code] of [
    ['insufficient_user_quota',403,'ACCOUNT_BALANCE_INSUFFICIENT'],['COMPANY_BALANCE_INSUFFICIENT',403,'COMPANY_BALANCE_INSUFFICIENT'],
    ['MEMBER_QUOTA_EXCEEDED',403,'MEMBER_QUOTA_EXCEEDED'],['DESKTOP_ACCESS_FORBIDDEN',403,'ARKFLOW_ACCESS_FORBIDDEN'],
    ['DESKTOP_AUTHORIZATION_INVALID',401,'ARKFLOW_AUTHORIZATION_INVALID'],['DESKTOP_UNAVAILABLE',503,undefined],
  ]) {
    const service=account(); let rejected=false; service.rejectToken=async () => {rejected=true}
    await assert.rejects(classifyTask(service,input,async () => Response.json({reason},{status})),error => {
      assert.equal(error.code,code); assert.equal(!!error.routerFatal,!!code); return true
    })
    assert.equal(rejected,reason==='DESKTOP_AUTHORIZATION_INVALID')
  }
})
