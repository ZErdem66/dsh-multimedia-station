/** API origin used for image endpoints unless configured otherwise. */
export const DEFAULT_API_BASE = 'https://api.openai.com'
/** Environment variable (or credential reference) holding the API key. */
export const DEFAULT_KEY_ENV = 'IMAGE_API_KEY'
/** Environment variable naming the model the user designated, if any. */
export const DEFAULT_MODEL_ENV = 'IMAGE_MODEL'
/** Endpoint type a model must declare to be usable here. */
export const IMAGE_ENDPOINT_TYPE = 'image-generation'
/** Task statuses that end a task. */
export const TERMINAL_STATUSES = new Set(['succeeded', 'failed'])
/** Task statuses an asynchronous server may report. Anything else is treated as non-terminal. */
export const KNOWN_STATUSES = new Set(['queued', 'running', 'succeeded', 'failed'])

/** Structured failure raised by every function in this module. */
export class ImageStudioError extends Error {
  /**
   * @param {string} code - stable identifier callers branch on.
   * @param {string} message - user-facing text; never contains the key.
   * @param {object} [details] - extra JSON-safe facts.
   */
  constructor(
    readonly code: string,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message)
    this.name = 'ImageStudioError'
  }
}

function pickString(value: unknown, fallback: string) {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : fallback
}

export function positiveInt(value: unknown, fallback: number) {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : fallback
}

function stripTrailingSlash(value: string) {
  return value.replace(/\/+$/u, '')
}

function originOf(url: string) {
  return new URL(url).origin
}

function assertHttps(name: string, url: string) {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    throw new ImageStudioError('CONFIG_INVALID', `${name} 不是合法 URL：${url}`)
  }
  if (parsed.protocol !== 'https:')
    throw new ImageStudioError('CONFIG_INVALID', `${name} 必须使用 https：${url}`)
}

/**
 * Merge plugin configuration with environment defaults.
 * @param {object} [config] - plugin row configuration.
 * @param {Record<string, string | undefined>} [env] - environment used for defaults.
 * @returns {object} resolved settings, including the origins allowed to receive the key.
 */
export function resolveSettings(
  config: Record<string, unknown> = {},
  env: Record<string, string | undefined> = process.env,
) {
  const apiBase = stripTrailingSlash(
    pickString(config.apiBase, pickString(env.IMAGE_API_BASE, DEFAULT_API_BASE)),
  )
  const modelsUrl = pickString(
    config.modelsUrl,
    pickString(env.IMAGE_MODELS_URL, `${apiBase}/v1/models`),
  )
  assertHttps('apiBase', apiBase)
  assertHttps('modelsUrl', modelsUrl)
  return {
    apiBase,
    modelsUrl,
    fallbackModelsUrl: `${apiBase}/v1/models`,
    modelsFallback: config.modelsFallback !== false,
    keyEnv: pickString(config.keyEnv, DEFAULT_KEY_ENV),
    defaultModel: pickString(config.defaultModel, pickString(env.IMAGE_MODEL, '')),
    requestTimeoutMs: positiveInt(config.requestTimeoutMs, 60_000),
    pollIntervalMs: positiveInt(config.pollIntervalMs, 5_000),
    waitTimeoutMs: positiveInt(config.waitTimeoutMs, 20 * 60_000),
    maxImageBytes: positiveInt(config.maxImageBytes, 64 * 1024 * 1024),
    // Keep reference images below the common 15 MB multipart request limit,
    // leaving room for form and boundary overhead.
    maxReferenceBytes: positiveInt(config.maxReferenceBytes, 14_000_000),
    authOrigins: new Set([originOf(apiBase), originOf(modelsUrl)]),
  }
}

/** Replace every occurrence of the key in a text so it can be shown safely. */
export function redact(text: unknown, key: string) {
  const value = String(text ?? '')
  return typeof key === 'string' && key !== '' ? value.split(key).join('***') : value
}

export function timeoutSignal(signal: AbortSignal | undefined, ms: number) {
  const controller = new AbortController()
  const timer = setTimeout(
    () => controller.abort(new ImageStudioError('TIMEOUT', `请求超过 ${ms}ms 未返回`)),
    ms,
  )
  const onAbort = () => controller.abort(signal?.reason)
  if (signal !== undefined) {
    if (signal.aborted) onAbort()
    else signal.addEventListener('abort', onAbort, { once: true })
  }
  return {
    signal: controller.signal,
    dispose: () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
    },
  }
}

export function messageOf(error: unknown) {
  if (error instanceof Error)
    return error.cause instanceof Error ? `${error.message}: ${error.cause.message}` : error.message
  return String(error)
}

