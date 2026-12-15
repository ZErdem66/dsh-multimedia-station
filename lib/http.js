/**
 * Browser-facing HTTP routes of the image studio, mounted inside Connection's
 * authentication fence (`ctx.connection.fetch.register`). Every handler is a
 * thin wrapper over the Host studio, so the panel and the agent tools run the
 * same operations.
 * @module dsh-multimedia-station/http
 */
import { ImageStudioError } from './core.js'

export const API_PREFIX = '/api/image-studio'

const STATUS_BY_CODE = {
  INVALID_ARGUMENT: 400,
  MODEL_REQUIRED: 400,
  MODEL_UNAVAILABLE: 409,
  TASK_NOT_FOUND: 404,
  KEY_MISSING: 428,
  RATE_LIMITED: 429,
  BLOCKED: 502,
  NETWORK: 502,
  BAD_RESPONSE: 502,
  UNEXPECTED_REDIRECT: 502,
  API_ERROR: 502,
  DOWNLOAD_FAILED: 502,
  NO_IMAGE_DATA: 502,
  NO_TASK_ID: 502,
  SUBMIT_UNCERTAIN: 504,
  TIMEOUT: 504,
  AUTH_HOST_NOT_ALLOWED: 500,
  CONFIG_INVALID: 500,
}

function json(data, status = 200) {
  return Response.json(data, { status, headers: { 'cache-control': 'no-store' } })
}

function failure(error) {
  if (error instanceof ImageStudioError) {
    return json({ error: { code: error.code, message: error.message } }, STATUS_BY_CODE[error.code] ?? 500)
  }
  const message = error instanceof Error ? error.message : String(error)
  return json({ error: { code: 'INTERNAL', message } }, 500)
}

async function readJson(request) {
  const text = await request.text()
  if (text === '') return {}
  try {
    const body = JSON.parse(text)
    return body !== null && typeof body === 'object' && !Array.isArray(body) ? body : {}
  } catch {
    throw new ImageStudioError('INVALID_ARGUMENT', '请求体不是合法 JSON')
  }
}

function optionalText(value) {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined
}

function optionalInteger(value) {
  const number = typeof value === 'number' ? value : Number(value)
  return Number.isInteger(number) ? number : undefined
}

/** Normalize one submit body from the panel. */
function submitRequest(body, sessionId) {
  const references = Array.isArray(body.images) ? body.images.filter(entry => typeof entry === 'string' && entry.trim() !== '') : []
  return {
    kind: body.kind === 'edit' ? 'edit' : 'generation',
    model: optionalText(body.model),
    prompt: typeof body.prompt === 'string' ? body.prompt : '',
    n: optionalInteger(body.n) ?? 1,
    size: optionalText(body.size),
    quality: optionalText(body.quality),
    responseFormat: optionalText(body.responseFormat),
    images: references,
    outputDir: optionalText(body.outputDir),
    sessionId,
  }
}

/**
 * @param {object} studio - Host studio with `status`, `configure`, `saveProfile`, `activateProfile`, `deleteProfile`, `catalog`, `submit`, `refresh`, `refreshActive`, `list`, `forget`, `readImage`.
 * @returns {Array<{path: string, methods: string[], requestBody: 'buffered', fetch: (request: Request) => Promise<Response>}>}
 */
