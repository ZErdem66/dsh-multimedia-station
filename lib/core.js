/**
 * Zero-dependency client for an OpenAI-compatible image-generation API.
 *
 * Rules encoded here:
 * - Generation and edits use `/v1/images/generations` and `/v1/images/edits`.
 *   A server that answers with image data is done; one that answers with a
 *   `task_id` is polled through `/v1/images/tasks/{task_id}` instead.
 * - The model list is never hard-coded. Every run queries `/v1/models` with the
 *   caller's key and keeps entries whose `supported_endpoint_types` contains
 *   `image-generation`. A catalog that declares no endpoint types at all (the
 *   plain OpenAI shape) yields every listed model id.
 * - A model the caller named is never replaced. An unavailable model is an error.
 * - Local waiting never cancels the server task, and an uncertain submission is
 *   never repeated automatically.
 * - The `Authorization` header is attached only to the configured API origins.
 *   Image downloads never carry the key.
 * - Optional request fields the caller did not confirm are omitted.
 *
 * The module performs no filesystem or environment access by itself: callers pass
 * the key, the settings, and (for saving) an output directory.
 *
 * @module dsh-multimedia-station/core
 */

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

/** Fields the caller may not override through `extra`. */
const RESERVED_FIELDS = new Set(['model', 'prompt', 'n', 'size', 'quality', 'response_format', 'stream'])

const EXTENSION_BY_MEDIA_TYPE = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
}

/** Structured failure raised by every function in this module. */
export class ImageStudioError extends Error {
  /**
   * @param {string} code - stable identifier callers branch on.
   * @param {string} message - user-facing text; never contains the key.
   * @param {object} [details] - extra JSON-safe facts.
   */
  constructor(code, message, details = {}) {
    super(message)
    this.name = 'ImageStudioError'
    this.code = code
    this.details = details
  }
}

function pickString(value, fallback) {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : fallback
}

function positiveInt(value, fallback) {
  return Number.isInteger(value) && value > 0 ? value : fallback
}

function stripTrailingSlash(value) {
  return value.replace(/\/+$/u, '')
}

function originOf(url) {
  return new URL(url).origin
}

function assertHttps(name, url) {
  let parsed
  try {
    parsed = new URL(url)
  } catch {
    throw new ImageStudioError('CONFIG_INVALID', `${name} 不是合法 URL：${url}`)
  }
  if (parsed.protocol !== 'https:') throw new ImageStudioError('CONFIG_INVALID', `${name} 必须使用 https：${url}`)
}

/**
 * Merge plugin configuration with environment defaults.
 * @param {object} [config] - plugin row configuration.
 * @param {Record<string, string | undefined>} [env] - environment used for defaults.
 * @returns {object} resolved settings, including the origins allowed to receive the key.
 */
export function resolveSettings(config = {}, env = process.env) {
  const apiBase = stripTrailingSlash(pickString(config.apiBase, pickString(env.IMAGE_API_BASE, DEFAULT_API_BASE)))
  const modelsUrl = pickString(config.modelsUrl, pickString(env.IMAGE_MODELS_URL, `${apiBase}/v1/models`))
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
export function redact(text, key) {
  const value = String(text ?? '')
  return typeof key === 'string' && key !== '' ? value.split(key).join('***') : value
}

function timeoutSignal(signal, ms) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(new ImageStudioError('TIMEOUT', `请求超过 ${ms}ms 未返回`)), ms)
  const onAbort = () => controller.abort(signal.reason)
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

function messageOf(error) {
  if (error instanceof Error) return error.cause instanceof Error ? `${error.message}: ${error.cause.message}` : error.message
  return String(error)
}

function apiErrorMessage(status, body, key) {
  const detail = body !== null && typeof body === 'object'
    ? (typeof body.error === 'object' && body.error !== null ? body.error.message : undefined)
      ?? (typeof body.error === 'string' ? body.error : undefined)
      ?? (typeof body.message === 'string' ? body.message : undefined)
    : undefined
  return redact(detail === undefined ? `HTTP ${status}` : `HTTP ${status}：${detail}`, key)
}

/**
 * Perform one authenticated API request. The key is attached only to configured
 * origins, redirects are never followed, and a failed write is reported as
 * uncertain rather than retried.
 * @returns {Promise<object>} the parsed JSON body.
 */