function apiErrorMessage(status: number, body: ApiResponse | null, key: string) {
  const detail =
    body !== null && typeof body === 'object'
      ? ((typeof body.error === 'object' && body.error !== null ? body.error.message : undefined) ??
        (typeof body.error === 'string' ? body.error : undefined) ??
        (typeof body.message === 'string' ? body.message : undefined))
      : undefined
  return redact(detail === undefined ? `HTTP ${status}` : `HTTP ${status}：${detail}`, key)
}

/**
 * Perform one authenticated API request. The key is attached only to configured
 * origins, redirects are never followed, and a failed write is reported as
 * uncertain rather than retried.
 * @returns {Promise<object>} the parsed JSON body.
 */
export async function apiRequest(
  settings: Settings,
  key: string,
  url: string,
  { method = 'GET', json, form, signal, fetchImpl = fetch }: RequestOptions = {},
): Promise<ApiResponse> {
  if (typeof key !== 'string' || key === '')
    throw new ImageStudioError('KEY_MISSING', '未配置 API 密钥')
  const origin = originOf(url)
  if (!settings.authOrigins.has(origin)) {
    throw new ImageStudioError(
      'AUTH_HOST_NOT_ALLOWED',
      `拒绝向未列入白名单的来源 ${origin} 发送密钥`,
    )
  }
  const headers: Record<string, string> = {
    Authorization: `Bearer ${key}`,
    Accept: 'application/json',
  }
  const init: RequestInit = { method, headers, redirect: 'manual' }
  if (json !== undefined) {
    headers['Content-Type'] = 'application/json'
    init.body = JSON.stringify(json)
  } else if (form !== undefined) {
    // The HTTP library writes the multipart Content-Type and boundary.
    init.body = form
  }
  const timeout = timeoutSignal(signal, settings.requestTimeoutMs)
  let response: Response
  try {
    response = await fetchImpl(url, { ...init, signal: timeout.signal })
  } catch (error) {
    const reason = timeout.signal.reason
    const timedOut = reason instanceof ImageStudioError && reason.code === 'TIMEOUT'
    const text = redact(timedOut ? reason.message : messageOf(error), key)
    if (method === 'GET') throw new ImageStudioError('NETWORK', `请求失败：${text}`, { url })
    throw new ImageStudioError(
      'SUBMIT_UNCERTAIN',
      `提交结果不确定（${text}）。服务器可能已受理或计费；请先核对使用日志，不要直接重复提交。`,
      { url },
    )
  } finally {
    timeout.dispose()
  }
  const status = response.status
  if (status >= 300 && status < 400) {
    throw new ImageStudioError(
      'UNEXPECTED_REDIRECT',
      `API 返回了重定向（HTTP ${status}），已拒绝跟随，以免密钥泄露到其他来源`,
    )
  }
  const text = await response.text().catch(() => '')
  let body: ApiResponse | null = null
  try {
    body = text === '' ? null : JSON.parse(text)
  } catch {
    body = null
  }
  if (response.ok) {
    if (body === null || typeof body !== 'object') {
      throw new ImageStudioError('BAD_RESPONSE', `API 返回的不是 JSON（HTTP ${status}）`)
    }
    return body
  }
  const message = apiErrorMessage(status, body, key)
  if (
    body === null &&
    (status === 403 ||
      status === 503 ||
      /text\/html/iu.test(response.headers.get('content-type') ?? ''))
  ) {
    throw new ImageStudioError(
      'BLOCKED',
      `${origin} 返回了非 API 响应（${message}），请求被网关或防护页拦截`,
      { url, status },
    )
  }
  if (method !== 'GET' && (status >= 500 || status === 524)) {
    throw new ImageStudioError(
      'SUBMIT_UNCERTAIN',
      `提交返回 ${message}。服务器可能已受理或计费；请先核对使用日志，不要直接重复提交。`,
      { url, status },
    )
  }
  if (status === 429)
    throw new ImageStudioError(
      'RATE_LIMITED',
      `被限流（${message}）。请等待已有任务完成并按服务端提示退避。`,
      { url, status },
    )
  throw new ImageStudioError('API_ERROR', message, { url, status })
}

export type Settings = ReturnType<typeof resolveSettings>
export interface Transport {
  signal?: AbortSignal | undefined
  fetchImpl?: typeof fetch
}
interface RequestOptions extends Transport {
  method?: 'GET' | 'POST'
  json?: unknown
  form?: FormData
}
export interface ApiResponse {
  data?: unknown
  task_id?: unknown
  id?: unknown
  status?: unknown
  result?: unknown
  error?: string | { message?: unknown } | null
  message?: unknown
}
