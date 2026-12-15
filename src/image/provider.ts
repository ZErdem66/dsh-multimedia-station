import {
  type ApiResponse,
  apiRequest,
  IMAGE_ENDPOINT_TYPE,
  ImageStudioError,
  KNOWN_STATUSES,
  positiveInt,
  redact,
  type Settings,
  TERMINAL_STATUSES,
  type Transport,
} from './transport.js'
export interface ImageRequest {
  model: string
  prompt: string
  n?: number
  size?: string
  quality?: string
  responseFormat?: string
  extra?: Record<string, unknown>
}
export interface EditRequest extends ImageRequest {
  images: Array<{ bytes: Uint8Array; mediaType: string; name: string }>
}
interface PollOptions extends Transport {
  timeoutMs?: number
  intervalMs?: number
}
type CatalogItem = { id: string; supported_endpoint_types?: unknown }
function hasId(entry: unknown): entry is CatalogItem {
  return (
    typeof entry === 'object' && entry !== null && 'id' in entry && typeof entry.id === 'string'
  )
}
/** Fields the caller may not override through `extra`. */
const RESERVED_FIELDS = new Set([
  'model',
  'prompt',
  'n',
  'size',
  'quality',
  'response_format',
  'stream',
])

function isImageModel(
  entry: unknown,
): entry is CatalogItem & { supported_endpoint_types: string[] } {
  return (
    hasId(entry) &&
    Array.isArray(entry.supported_endpoint_types) &&
    entry.supported_endpoint_types.includes(IMAGE_ENDPOINT_TYPE)
  )
}

/** Whether any catalog entry declares endpoint capabilities at all. */
function declaresEndpointTypes(data: unknown[]) {
  return data.some(
    (entry) =>
      typeof entry === 'object' &&
      entry !== null &&
      'supported_endpoint_types' in entry &&
      Array.isArray(entry.supported_endpoint_types),
  )
}

/**
 * Query the live model catalog with the caller's key and keep the image models.
 * The primary URL is always tried first; the configured API origin's own
 * `/v1/models` is consulted only when the primary is blocked by a non-API
 * response, and the answer says when that happened.
 * @returns {Promise<{models: Array<{id: string, endpointTypes: string[]}>, totalModels: number, source: string, fallbackUsed: boolean, queriedAt: string}>}
 */