async function apiRequest(settings, key, url, { method = 'GET', json, form, signal, fetchImpl = fetch } = {}) {
  if (typeof key !== 'string' || key === '') throw new ImageStudioError('KEY_MISSING', '未配置 API 密钥')
  const origin = originOf(url)
  if (!settings.authOrigins.has(origin)) {
    throw new ImageStudioError('AUTH_HOST_NOT_ALLOWED', `拒绝向未列入白名单的来源 ${origin} 发送密钥`)
  }
  const headers = { Authorization: `Bearer ${key}`, Accept: 'application/json' }
  const init = { method, headers, redirect: 'manual' }
  if (json !== undefined) {
    headers['Content-Type'] = 'application/json'
    init.body = JSON.stringify(json)
  } else if (form !== undefined) {
    // The HTTP library writes the multipart Content-Type and boundary.
    init.body = form
  }
  const timeout = timeoutSignal(signal, settings.requestTimeoutMs)
  let response
  try {
    response = await fetchImpl(url, { ...init, signal: timeout.signal })
  } catch (error) {
    const reason = timeout.signal.reason
    const timedOut = reason instanceof ImageStudioError && reason.code === 'TIMEOUT'
    const text = redact(timedOut ? reason.message : messageOf(error), key)
    if (method === 'GET') throw new ImageStudioError('NETWORK', `请求失败：${text}`, { url })
    throw new ImageStudioError('SUBMIT_UNCERTAIN', `提交结果不确定（${text}）。服务器可能已受理或计费；请先核对使用日志，不要直接重复提交。`, { url })
  } finally {
    timeout.dispose()
  }
  const status = response.status
  if (status >= 300 && status < 400) {
    throw new ImageStudioError('UNEXPECTED_REDIRECT', `API 返回了重定向（HTTP ${status}），已拒绝跟随，以免密钥泄露到其他来源`)
  }
  const text = await response.text().catch(() => '')
  let body = null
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
  if (body === null && (status === 403 || status === 503 || /text\/html/iu.test(response.headers.get('content-type') ?? ''))) {
    throw new ImageStudioError('BLOCKED', `${origin} 返回了非 API 响应（${message}），请求被网关或防护页拦截`, { url, status })
  }
  if (method !== 'GET' && (status >= 500 || status === 524)) {
    throw new ImageStudioError('SUBMIT_UNCERTAIN', `提交返回 ${message}。服务器可能已受理或计费；请先核对使用日志，不要直接重复提交。`, { url, status })
  }
  if (status === 429) throw new ImageStudioError('RATE_LIMITED', `被限流（${message}）。请等待已有任务完成并按服务端提示退避。`, { url, status })
  throw new ImageStudioError('API_ERROR', message, { url, status })
}

function isImageModel(entry) {
  return typeof entry?.id === 'string'
    && Array.isArray(entry.supported_endpoint_types)
    && entry.supported_endpoint_types.includes(IMAGE_ENDPOINT_TYPE)
}

/** Whether any catalog entry declares endpoint capabilities at all. */
function declaresEndpointTypes(data) {
  return data.some(entry => Array.isArray(entry?.supported_endpoint_types))
}

/**
 * Query the live model catalog with the caller's key and keep the image models.
 * The primary URL is always tried first; the configured API origin's own
 * `/v1/models` is consulted only when the primary is blocked by a non-API
 * response, and the answer says when that happened.
 * @returns {Promise<{models: Array<{id: string, endpointTypes: string[]}>, totalModels: number, source: string, fallbackUsed: boolean, queriedAt: string}>}
 */
export async function fetchCatalog(settings, key, options = {}) {
  const attempts = [settings.modelsUrl]
  let primaryBlock = null
  for (const url of attempts) {
    try {
      const body = await apiRequest(settings, key, url, { ...options, method: 'GET' })
      const data = Array.isArray(body.data) ? body.data : []
      // A plain OpenAI catalog does not declare endpoint types, so filtering by
      // `image-generation` would hide every model. Only filter when at least one
      // entry declares capabilities; otherwise return every listed model.
      const declared = declaresEndpointTypes(data)
      const models = declared
        ? data.filter(isImageModel).map(entry => ({ id: entry.id, endpointTypes: [...entry.supported_endpoint_types] }))
        : data.filter(entry => typeof entry?.id === 'string').map(entry => ({ id: entry.id, endpointTypes: [] }))
      return {
        models,
        totalModels: data.length,
        source: url,
        fallbackUsed: url !== settings.modelsUrl,
        queriedAt: new Date().toISOString(),
      }
    } catch (error) {
      const canFallBack = error instanceof ImageStudioError
        && error.code === 'BLOCKED'
        && settings.modelsFallback
        && !attempts.includes(settings.fallbackModelsUrl)
      if (!canFallBack) {
        if (error instanceof ImageStudioError && primaryBlock !== null) {
          error.message = `${error.message}（首选地址 ${settings.modelsUrl} 此前被拦截：${primaryBlock}）`
        }
        throw error
      }
      primaryBlock = error.message
      attempts.push(settings.fallbackModelsUrl)
    }
  }
  throw new ImageStudioError('BLOCKED', `模型查询失败：${primaryBlock ?? '未知错误'}`)
}

