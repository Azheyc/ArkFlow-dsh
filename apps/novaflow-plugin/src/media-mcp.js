import { equalSecret, NovaError } from './protocol.js'

const MCP_PATH = '/novaflow/novaflow-image/mcp'
const BODY_LIMIT = 512 * 1024
const PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']
export const MEDIA_MCP_INSTRUCTIONS = [
  'ArkFlow media tools use the current ArkFlow account. For image generation the client tries the model and billing group from ArkFlow Settings > Models first. After a confirmed model or upstream generation failure, the client may try up to two other authorized image models within the same local job, preferring the selected billing group. The final model and group are returned with the result. Report their names or IDs if failedAttempts is present and generation succeeded. Only when the user explicitly names a media model such as Seedream or Seedance, use list_models to resolve the exact authorized ID and pass requested_model for this job. If several versions or billing groups match, ask which one to use. Never invent a model parameter for an ordinary request. The default image model can be used automatically when it has exactly one authorized group.',
  'For a requested image resolution, set resolution or explicit pixel size on the original generation call. Deliver only the original files returned by ArkFlow for that request. Never upscale, enlarge, or resample generated images using shell commands, scripts, another tool, or an external service. Use the measured width and height in images, never the requested size, when describing the output. On a size mismatch or when dimensions cannot be verified, report that fact and preserve the originals.',
  'For an ordinary video request, omit model, group and retry_of so the client uses the active video selection. If there is no selection, ask the user to choose one in Settings > Models. For a user-named video model use requested_model with its exact authorized ID even when it differs from the saved selection.',
  'For video failures, report the diagnostic reason, stage and available request or task IDs. When canChangeModel is true and another model can address the failure, use list_models with kind=video to find an authorized alternative. Once the user has authorized the new model and billing group, call generate_video with retry_of set to the failed local job id, the exact model and group, and the desired video inputs. This creates a separately billable job and keeps the saved preference. For a diagnostic on a running job, call generation_result with the original id. Never switch video billing groups or retry a submitted video job automatically.',
  'generation_result polls the ID returned by an asynchronous generation. Never ask for platform API keys. Relative reference and output paths use the calling session’s working directory. For a chat image, pass its full sha256: attachment ID or its normalized read-only path. Poll jobs in the workspace where they were submitted. If a result is unknown, it may already be billed: do not resubmit automatically and ask the user to check ArkFlow history.',
].join(' ')
const string = {type:'string',minLength:1}
const requestedModel = { ...string, description: 'Only if the user explicitly names a media model. Exact authorized ID from list_models for this job; otherwise omit.' }
const references = {type:'array',items:string}
const properties = {
  prompt:string, path:string, reference_images:references,
  size:string, quality:string, background:string,
}
export const MEDIA_MCP_TOOLS = [
  {name:'generate_image',description:'Generate an image starting with the active model and billing group in ArkFlow Settings > Models, with automatic fallback after confirmed model failures. Only when the user names a model, pass the exact ID from list_models as requested_model; this pins the job to that model. Use resolution (1K, 2K, 4K or auto) with a ratio in size, or give an explicit pixel size. Explicit pixels take precedence. Report the measured original size and deliver the returned files as-is. Post-generation upscaling is prohibited. Use complexity for models that support it. Poll a running result with generation_result.',inputSchema:{type:'object',properties:{...properties,requested_model:requestedModel,group:{...string,description:'Billing group for a user-named model, when needed to disambiguate.'},complexity:{type:'string',enum:['low','medium','high']},resolution:{type:'string',enum:['1K','2K','4K','auto']},n:{type:'integer',minimum:1,maximum:4},allow_fallback:{type:'boolean',description:'Defaults to true. Set false when the user requires the selected model or billing group.'}},required:['prompt'],additionalProperties:false}},
  {name:'generate_video',description:'Generate a video with the active video model and billing group in ArkFlow Settings > Models. Omit model and group for ordinary generation. After a failure with canChangeModel=true, use retry_of and an exact authorized model and group confirmed by the user to submit a new job.',inputSchema:{type:'object',properties:{prompt:string,requested_model:requestedModel,model:{...string,description:'Exact authorized alternative video model. Omit for ordinary requests.'},group:{...string,description:'Exact billing group of the alternative model. Omit for ordinary requests.'},retry_of:{...string,description:'Local job ID of a failed video with canChangeModel=true. Requires an alternate model and its billing group.'},image:string,reference_images:references,size:string,seconds:{type:'integer',minimum:1},path:string},required:['prompt'],additionalProperties:false}},
  {name:'generation_result',description:'Read the status and output of a ArkFlow asynchronous image or video generation by its returned ID.',inputSchema:{type:'object',properties:{id:string},required:['id'],additionalProperties:false}},
  {name:'list_models',description:'List the current account’s authorized ArkFlow image or video model IDs and groups, with the active selections from Settings > Models, including the default image selection when available.',inputSchema:{type:'object',properties:{kind:{type:'string',enum:['image','video']}},additionalProperties:false}},
]
const loopback = address => address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1'
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value)
function valid(value,schema) {
  if (schema.type === 'object') return object(value) && (schema.required || []).every(key=>Object.hasOwn(value,key)) && Object.entries(value).every(([key,entry])=>Object.hasOwn(schema.properties,key) && valid(entry,schema.properties[key]))
  if (schema.type === 'array') return Array.isArray(value) && value.every(entry=>valid(entry,schema.items))
  if (schema.type === 'string') return typeof value === 'string' && (!schema.minLength || value.trim().length >= schema.minLength) && (!schema.enum || schema.enum.includes(value))
  if (schema.type === 'integer') return Number.isSafeInteger(value) && (schema.minimum === undefined || value >= schema.minimum) && (schema.maximum === undefined || value <= schema.maximum)
  if (schema.type === 'boolean') return typeof value === 'boolean'
  return false
}
class RequestError extends Error {
  constructor(status,code,rpc=-32600) { super(code);this.status=status;this.code=code;this.rpc=rpc }
}
function reply(res,status,value) {
  if (res.destroyed || res.writableEnded) return
  const headers = {'Cache-Control':'no-store, private','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'}
  if (status === 405) headers.Allow='POST'
  if (value === undefined) {res.writeHead(status,headers);res.end();return}
  res.writeHead(status,{...headers,'Content-Type':'application/json; charset=utf-8'})
  res.end(JSON.stringify(value))
}
function rpcError(res,status,id,code,message) {reply(res,status,{jsonrpc:'2.0',id,error:{code,message}})}
function readBody(req,signal) {
  const length=req.headers['content-length']
  if (length !== undefined && (!/^\d+$/.test(length) || Number(length)>BODY_LIMIT)) {req.resume();return Promise.reject(new RequestError(413,'BODY_TOO_LARGE'))}
  return new Promise((resolve,reject)=>{
    let size=0;const chunks=[]
    const cleanup=()=>{req.removeListener('data',data);req.removeListener('end',end);req.removeListener('error',error);req.removeListener('aborted',closed);signal.removeEventListener('abort',abort)}
    const fail=value=>{cleanup();req.resume();reject(value)}
    const data=chunk=>{size+=chunk.length;if(size>BODY_LIMIT)return fail(new RequestError(413,'BODY_TOO_LARGE'));chunks.push(chunk)}
    const end=()=>{cleanup();resolve(Buffer.concat(chunks).toString('utf8'))}
    const error=()=>fail(new RequestError(400,'INVALID_BODY'))
    const closed=()=>fail(new RequestError(400,'CLIENT_CLOSED'))
    const abort=()=>fail(new RequestError(503,'MEDIA_MCP_DISPOSED'))
    req.on('data',data);req.once('end',end);req.once('error',error);req.once('aborted',closed);signal.addEventListener('abort',abort,{once:true})
    if(signal.aborted)abort()
  })
}
function cancellable(work,signal) {
  if(signal.aborted)return Promise.reject(new RequestError(503,'MEDIA_MCP_DISPOSED'))
  return new Promise((resolve,reject)=>{
    const abort=()=>reject(new RequestError(503,'MEDIA_MCP_DISPOSED'))
    signal.addEventListener('abort',abort,{once:true})
    Promise.resolve(work).then(resolve,reject).finally(()=>signal.removeEventListener('abort',abort))
  })
}