export async function fetchCatalog(settings: Settings, key: string, options: Transport = {}) {
  const attempts = [settings.modelsUrl]
  let primaryBlock = null
  for (const url of attempts) {
    try {
      const body = await apiRequest(settings, key, url, { ...options, method: 'GET' })
      const data: unknown[] = Array.isArray(body.data) ? body.data : []
      // A plain OpenAI catalog does not declare endpoint types, so filtering by
      // `image-generation` would hide every model. Only filter when at least one
      // entry declares capabilities; otherwise return every listed model.
      const declared = declaresEndpointTypes(data)
      const models = declared
        ? data
            .filter(isImageModel)
            .map((entry) => ({ id: entry.id, endpointTypes: [...entry.supported_endpoint_types] }))
        : data.filter(hasId).map((entry) => ({ id: entry.id, endpointTypes: [] }))
      return {
        models,
        totalModels: data.length,
        source: url,
        fallbackUsed: url !== settings.modelsUrl,
        queriedAt: new Date().toISOString(),
      }
    } catch (error) {
      const canFallBack =
        error instanceof ImageStudioError &&
        error.code === 'BLOCKED' &&
        settings.modelsFallback &&
        !attempts.includes(settings.fallbackModelsUrl)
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
export function assertModelAvailable(catalog: { models: Array<{ id: string }> }, model: string) {
  if (catalog.models.some((entry) => entry.id === model)) return
  const available = catalog.models.map((entry) => entry.id)
  const list =
    available.length === 0
      ? '（当前密钥下没有可用的图像模型，请检查分组和权限）'
      : available.join('、')
  throw new ImageStudioError(
    'MODEL_UNAVAILABLE',
    `模型 "${model}" 当前不可用：它不在本次查询的 image-generation 列表中，不会自动替换。可用模型：${list}`,
    { model, available },
  )
}

function normalizeRequest(request: ImageRequest) {
  const prompt = typeof request.prompt === 'string' ? request.prompt.trim() : ''
  if (prompt === '') throw new ImageStudioError('INVALID_ARGUMENT', 'prompt 不能为空')
  if (typeof request.model !== 'string' || request.model.trim() === '') {
    throw new ImageStudioError(
      'MODEL_REQUIRED',
      '必须指定模型；请先查询模型列表并选择，或配置 IMAGE_MODEL',
    )
  }
  const n = request.n ?? 1
  if (!Number.isInteger(n) || n < 1 || n > 10)
    throw new ImageStudioError('INVALID_ARGUMENT', 'n 必须是 1 到 10 的整数（实际上限取决于模型）')
  return { model: request.model, prompt, n }
}

/**
 * Build the JSON body of a text-to-image request: only `model`, `prompt`, `n`
 * plus the optional fields the caller explicitly confirmed.
 */
export function buildGenerationBody(request: ImageRequest) {
  const body: Record<string, unknown> = normalizeRequest(request)
  if (request.size !== undefined) body.size = request.size
  if (request.quality !== undefined) body.quality = request.quality
  if (request.responseFormat !== undefined) body.response_format = request.responseFormat
  for (const [name, value] of Object.entries(request.extra ?? {})) {
    if (RESERVED_FIELDS.has(name))
      throw new ImageStudioError('INVALID_ARGUMENT', `extra 不能覆盖字段 ${name}`)
    if (value !== undefined) body[name] = value
  }
  return body
}

/**
 * Interpret a successful submission. OpenAI-compatible servers answer with
 * `data` immediately; servers that run asynchronously answer with a task id.
 * @returns {{kind: 'sync', data: object[]} | {kind: 'async', taskId: string, status: string}}
 */
function readSubmission(
  body: ApiResponse,
  key: string,
): { kind: 'sync'; data: unknown[] } | { kind: 'async'; taskId: string; status: string } {
  if (Array.isArray(body?.data)) return { kind: 'sync', data: body.data }
  const taskId = body?.task_id ?? body?.id
  if (typeof taskId === 'string' && taskId !== '') {
    return {
      kind: 'async',
      taskId,
      status: typeof body.status === 'string' ? body.status : 'queued',
    }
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
export async function submitGeneration(
  settings: Settings,
  key: string,
  request: ImageRequest,
  options: Transport = {},
) {
  const body = buildGenerationBody(request)
  const answer = await apiRequest(settings, key, `${settings.apiBase}/v1/images/generations`, {
    ...options,
    method: 'POST',
    json: body,
  })
  return readSubmission(answer, key)
}

/**
 * Submit an image-edit request with one reference image (`image`) or several
 * (`image[]`). Call only when the current model's documentation confirms edits
 * support.
 * @param {{model: string, prompt: string, n?: number, size?: string, quality?: string, responseFormat?: string, images: Array<{bytes: Uint8Array, mediaType: string, name: string}>}} request
 * @returns {Promise<{kind: 'sync', data: object[]} | {kind: 'async', taskId: string, status: string}>}
 */
export async function submitEdit(
  settings: Settings,
  key: string,
  request: EditRequest,
  options: Transport = {},
) {
  const base = normalizeRequest(request)
  const images = request.images ?? []
  if (images.length === 0) throw new ImageStudioError('INVALID_ARGUMENT', '改图至少需要一张参考图')
  const total = images.reduce((sum, image) => sum + image.bytes.byteLength, 0)
  if (total > settings.maxReferenceBytes) {
    throw new ImageStudioError(
      'INVALID_ARGUMENT',
      `参考图总大小 ${total} 字节超过上限 ${settings.maxReferenceBytes} 字节；请压缩后重试`,
    )
  }
  const form = new FormData()
  form.set('model', base.model)
  form.set('prompt', base.prompt)
  form.set('n', String(base.n))
  if (request.size !== undefined) form.set('size', request.size)
  if (request.quality !== undefined) form.set('quality', request.quality)
  if (request.responseFormat !== undefined) form.set('response_format', request.responseFormat)
  const field = images.length > 1 ? 'image[]' : 'image'
  for (const image of images)
    form.append(
      field,
      new Blob([new Uint8Array(image.bytes)], { type: image.mediaType }),
      image.name,
    )
  const answer = await apiRequest(settings, key, `${settings.apiBase}/v1/images/edits`, {
    ...options,
    method: 'POST',
    form,
  })
  return readSubmission(answer, key)
}

/**
 * Read an asynchronous task once.
 * @returns {Promise<{taskId: string, status: string, unknownStatus: boolean, result: object | null, error: string | null}>}
 */
export async function fetchTask(
  settings: Settings,
  key: string,
  taskId: string,
  options: PollOptions = {},
) {
  if (typeof taskId !== 'string' || taskId.trim() === '')
    throw new ImageStudioError('INVALID_ARGUMENT', 'task_id 不能为空')
  const body = await apiRequest(
    settings,
    key,
    `${settings.apiBase}/v1/images/tasks/${encodeURIComponent(taskId.trim())}`,
    { ...options, method: 'GET' },
  )
  const status = typeof body.status === 'string' ? body.status : 'unknown'
  const error = body.error
  return {
    taskId: typeof body.task_id === 'string' ? body.task_id : taskId.trim(),
    status,
    unknownStatus: !KNOWN_STATUSES.has(status),
    result: body.result !== null && typeof body.result === 'object' ? body.result : null,
    error:
      typeof error === 'string'
        ? error
        : typeof error === 'object' && typeof error?.message === 'string'
          ? error.message
          : null,
  }
}

function sleep(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(signal?.reason ?? new Error('aborted'))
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
export async function waitForTask(
  settings: Settings,
  key: string,
  taskId: string,
  options: PollOptions = {},
) {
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
        throw new ImageStudioError('TASK_NOT_FOUND', `任务 ${taskId} 不存在（HTTP 404）`, {
          taskId,
        })
      }
      if (
        error.code === 'API_ERROR' ||
        error.code === 'KEY_MISSING' ||
        error.code === 'AUTH_HOST_NOT_ALLOWED'
      )
        throw error
      pollError = error.message
      delay = Math.min(delay * 2, 30_000)
    }
    const remaining = deadline - Date.now()
    if (remaining <= 0) return { task, timedOut: true, pollError }
    await sleep(Math.min(delay, remaining), options.signal)
  }
}