/**
 * Refuse a model the live catalog does not list. No substitution is attempted.
 * @param {object} catalog - result of {@link fetchCatalog}.
 * @param {string} model - complete model id the caller named.
 */
export function assertModelAvailable(catalog, model) {
  if (catalog.models.some(entry => entry.id === model)) return
  const available = catalog.models.map(entry => entry.id)
  const list = available.length === 0 ? '（当前密钥下没有可用的图像模型，请检查分组和权限）' : available.join('、')
  throw new ImageStudioError('MODEL_UNAVAILABLE', `模型 "${model}" 当前不可用：它不在本次查询的 image-generation 列表中，不会自动替换。可用模型：${list}`, { model, available })
}

function normalizeRequest(request) {
  const prompt = typeof request.prompt === 'string' ? request.prompt.trim() : ''
  if (prompt === '') throw new ImageStudioError('INVALID_ARGUMENT', 'prompt 不能为空')
  if (typeof request.model !== 'string' || request.model.trim() === '') {
    throw new ImageStudioError('MODEL_REQUIRED', '必须指定模型；请先查询模型列表并选择，或配置 IMAGE_MODEL')
  }
  const n = request.n ?? 1
  if (!Number.isInteger(n) || n < 1 || n > 10) throw new ImageStudioError('INVALID_ARGUMENT', 'n 必须是 1 到 10 的整数（实际上限取决于模型）')
  return { model: request.model, prompt, n }
}

/**
 * Build the JSON body of a text-to-image request: only `model`, `prompt`, `n`
 * plus the optional fields the caller explicitly confirmed.
 */
export function buildGenerationBody(request) {
  const body = normalizeRequest(request)
  if (request.size !== undefined) body.size = request.size
  if (request.quality !== undefined) body.quality = request.quality
  if (request.responseFormat !== undefined) body.response_format = request.responseFormat
  for (const [name, value] of Object.entries(request.extra ?? {})) {
    if (RESERVED_FIELDS.has(name)) throw new ImageStudioError('INVALID_ARGUMENT', `extra 不能覆盖字段 ${name}`)
    if (value !== undefined) body[name] = value
  }
  return body
}

/**
 * Interpret a successful submission. OpenAI-compatible servers answer with
 * `data` immediately; servers that run asynchronously answer with a task id.
 * @returns {{kind: 'sync', data: object[]} | {kind: 'async', taskId: string, status: string}}
 */
function readSubmission(body, key) {
  if (Array.isArray(body?.data)) return { kind: 'sync', data: body.data }
  const taskId = body?.task_id ?? body?.id
  if (typeof taskId === 'string' && taskId !== '') {
    return { kind: 'async', taskId, status: typeof body.status === 'string' ? body.status : 'queued' }
  }
  throw new ImageStudioError(
    'NO_TASK_ID',
    `提交已返回成功，但响应里既没有 data 图片，也没有 task_id：${redact(JSON.stringify(body).slice(0, 300), key)}`,
  )
}

/**
 * Submit a text-to-image request. Never retried.
 * @returns {Promise<{kind: 'sync', data: object[]} | {kind: 'async', taskId: string, status: string}>}
 */
export async function submitGeneration(settings, key, request, options = {}) {
  const body = buildGenerationBody(request)
  const answer = await apiRequest(settings, key, `${settings.apiBase}/v1/images/generations`, { ...options, method: 'POST', json: body })
  return readSubmission(answer, key)
}

/**
 * Submit an image-edit request with one reference image (`image`) or several
 * (`image[]`). Call only when the current model's documentation confirms edits
 * support.
 * @param {{model: string, prompt: string, n?: number, size?: string, quality?: string, responseFormat?: string, images: Array<{bytes: Uint8Array, mediaType: string, name: string}>}} request
 * @returns {Promise<{kind: 'sync', data: object[]} | {kind: 'async', taskId: string, status: string}>}
 */