export function createRoutes(studio) {
  const guard = handler => async (request) => {
    try {
      return await handler(request)
    } catch (error) {
      return failure(error)
    }
  }
  return [
    {
      path: `${API_PREFIX}/state`,
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: guard(async (request) => {
        const sessionId = new URL(request.url).searchParams.get('sessionId') ?? undefined
        return json({ status: await studio.status(), tasks: await studio.list(), sessionId: sessionId ?? null })
      }),
    },
    {
      path: `${API_PREFIX}/config`,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: guard(async (request) => {
        const body = await readJson(request)
        return json({ status: await studio.configure({
          apiBase: typeof body.apiBase === 'string' ? body.apiBase : undefined,
          modelsUrl: typeof body.modelsUrl === 'string' ? body.modelsUrl : undefined,
        }) })
      }),
    },
    {
      path: `${API_PREFIX}/profiles`,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: guard(async (request) => {
        const body = await readJson(request)
        const action = typeof body.action === 'string' ? body.action : ''
        if (action === 'save') {
          const profile = body.profile !== null && typeof body.profile === 'object' ? body.profile : {}
          return json(await studio.saveProfile({
            id: typeof profile.id === 'string' && profile.id !== '' ? profile.id : undefined,
            name: typeof profile.name === 'string' ? profile.name : undefined,
            apiBase: typeof profile.apiBase === 'string' ? profile.apiBase : undefined,
            modelsUrl: typeof profile.modelsUrl === 'string' ? profile.modelsUrl : undefined,
          }))
        }
        if (action === 'activate') {
          const id = optionalText(body.id)
          if (id === undefined) throw new ImageStudioError('INVALID_ARGUMENT', '缺少 id')
          return json({ status: await studio.activateProfile(id) })
        }
        if (action === 'delete') {
          const id = optionalText(body.id)
          if (id === undefined) throw new ImageStudioError('INVALID_ARGUMENT', '缺少 id')
          return json({ status: await studio.deleteProfile(id) })
        }
        throw new ImageStudioError('INVALID_ARGUMENT', `未知 action：${action}`)
      }),
    },
    {
      path: `${API_PREFIX}/models`,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: guard(async (request) => {
        await readJson(request)
        return json({ catalog: await studio.catalog({ signal: request.signal }) })
      }),
    },
    {
      path: `${API_PREFIX}/submit`,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: guard(async (request) => {
        let body, upload
        if (request.headers.get('content-type')?.startsWith('multipart/form-data;')) {
          const form = await request.formData().catch(() => null)
          const file = form?.get('image')
          if (!file?.size || file.size > 16 * 1024 * 1024) throw new ImageStudioError('INVALID_ARGUMENT', '请选择 16 MiB 以内的参考图')
          body = Object.fromEntries(['sessionId', 'model', 'prompt', 'n', 'size', 'quality'].filter(k => form.has(k)).map(k => [k, form.get(k)]))
          body.kind = 'edit'
          upload = new Uint8Array(await file.arrayBuffer())
        } else body = await readJson(request)
        const sessionId = optionalText(body.sessionId)
        return json({ task: await studio.submit({ ...submitRequest(body, sessionId), upload, signal: request.signal }) }, 201)
      }),
    },
    {
      path: `${API_PREFIX}/tasks`,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: guard(async (request) => {
        const body = await readJson(request)
        const taskId = optionalText(body.taskId)
        if (taskId !== undefined) {
          return json({ task: (await studio.refresh(taskId, { signal: request.signal, adopt: true })).record })
        }
        return json({ tasks: await studio.refreshActive({ signal: request.signal }) })
      }),
    },
    {
      path: `${API_PREFIX}/forget`,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: guard(async (request) => {
        const body = await readJson(request)
        const taskId = optionalText(body.taskId)
        if (taskId === undefined) throw new ImageStudioError('INVALID_ARGUMENT', '缺少 taskId')
        return json({ removed: await studio.forget(taskId) })
      }),
    },
    {
      path: `${API_PREFIX}/image`,
      methods: ['GET', 'HEAD'],
      requestBody: 'buffered',
      fetch: guard(async (request) => {
        const query = new URL(request.url).searchParams
        const taskId = query.get('task')
        const index = Number(query.get('index') ?? '0')
        if (taskId === null || !Number.isInteger(index) || index < 0) {
          throw new ImageStudioError('INVALID_ARGUMENT', '缺少 task 或 index')
        }
        const image = await studio.readImage(taskId, index, request.signal)
        const headers = {
          'Content-Type': image.mediaType,
          'Content-Length': String(image.bytes.byteLength),
          'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy': "sandbox; default-src 'none'",
          'Cache-Control': 'private, no-store',
        }
        return new Response(request.method === 'HEAD' ? null : image.bytes.slice(), { headers })
      }),
    },
  ]
}
