import { createParser } from 'eventsource-parser'

const serviceUnavailable = 'ARKFLOW_MODEL_UNAVAILABLE'
const failureMessages = {
  ACCOUNT_BALANCE_INSUFFICIENT: 'ArkFlow account balance is insufficient.',
  ARKFLOW_AUTHORIZATION_INVALID: 'ArkFlow device authorization is invalid. Sign in again.',
  ARKFLOW_ACCESS_FORBIDDEN: 'This ArkFlow account cannot access the selected model or group.',
  ARKFLOW_MODEL_UNAVAILABLE: 'The model service is temporarily unavailable.',
  MEMBER_QUOTA_EXCEEDED: '成员额度已用尽。',
  COMPANY_BALANCE_INSUFFICIENT: '企业账户余额不足。',
  AUTH: 'The API key is invalid.',
  QUOTA: 'The request quota is exhausted.',
}

function decode(text) {
  try { return JSON.parse(text) } catch (_invalidJson) { return undefined }
}

function platformCode(body, personalAccount) {
  switch (body?.reason) {
    case 'MEMBER_QUOTA_EXCEEDED': return 'MEMBER_QUOTA_EXCEEDED'
    case 'COMPANY_BALANCE_INSUFFICIENT': return 'COMPANY_BALANCE_INSUFFICIENT'
    case 'insufficient_user_quota': return personalAccount ? 'ACCOUNT_BALANCE_INSUFFICIENT' : 'QUOTA'
    case 'pre_consume_token_quota_failed': return 'QUOTA'
    case 'DESKTOP_UNAVAILABLE': return serviceUnavailable
    case 'DESKTOP_AUTHORIZATION_INVALID': return 'ARKFLOW_AUTHORIZATION_INVALID'
    case 'DESKTOP_ACCESS_FORBIDDEN': return 'ARKFLOW_ACCESS_FORBIDDEN'
    case 'INVALID_API_KEY': return 'AUTH'
  }

  const bareEvent = body?.type === 'error' && !Object.hasOwn(body, 'error')
  const error = body?.error ?? body?.response?.error ?? body?.response?.status_details?.error ?? (bareEvent ? body : undefined)
  // Responses error events carry code directly. The other relay envelopes
  // distinguish reserved platform codes by their new_api_error type.
  if (bareEvent || error?.type === 'new_api_error') {
    switch (error?.code) {
      case 'insufficient_user_quota': return personalAccount ? 'ACCOUNT_BALANCE_INSUFFICIENT' : 'QUOTA'
      case 'pre_consume_token_quota_failed': return 'QUOTA'
      case 'invalid_api_key':
      case 'INVALID_API_KEY': return 'AUTH'
    }
  }
  // The platform masks provider billing failures with the same code as a
  // provider connection failure, so both get the same user-facing message.
  switch (error?.code) {
    case 'do_request_failed':
    case 'channel:invalid_key':
    case 'invalid_api_key':
    case 'insufficient_user_quota':
    case 'insufficient_quota':
    case 'billing_hard_limit_reached': return serviceUnavailable
  }
}

function describe(code) {
  return { code, message: failureMessages[code] }
}

/** Read the structured envelope without carrying provider messages into the session. */
export async function platformHttpFailure(response, personalAccount, read) {
  let code
  if (response.body && /^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '')) {
    const reader = response.body.getReader()
    const chunks = []
    let size = 0
    try {
      while (true) {
        const { value, done } = await read(reader.read())
        if (done) { code = platformCode(decode(Buffer.concat(chunks).toString('utf8')), personalAccount); break }
        size += value.byteLength
        if (size > 64 * 1024) break
        chunks.push(value)
      }
    } finally {
      await reader.cancel().catch(() => {})
      reader.releaseLock()
    }
  }
  // A bare status says nothing about who owns the credential or the balance.
  if (!code && [401, 402, 403].includes(response.status)) code = serviceUnavailable
  return code ? describe(code) : undefined
}

/** Observe SSE framing before the SDK flattens the error to a string. */
export function observePlatformFailures(body, personalAccount, report) {
  const decoder = new TextDecoder()
  let failure
  let reset = false
  const parser = createParser({
    maxBufferSize: 1024 * 1024,
    onError: error => { if (error.type === 'max-buffer-size-exceeded') reset = true },
    onEvent: ({ data }) => { failure ??= platformCode(decode(data), personalAccount) },
  })
  return body.pipeThrough(new TransformStream({
    transform(chunk, controller) {
      parser.feed(decoder.decode(chunk, { stream: true }))
      controller.enqueue(chunk)
      if (failure) {
        report(describe(failure))
        // Drain bytes already received (they may include partial output), then
        // end the SDK stream even if it does not recognize this error event.
        controller.terminate()
      } else if (reset) { parser.reset(); reset = false }
    },
  }))
}