export async function submitEdit(settings, key, request, options = {}) {
  const base = normalizeRequest(request)
  const images = request.images ?? []
  if (images.length === 0) throw new ImageStudioError('INVALID_ARGUMENT', '改图至少需要一张参考图')
  const total = images.reduce((sum, image) => sum + image.bytes.byteLength, 0)
  if (total > settings.maxReferenceBytes) {
    throw new ImageStudioError('INVALID_ARGUMENT', `参考图总大小 ${total} 字节超过上限 ${settings.maxReferenceBytes} 字节；请压缩后重试`)
  }
  const form = new FormData()
  form.set('model', base.model)
  form.set('prompt', base.prompt)
  form.set('n', String(base.n))
  if (request.size !== undefined) form.set('size', request.size)
  if (request.quality !== undefined) form.set('quality', request.quality)
  if (request.responseFormat !== undefined) form.set('response_format', request.responseFormat)
  const field = images.length > 1 ? 'image[]' : 'image'
  for (const image of images) form.append(field, new Blob([image.bytes], { type: image.mediaType }), image.name)
  const answer = await apiRequest(settings, key, `${settings.apiBase}/v1/images/edits`, { ...options, method: 'POST', form })
  return readSubmission(answer, key)
}

/**
 * Read an asynchronous task once.
 * @returns {Promise<{taskId: string, status: string, unknownStatus: boolean, result: object | null, error: string | null}>}
 */