/** Stateless Streamable HTTP MCP endpoint. No platform credentials enter this protocol.
 * This implements the standard JSON response mode, verified against the installed
 * MCP client SDK. It needs no optional server-side SDK or per-client sessions.
 */
export function createMediaMcp({service,origin,key,resolveContext}) {
  const local=new URL(origin)
  if(local.protocol!=='http:' || local.hostname!=='127.0.0.1' || !local.port || local.username || local.password || local.search || local.hash || local.pathname!=='/' || typeof key!=='string' || key.length<32 || /\s/.test(key))throw new Error('Invalid media MCP configuration')
  for(const method of ['generateImage','generateVideo','generationResult','listModels'])if(typeof service?.[method]!=='function')throw new Error('Media MCP service unavailable')
  const tools=structuredClone(MEDIA_MCP_TOOLS)
  const active=new Set();let disposed=false
  async function invoke(name,args,signal,meta) {
    const tool=tools.find(tool=>tool.name===name)
    if(!tool)throw new RequestError(200,'UNKNOWN_TOOL',-32602)
    if(!valid(args,tool.inputSchema))throw new RequestError(200,'INVALID_PARAMS',-32602)
    const method={generate_image:'generateImage',generate_video:'generateVideo',generation_result:'generationResult',list_models:'listModels'}[name]
    try {
      const result=await cancellable(Promise.resolve().then(()=>service[method](args,resolveContext?.(name,meta))),signal)
      if(signal.aborted)throw new RequestError(503,'MEDIA_MCP_DISPOSED')
      return {content:[{type:'text',text:JSON.stringify(result)}]}
    } catch(error) {
      if(error instanceof RequestError)throw error
      return {isError:true,content:[{type:'text',text:JSON.stringify({status:'error',code:error instanceof NovaError ? error.code : 'MEDIA_OPERATION_FAILED'})}]}
    }
  }
  async function handler(req,res) {
    let id=null,controller
    const close=()=>{if(!res.writableFinished)controller?.abort()}
    try {
      if(disposed)throw new RequestError(503,'MEDIA_MCP_DISPOSED')
      if(req.headers.host!==local.host || !loopback(req.socket?.remoteAddress) || (req.headers.origin!==undefined && req.headers.origin!==local.origin) || req.headers['sec-fetch-site']==='cross-site')throw new RequestError(403,'FORBIDDEN')
      const supplied=typeof req.headers.authorization==='string'?/^Bearer ([^\s]+)$/i.exec(req.headers.authorization)?.[1]:undefined
      if(!equalSecret(supplied,key))throw new RequestError(401,'UNAUTHORIZED')
      if(req.url!==MCP_PATH)throw new RequestError(404,'NOT_FOUND')
      if(req.method!=='POST')throw new RequestError(405,'METHOD_NOT_ALLOWED')
      if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '') || (req.headers['content-encoding'] && req.headers['content-encoding']!=='identity'))throw new RequestError(415,'UNSUPPORTED_BODY')
      const version=req.headers['mcp-protocol-version']
      if(version!==undefined && (typeof version!=='string' || !PROTOCOLS.includes(version)))throw new RequestError(400,'UNSUPPORTED_PROTOCOL_VERSION')
      controller=new AbortController();active.add(controller);res.once('close',close)
      const text=await readBody(req,controller.signal)
      let message;try{message=JSON.parse(text)}catch{throw new RequestError(400,'PARSE_ERROR',-32700)}
      if(!object(message) || message.jsonrpc!=='2.0' || typeof message.method!=='string' || (Object.hasOwn(message,'id') && typeof message.id!=='string' && !(typeof message.id==='number' && Number.isFinite(message.id))))throw new RequestError(400,'INVALID_REQUEST')
      if(!Object.hasOwn(message,'id')) {
        if(!message.method.startsWith('notifications/'))throw new RequestError(400,'INVALID_REQUEST')
        reply(res,202);return
      }
      id=message.id
      const params=message.params ?? {}
      if(!object(params))throw new RequestError(200,'INVALID_PARAMS',-32602)
      let result
      if(message.method==='initialize') {
        if(typeof params.protocolVersion!=='string' || !object(params.capabilities) || !object(params.clientInfo) || typeof params.clientInfo.name!=='string' || typeof params.clientInfo.version!=='string')throw new RequestError(200,'INVALID_PARAMS',-32602)
        result={protocolVersion:PROTOCOLS.includes(params.protocolVersion)?params.protocolVersion:PROTOCOLS[0],capabilities:{tools:{listChanged:false}},serverInfo:{name:'novaflow-image',version:'1.0.0'},instructions:MEDIA_MCP_INSTRUCTIONS}
      } else if(message.method==='ping')result={}
      else if(message.method==='tools/list')result={tools}
      else if(message.method==='tools/call') {
        if(typeof params.name!=='string')throw new RequestError(200,'INVALID_PARAMS',-32602)
        result=await invoke(params.name,params.arguments ?? {},controller.signal,params._meta)
      } else throw new RequestError(200,'METHOD_NOT_FOUND',-32601)
      reply(res,200,{jsonrpc:'2.0',id,result})
    } catch(error) {
      if(error instanceof RequestError)rpcError(res,error.status,id,error.rpc,error.code)
      else rpcError(res,500,id,-32603,'INTERNAL_ERROR')
    } finally {res.removeListener('close',close);if(controller)active.delete(controller)}
  }
  return {handler,dispose(){disposed=true;for(const controller of active)controller.abort();active.clear()},instructions:MEDIA_MCP_INSTRUCTIONS,tools:structuredClone(tools)}
}