export async function fetchTask(settings, key, taskId, options = {}) {
  if (typeof taskId !== 'string' || taskId.trim() === '') throw new ImageStudioError('INVALID_ARGUMENT', 'task_id 不能为空')
  const body = await apiRequest(settings, key, `${settings.apiBase}/v1/images/tasks/${encodeURIComponent(taskId.trim())}`, { ...options, method: 'GET' })
  const status = typeof body.status === 'string' ? body.status : 'unknown'
  const error = body.error
  return {
    taskId: typeof body.task_id === 'string' ? body.task_id : taskId.trim(),
    status,
    unknownStatus: !KNOWN_STATUSES.has(status),
    result: body.result !== null && typeof body.result === 'object' ? body.result : null,
    error: typeof error === 'string' ? error : typeof error?.message === 'string' ? error.message : null,
  }
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(signal.reason ?? new Error('aborted'))
    }
    if (signal?.aborted === true) {
      onAbort()
      return
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

/**
 * Poll the same task until it ends or the local deadline passes. A timeout is
 * reported as `timedOut`, never as a failure, and nothing is resubmitted.
 * Transient read errors back off and continue with the same task id.
 * @returns {Promise<{task: object | null, timedOut: boolean, pollError: string | null}>}
 */
export async function waitForTask(settings, key, taskId, options = {}) {
  const timeoutMs = positiveInt(options.timeoutMs, settings.waitTimeoutMs)
  const intervalMs = positiveInt(options.intervalMs, settings.pollIntervalMs)
  const deadline = Date.now() + timeoutMs
  let delay = intervalMs
  let task = null
  let pollError = null
  for (;;) {
    try {
      task = await fetchTask(settings, key, taskId, options)
      pollError = null
      delay = intervalMs
      if (TERMINAL_STATUSES.has(task.status)) return { task, timedOut: false, pollError: null }
    } catch (error) {
      if (!(error instanceof ImageStudioError)) throw error
      if (error.code === 'API_ERROR' && error.details.status === 404) {
        throw new ImageStudioError('TASK_NOT_FOUND', `任务 ${taskId} 不存在（HTTP 404）`, { taskId })
      }
      if (error.code === 'API_ERROR' || error.code === 'KEY_MISSING' || error.code === 'AUTH_HOST_NOT_ALLOWED') throw error
      pollError = error.message
      delay = Math.min(delay * 2, 30_000)
    }
    const remaining = deadline - Date.now()
    if (remaining <= 0) return { task, timedOut: true, pollError }
    await sleep(Math.min(delay, remaining), options.signal)
  }
}

function startsWith(data, offset, bytes) {
  if (data.byteLength < offset + bytes.length) return false
  return bytes.every((byte, index) => data[offset + index] === byte)
}

function startsWithAscii(data, offset, text) {
  return startsWith(data, offset, [...text].map(character => character.charCodeAt(0)))
}

/** Identify a supported image format from its file signature. */
export function sniffImageMediaType(data) {
  if (startsWith(data, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png'
  if (startsWith(data, 0, [0xff, 0xd8, 0xff])) return 'image/jpeg'
  if (startsWithAscii(data, 0, 'GIF87a') || startsWithAscii(data, 0, 'GIF89a')) return 'image/gif'
  if (startsWithAscii(data, 0, 'RIFF') && startsWithAscii(data, 8, 'WEBP')) return 'image/webp'
  return undefined
}

/**
 * Download one image URL without any credential. Redirects are followed
 * manually so no header is ever forwarded to another host.
 * @returns {Promise<Uint8Array>}
 */
export async function downloadWithoutAuth(url, { maxBytes, signal, fetchImpl = fetch } = {}) {
  let current = url
  for (let hop = 0; hop < 6; hop += 1) {
    let parsed
    try {
      parsed = new URL(current)
    } catch {
      throw new ImageStudioError('DOWNLOAD_FAILED', '图片链接不是合法 URL')
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new ImageStudioError('DOWNLOAD_FAILED', `不支持的图片链接协议：${parsed.protocol}`)
    }
    const timeout = timeoutSignal(signal, 120_000)
    let response
    try {
      // No Authorization header and no cookies: image storage must never see the key.
      response = await fetchImpl(current, { method: 'GET', redirect: 'manual', signal: timeout.signal })
    } catch (error) {
      throw new ImageStudioError('DOWNLOAD_FAILED', `图片下载失败：${messageOf(error)}`)
    } finally {
      timeout.dispose()
    }
    const location = response.headers.get('location')
    if (response.status >= 300 && response.status < 400 && location !== null) {
      current = new URL(location, current).toString()
      continue
    }
    if (!response.ok) throw new ImageStudioError('DOWNLOAD_FAILED', `图片下载失败：HTTP ${response.status}`)
    const bytes = new Uint8Array(await response.arrayBuffer())
    if (Number.isInteger(maxBytes) && bytes.byteLength > maxBytes) {
      throw new ImageStudioError('DOWNLOAD_FAILED', `图片大小 ${bytes.byteLength} 字节超过上限 ${maxBytes} 字节`)
    }
    return bytes
  }
  throw new ImageStudioError('DOWNLOAD_FAILED', '图片下载重定向次数过多')
}

/**
 * Save every image of a succeeded task into `outputDir`.
 * @param {{result: object | null}} task - normalized task from {@link fetchTask}.
 * @param {{outputDir: string, basename: string, maxBytes?: number, signal?: AbortSignal, fetchImpl?: Function, writeFile?: Function}} options
 *   `writeFile(file, bytes)` defaults to an exclusive `node:fs/promises` write.
 * @returns {Promise<Array<{path: string, bytes: number, mediaType: string | null, source: 'url' | 'b64_json'}>>}
 */
export async function saveTaskImages(task, options) {
  const { outputDir, basename, maxBytes, signal, fetchImpl = fetch, writeFile } = options
  const items = task?.result?.data
  if (!Array.isArray(items) || items.length === 0) {
    throw new ImageStudioError('NO_IMAGE_DATA', '任务已成功，但结果中没有 data 图片条目；请检查原始响应，不会伪造图片链接')
  }
  const write = writeFile ?? (async (file, bytes) => {
    const { writeFile: writeFileFs } = await import('node:fs/promises')
    await writeFileFs(file, bytes, { flag: 'wx' })
  })
  const saved = []
  for (const [index, item] of items.entries()) {
    let bytes
    let source
    if (typeof item?.b64_json === 'string' && item.b64_json !== '') {
      bytes = new Uint8Array(Buffer.from(item.b64_json, 'base64'))
      source = 'b64_json'
    } else if (typeof item?.url === 'string' && item.url !== '') {
      bytes = await downloadWithoutAuth(item.url, { maxBytes, signal, fetchImpl })
      source = 'url'
    } else {
      throw new ImageStudioError('NO_IMAGE_DATA', `第 ${index + 1} 项既没有 url 也没有 b64_json`)
    }
    const mediaType = sniffImageMediaType(bytes) ?? null
    const extension = mediaType === null ? 'bin' : EXTENSION_BY_MEDIA_TYPE[mediaType]
    const stem = `${basename}${items.length > 1 ? `-${index + 1}` : ''}`
    let file = `${outputDir}/${stem}.${extension}`
    for (let attempt = 2; ; attempt += 1) {
      try {
        await write(file, bytes)
        break
      } catch (error) {
        if (error?.code !== 'EEXIST') throw error
        file = `${outputDir}/${stem}-${attempt}.${extension}`
      }
    }
    saved.push({ path: file, bytes: bytes.byteLength, mediaType, source })
  }
  return saved
}

/** Safe basename for files derived from a task id. */
export function taskBasename(taskId) {
  const cleaned = String(taskId).replace(/[^A-Za-z0-9_-]/gu, '').slice(-12)
  const stamp = new Date().toISOString().replace(/[-:]/gu, '').replace(/\..*/u, '').replace('T', '-')
  return `image-${stamp}-${cleaned || 'task'}`
}
