/**
 * Host half of the multimedia station bundle.
 *
 * One studio object owns every operation. Three callers share it:
 * - agent tools (`image_models`, `image_generate`, `image_edit`, `image_task`),
 * - authenticated browser routes under `/api/image-studio/*` used by the sidebar panel,
 * - the `imageStudio` service, for other plugins.
 *
 * The API key is resolved per operation from the credential reference
 * `IMAGE_API_KEY` (DSH credential store, launch environment, `.env`) and is
 * never written to the task registry, tool results, or logs.
 *
 * @module dsh-multimedia-station
 */
import { mkdir, readFile, realpath, rename, stat, writeFile } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  ImageStudioError,
  assertModelAvailable,
  fetchCatalog,
  fetchTask,
  resolveSettings,
  saveTaskImages,
  sniffImageMediaType,
  submitEdit,
  submitGeneration,
  taskBasename,
  waitForTask,
} from './lib/core.js'
import { createAudio, audioTools } from './lib/audio.js'
import { createRoutes } from './lib/http.js'
import { TaskStore } from './lib/tasks.js'

/** Required Host service: the tool registry. */
export const inject = ['tools']

/** A task is still worth polling until the API reports a status that ended it. */
function isActiveStatus(status) {
  return status !== 'succeeded' && status !== 'failed' && status !== 'unconfirmed'
}

/**
 * Whether a local record needs no further server polling. A succeeded server task
 * with no saved images is retried, because a failed download can succeed later;
 * a synchronous record has no server task to ask again.
 */
function isSettledRecord(record) {
  return record.status === 'failed'
    || record.status === 'unconfirmed'
    || (record.status === 'succeeded' && (record.images.length > 0 || record.local === true))
}
const MAX_WAIT_MS = 20 * 60_000
const DEFAULT_TOOL_WAIT_MS = 10 * 60_000

function text(value, fallback = '') {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : fallback
}

function isInside(parent, child) {
  return child === parent || child.startsWith(parent.endsWith(path.sep) ? parent : parent + path.sep)
}

/** A stable id from a display name, unique among the existing profiles. */
function profileIdFrom(name, profiles) {
  const base = String(name ?? '').toLowerCase().replace(/[^a-z0-9]+/gu, '-').replace(/^-+|-+$/gu, '').slice(0, 32) || 'connection'
  let id = base
  for (let n = 2; profiles.some(profile => profile.id === id); n += 1) id = `${base}-${n}`
  return id
}

/** A credential reference unique to a profile. */
function keyEnvFrom(name, profiles) {
  const base = `IMAGE_API_KEY_${String(name ?? '').toUpperCase().replace(/[^A-Z0-9]+/gu, '_').replace(/^_+|_+$/gu, '').slice(0, 32) || 'PROFILE'}`
  let ref = base
  for (let n = 2; profiles.some(profile => profile.keyEnv === ref); n += 1) ref = `${base}_${n}`
  return ref
}

/** The connection a fresh installation starts with: the row config or environment. */
function fallbackConnection(config) {
  const settings = resolveSettings(config, process.env)
  return {
    active: 'default',
    profiles: [{
      id: 'default',
      name: 'Default',
      apiBase: settings.apiBase,
      modelsUrl: config.modelsUrl ?? process.env.IMAGE_MODELS_URL ?? '',
      keyEnv: settings.keyEnv,
    }],
  }
}

/**
 * Read connection profiles. A missing file, a malformed document, or a profile
 * with an unsafe origin falls back to the row config instead of breaking load.
 * Version 1's single `{apiBase, modelsUrl}` is migrated in memory.
 */
function readConnectionConfig(file, config) {
  const fallback = fallbackConnection(config)
  const defaultKeyEnv = fallback.profiles[0].keyEnv
  let parsed
  try {
    parsed = JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return fallback
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return fallback
  const fromEntries = entries => {
    const profiles = []
    for (const entry of entries) {
      if (entry === null || typeof entry !== 'object') continue
      const name = typeof entry.name === 'string' && entry.name.trim() !== '' ? entry.name.trim() : 'Connection'
      const apiBase = typeof entry.apiBase === 'string' ? entry.apiBase.trim() : ''
      if (apiBase === '') continue
      const modelsUrl = typeof entry.modelsUrl === 'string' ? entry.modelsUrl.trim() : ''
      const keyEnv = typeof entry.keyEnv === 'string' && entry.keyEnv.trim() !== '' ? entry.keyEnv.trim() : defaultKeyEnv
      try {
        const resolved = resolveSettings({
          ...config,
          apiBase,
          modelsUrl: modelsUrl === '' ? `${apiBase}/v1/models` : modelsUrl,
          keyEnv,
        }, process.env)
        assertOriginOnly(resolved.apiBase)
        profiles.push({
          id: typeof entry.id === 'string' && entry.id !== '' ? entry.id : profileIdFrom(name, profiles),
          name,
          apiBase: resolved.apiBase,
          modelsUrl,
          keyEnv,
        })
      } catch {
        // Skip a corrupt or unsafe entry; the remaining profiles still load.
      }
    }
    return profiles
  }
  if (Array.isArray(parsed.profiles)) {
    const profiles = fromEntries(parsed.profiles)
    if (profiles.length > 0) {
      return { active: profiles.some(profile => profile.id === parsed.active) ? parsed.active : profiles[0].id, profiles }
    }
  }
  if (typeof parsed.apiBase === 'string' && parsed.apiBase.trim() !== '') {
    const migrated = fromEntries([{ id: 'default', name: 'Default', apiBase: parsed.apiBase, modelsUrl: parsed.modelsUrl, keyEnv: defaultKeyEnv }])
    if (migrated.length > 0) return { active: 'default', profiles: migrated }
  }
  return fallback
}

/** The API base is an origin: a path would make `/v1` appear twice. */
function assertOriginOnly(apiBase) {
  const url = new URL(apiBase)
  if (url.pathname !== '/' || url.search !== '' || url.hash !== '') {
    throw new ImageStudioError('INVALID_ARGUMENT', 'API 地址只填协议和域名（可含端口），不要包含 /v1 或其他路径；模型列表地址可以带路径。')
  }
}

function toError(error) {
  if (error instanceof ImageStudioError) return Object.assign(new Error(error.message), { code: error.code })
  return error instanceof Error ? error : new Error(String(error))
}

function truncate(value, max) {
  const single = String(value ?? '').replace(/\s+/gu, ' ')
  return single.length <= max ? single : `${single.slice(0, max - 1)}…`
}

function positiveInteger(value) {
  return Number.isInteger(value) && value > 0 ? value : undefined
}

/** Parse the `key: value` frontmatter of a SKILL.md file. */
function parseFrontmatter(source) {
  const match = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---\r?\n?/u.exec(source)
  if (match === null) return { fields: {}, body: source }
  const fields = {}
  for (const line of match[1].split(/\r?\n/u)) {
    const separator = line.indexOf(':')
    if (separator > 0 && !/^\s/u.test(line)) fields[line.slice(0, separator).trim()] = line.slice(separator + 1).trim()
  }
  return { fields, body: source.slice(match[0].length) }
}

function createStudio(ctx, config) {
  const stateDir = path.resolve(text(config.stateDir, path.join(process.env.DSH_HOME ?? path.join(os.homedir(), '.dsh'), 'image-studio')))
  const configFile = path.join(stateDir, 'config.json')
  const connection = readConnectionConfig(configFile, config)
  let profiles = connection.profiles
  let activeId = connection.active
  function activeProfile() {
    return profiles.find(profile => profile.id === activeId) ?? profiles[0]
  }
  function profileSettings(profile) {
    const modelsUrl = profile.modelsUrl === '' ? `${profile.apiBase}/v1/models` : profile.modelsUrl
    return resolveSettings({ ...config, apiBase: profile.apiBase, modelsUrl, keyEnv: profile.keyEnv }, process.env)
  }
  const settings = profileSettings(activeProfile())
  const outputDirSetting = text(config.outputDir, 'image-studio')
  const store = new TaskStore(path.join(stateDir, 'tasks.json'))
  const ready = store.load()
  const refreshing = new Map()
  const routes = { registered: 0, errors: [] }
  let lastCatalog = null

  /** Write the profile list and the active id in one atomic rename. */
  async function persistConnection(nextProfiles, nextActive) {
    const payload = {
      version: 2,
      active: nextActive,
      profiles: nextProfiles.map(({ id, name, apiBase, modelsUrl, keyEnv }) => ({ id, name, apiBase, modelsUrl, keyEnv })),
    }
    await mkdir(stateDir, { recursive: true })
    const temporary = `${configFile}.${process.pid}.tmp`
    await writeFile(temporary, `${JSON.stringify(payload, null, 2)}\n`, 'utf8')
    await rename(temporary, configFile)
  }

  /** Local record for a task id the registry has never seen (recovery by task id). */
  function adopt(taskId) {
    return store.put({
      taskId, kind: 'unknown', model: null, prompt: null, n: null, params: {}, references: [], status: 'unknown',
      error: null, saveError: null, images: [], createdAt: Date.now(), updatedAt: Date.now(), sessionId: null,
      cwd: null, requestedOutputDir: null, outputDir: null, outsideWorkspace: false, adopted: true,
    })
  }

  /** Report a 404 on a task read as "no such task" rather than a generic API error. */
  function taskReadError(error) {
    if (error instanceof ImageStudioError && error.code === 'API_ERROR' && error.details.status === 404) {
      return new ImageStudioError('TASK_NOT_FOUND', '任务不存在（HTTP 404）')
    }
    return error
  }

  async function keyInfo(env = settings.keyEnv) {
    const credentials = ctx.get('credentials')
    if (credentials !== undefined) {
      try {
        const [resolved, described] = await Promise.all([
          credentials.resolve(env),
          credentials.describe(env),
        ])
        return {
          value: resolved?.value,
          source: described?.source ?? resolved?.source,
          masked: described?.masked,
          writable: described?.writable,
        }
      } catch (error) {
        ctx.logger?.warn(`image-studio: credential lookup failed: ${error?.message ?? error}`)
      }
    }
    const value = process.env[env]
    return { value: value === '' ? undefined : value, source: value ? 'process-env' : undefined }
  }

  async function requireKey() {
    const info = await keyInfo()
    if (!info.value) {
      throw new ImageStudioError('KEY_MISSING', `未配置密钥。请在右侧「多媒体工作台」的「连接与密钥」中保存（写入 DSH 凭据存储的 ${settings.keyEnv}），或在启动 DSH 的环境中设置环境变量 ${settings.keyEnv}。`)
    }
    return info.value
  }

  async function profileStatus(profile) {
    const info = await keyInfo(profile.keyEnv)
    return {
      id: profile.id,
      name: profile.name,
      apiBase: profile.apiBase,
      modelsUrl: profile.modelsUrl === '' ? `${profile.apiBase}/v1/models` : profile.modelsUrl,
      modelsUrlCustom: profile.modelsUrl !== '',
      keyEnv: profile.keyEnv,
      key: { configured: Boolean(info.value), source: info.source ?? null, masked: info.masked ?? null, writable: info.writable ?? false },
    }
  }

  async function status() {
    const active = activeProfile()
    const info = await keyInfo(active.keyEnv)
    const profilesStatus = await Promise.all(profiles.map(profileStatus))
    return {
      key: { env: active.keyEnv, configured: Boolean(info.value), source: info.source ?? null, masked: info.masked ?? null, writable: info.writable ?? false },
      profile: profilesStatus.find(profile => profile.id === active.id) ?? null,
      profiles: profilesStatus,
      activeProfile: active.id,
      apiBase: settings.apiBase,
      modelsUrl: settings.modelsUrl,
      modelsUrlCustom: active.modelsUrl !== '',
      fallbackModelsUrl: settings.fallbackModelsUrl,
      defaultModel: settings.defaultModel === '' ? null : settings.defaultModel,
      outputDir: outputDirSetting,
      stateDir,
      catalog: lastCatalog,
      routes: { registered: routes.registered, errors: [...routes.errors] },
    }
  }

  async function catalog(options = {}) {
    const key = await requireKey()
    lastCatalog = await fetchCatalog(settings, key, options)
    return lastCatalog
  }

  /** Create or update a profile. A new profile becomes active. */
  async function saveProfile(input = {}) {
    const current = input.id === undefined ? undefined : profiles.find(profile => profile.id === input.id)
    if (input.id !== undefined && current === undefined) {
      throw new ImageStudioError('PROFILE_NOT_FOUND', `连接配置 ${input.id} 不存在`)
    }
    const name = text(input.name, current?.name ?? 'Connection')
    const apiBaseInput = input.apiBase === undefined ? (current?.apiBase ?? settings.apiBase) : input.apiBase
    if (typeof apiBaseInput !== 'string' || apiBaseInput.trim() === '') {
      throw new ImageStudioError('INVALID_ARGUMENT', 'API 地址不能为空')
    }
    const modelsUrlInput = input.modelsUrl === undefined
      ? (current?.modelsUrl ?? '')
      : (typeof input.modelsUrl === 'string' ? input.modelsUrl.trim() : '')
    const candidate = {
      id: current?.id ?? profileIdFrom(name, profiles),
      name,
      apiBase: apiBaseInput.trim(),
      modelsUrl: modelsUrlInput,
      keyEnv: current?.keyEnv ?? keyEnvFrom(name, profiles),
    }
    let resolved
    try {
      resolved = profileSettings(candidate)
    } catch (error) {
      if (error instanceof ImageStudioError && error.code === 'CONFIG_INVALID') {
        throw new ImageStudioError('INVALID_ARGUMENT', error.message)
      }
      throw error
    }
    assertOriginOnly(resolved.apiBase)
    candidate.apiBase = resolved.apiBase
    const nextProfiles = current === undefined
      ? [...profiles, candidate]
      : profiles.map(profile => profile.id === candidate.id ? candidate : profile)
    const nextActive = current === undefined ? candidate.id : activeId
    await persistConnection(nextProfiles, nextActive)
    profiles = nextProfiles
    activeId = nextActive
    if (activeId === candidate.id) {
      Object.assign(settings, resolved)
      lastCatalog = null
    }
    return { status: await status(), profile: await profileStatus(candidate) }
  }

  /** Switch the active profile and persist the choice. */
  async function activateProfile(id) {
    const profile = profiles.find(entry => entry.id === id)
    if (profile === undefined) throw new ImageStudioError('PROFILE_NOT_FOUND', `连接配置 ${id} 不存在`)
    const resolved = profileSettings(profile)
    await persistConnection(profiles, profile.id)
    activeId = profile.id
    Object.assign(settings, resolved)
    lastCatalog = null
    return status()
  }

  /** Remove a profile; the last one is kept. The saved credential is not deleted. */
  async function deleteProfile(id) {
    if (profiles.length <= 1) throw new ImageStudioError('INVALID_ARGUMENT', '至少保留一个连接配置')
    if (!profiles.some(profile => profile.id === id)) {
      throw new ImageStudioError('PROFILE_NOT_FOUND', `连接配置 ${id} 不存在`)
    }
    const nextProfiles = profiles.filter(profile => profile.id !== id)
    const nextActive = activeId === id ? nextProfiles[0].id : activeId
    const nextProfile = nextProfiles.find(profile => profile.id === nextActive)
    const resolved = profileSettings(nextProfile)
    await persistConnection(nextProfiles, nextActive)
    profiles = nextProfiles
    activeId = nextActive
    Object.assign(settings, resolved)
    lastCatalog = null
    return status()
  }

  /** Version-1 compatibility: update the active profile's origin or catalog URL. */
  async function configure(patch = {}) {
    const current = activeProfile()
    const result = await saveProfile({
      id: current.id,
      name: current.name,
      apiBase: patch.apiBase === undefined ? current.apiBase : patch.apiBase,
      modelsUrl: patch.modelsUrl === undefined ? current.modelsUrl : patch.modelsUrl,
    })
    return result.status
  }

  async function sessionContext(sessionId, signal) {
    const agent = sessionId === undefined ? undefined : ctx.get('agents')?.get(sessionId)
    const workingDirectory = ctx.get('workingDirectory')
    // A persisted task can outlive its live Agent. Never substitute the Host cwd.
    if (sessionId !== undefined && (!agent || !workingDirectory)) return undefined
    let cwd
    if (agent !== undefined && workingDirectory !== undefined) {
      cwd = await workingDirectory.ensure(agent, signal).catch(() => workingDirectory.get(agent.session))
    } else {
      cwd = workingDirectory?.defaultDirectory ?? process.cwd()
    }
    const policy = ctx.get('sandboxPolicy')?.resolve(agent === undefined ? {} : { session: agent.session })
      ?? { mode: 'danger-full-access', workspaceRoot: cwd }
    return { cwd, policy }
  }

  /**
   * Resolve where images are written: inside the session working directory when
   * the session's sandbox mode allows a write there, otherwise the plugin's own
   * state directory (a read-only session is never written to).
   */
  async function resolveOutputDir(sessionId, requested, signal, savingResult = false) {
    const context = await sessionContext(sessionId, signal)
    if (!context) {
      if (!savingResult) throw new ImageStudioError('INVALID_ARGUMENT', '无法确定会话工作目录，请重新打开会话后再提交')
      const dir = path.join(stateDir, 'images')
      await mkdir(dir, { recursive: true })
      return { dir, outsideWorkspace: true, cwd: null }
    }
    const { cwd, policy } = context
    const target = path.resolve(cwd, requested ?? outputDirSetting)
    if (!isInside(cwd, target)) {
      throw new ImageStudioError('INVALID_ARGUMENT', `输出目录必须位于会话工作目录内（${cwd}）`)
    }
    const roots = [policy.workspaceRoot, ...(policy.additionalWritableRoots ?? [])]
    const allowed = policy.mode === 'danger-full-access' || (policy.mode === 'workspace-write' && roots.some(root => isInside(root, target)))
    const dir = allowed ? target : path.join(stateDir, 'images')
    await mkdir(dir, { recursive: true })
    if (allowed && !isInside(await realpath(cwd), await realpath(dir))) {
      throw new ImageStudioError('INVALID_ARGUMENT', '输出目录经符号链接解析后不在会话工作目录内')
    }
    return { dir, outsideWorkspace: !allowed, cwd }
  }

  async function readReferences(cwd, paths, signal) {
    const images = []
    let total = 0
    for (const raw of paths ?? []) {
      const file = path.resolve(cwd, raw)
      if (!isInside(cwd, file)) throw new ImageStudioError('INVALID_ARGUMENT', `参考图必须位于会话工作目录内：${raw}`)
      const info = await stat(file).catch(() => undefined)
      if (info?.isFile() !== true) throw new ImageStudioError('INVALID_ARGUMENT', `参考图不存在或不是普通文件：${raw}`)
      total += info.size
      if (total > settings.maxReferenceBytes) {
        throw new ImageStudioError('INVALID_ARGUMENT', `参考图总大小超过上限 ${settings.maxReferenceBytes} 字节；请压缩后重试`)
      }
      signal?.throwIfAborted()
      const bytes = new Uint8Array(await readFile(file))
      const mediaType = sniffImageMediaType(bytes)
      if (mediaType === undefined) throw new ImageStudioError('INVALID_ARGUMENT', `参考图不是 PNG/JPEG/WebP/GIF：${raw}`)
      images.push({ bytes, mediaType, name: path.basename(file) })
    }
    return images
  }

  /**
   * Submit one billed task after a fresh model query. The named model is never
   * replaced, and an uncertain submission is recorded, never repeated.
   */
  async function submit(request) {
    await ready
    const key = await requireKey()
    const kind = request.kind === 'edit' ? 'edit' : 'generation'
    let uploaded
    if (request.upload) {
      const mediaType = sniffImageMediaType(request.upload)
      if (!mediaType || request.upload.length > settings.maxReferenceBytes || kind !== 'edit') {
        throw new ImageStudioError('INVALID_ARGUMENT', '参考图格式或大小不支持')
      }
      uploaded = [{ bytes: request.upload, mediaType, name: 'reference.' + mediaType.split('/')[1] }]
    }
    const model = text(request.model, settings.defaultModel)
    if (model === '') {
      throw new ImageStudioError('MODEL_REQUIRED', '必须指定模型：请先查询模型列表并选择，或由用户指定；不会自动挑选。')
    }
    const live = await fetchCatalog(settings, key, { signal: request.signal })
    lastCatalog = live
    assertModelAvailable(live, model)
    const prompt = typeof request.prompt === 'string' ? request.prompt.trim() : ''
    const n = request.n ?? 1
    const common = { model, prompt, n, size: request.size, quality: request.quality, responseFormat: request.responseFormat, extra: request.extra }
    const { dir, outsideWorkspace, cwd } = await resolveOutputDir(request.sessionId, request.outputDir, request.signal)
    const createdAt = Date.now()
    const base = {
      taskId: null,
      kind,
      model,
      prompt,
      n,
      params: { ...(request.size === undefined ? {} : { size: request.size }), ...(request.quality === undefined ? {} : { quality: request.quality }) },
      references: kind === 'edit' ? [...(request.images ?? [])] : [],
      status: 'submitting',
      error: null,
      saveError: null,
      images: [],
      createdAt,
      updatedAt: createdAt,
      sessionId: request.sessionId ?? null,
      cwd,
      requestedOutputDir: request.outputDir ?? null,
      outputDir: dir,
      outsideWorkspace,
    }
    let submitted
    try {
      submitted = kind === 'edit'
        ? await submitEdit(settings, key, { ...common, images: uploaded ?? await readReferences(cwd, request.images, request.signal) }, { signal: request.signal })
        : await submitGeneration(settings, key, common, { signal: request.signal })
    } catch (error) {
      if (error instanceof ImageStudioError && error.code === 'SUBMIT_UNCERTAIN') {
        const taskId = `unconfirmed-${createdAt}`
        await store.put({ ...base, taskId, status: 'unconfirmed', error: error.message })
        throw new ImageStudioError('SUBMIT_UNCERTAIN', `${error.message}（已登记为本地记录 ${taskId}，无法轮询）`, { taskId })
      }
      throw error
    }
    if (submitted.kind === 'sync') {
      // The API answered with images directly. Give the local record an id so the
      // panel, the tool result, and saved filenames have one handle.
      const taskId = `local-${createdAt}-${Math.random().toString(36).slice(2, 8)}`
      const record = await store.put({ ...base, taskId, status: 'succeeded', local: true })
      const applied = await applyTask(record, { status: 'succeeded', result: { data: submitted.data }, error: null }, request.signal)
      return applied.record
    }
    return store.put({ ...base, taskId: submitted.taskId, status: submitted.status })
  }

  async function applyTask(record, task, signal) {
    const next = { ...record, status: task.status, updatedAt: Date.now(), error: task.status === 'failed' ? task.error ?? '生成失败' : null }
    let newlySaved = false
    if (task.status === 'succeeded' && next.images.length === 0) {
      try {
        const { dir, cwd, outsideWorkspace } = await resolveOutputDir(next.sessionId ?? undefined, next.requestedOutputDir, signal, true)
        next.images = await saveTaskImages(task, { outputDir: dir, basename: taskBasename(next.taskId), maxBytes: settings.maxImageBytes, signal })
        next.outputDir = dir
        next.cwd = cwd
        next.outsideWorkspace = outsideWorkspace
        next.saveError = null
        newlySaved = true
      } catch (error) {
        next.saveError = error instanceof Error ? error.message : String(error)
      }
    }
    await store.put(next)
    return { record: next, newlySaved }
  }

  /** Poll the original task once and save its images when it succeeded. */
  async function refresh(taskId, options = {}) {
    await ready
    const known = store.get(taskId)
    if (known !== undefined && isSettledRecord(known)) return { record: known, newlySaved: false }
    const key = await requireKey()
    const pending = refreshing.get(taskId)
    if (pending !== undefined) return pending
    const run = (async () => {
      let record = store.get(taskId)
      const adopted = record === undefined
      if (adopted) {
        if (options.adopt !== true) throw new ImageStudioError('TASK_NOT_FOUND', `本地没有任务 ${taskId} 的记录`)
        record = await adopt(taskId)
      }
      let task
      try {
        task = options.task ?? await fetchTask(settings, key, taskId, { signal: options.signal })
      } catch (error) {
        const failure = taskReadError(error)
        if (adopted && failure instanceof ImageStudioError && failure.code === 'TASK_NOT_FOUND') await store.remove(taskId)
        throw failure
      }
      return applyTask(record, task, options.signal)
    })().finally(() => refreshing.delete(taskId))
    refreshing.set(taskId, run)
    return run
  }

  /** Poll every unfinished task once, in sequence; a failure keeps the last known status. */
  async function refreshActive(options = {}) {
    await ready
    const active = store.list().filter(task => isActiveStatus(task.status))
    const failures = []
    for (const task of active) {
      try {
        await refresh(task.taskId, options)
      } catch (error) {
        failures.push({ taskId: task.taskId, message: error instanceof Error ? error.message : String(error) })
      }
    }
    return failures.length === 0
      ? store.list()
      : store.list().map(task => ({ ...task, pollError: failures.find(entry => entry.taskId === task.taskId)?.message }))
  }

  /** Wait locally for one task. A timeout means "still running", never "failed". */
  async function wait(taskId, options = {}) {
    await ready
    const known = store.get(taskId)
    // A synchronous response is already terminal and has nothing left to poll.
    if (known !== undefined && isSettledRecord(known)) return { record: known, timedOut: false, newlySaved: false }
    const key = await requireKey()
    const timeoutMs = Math.min(options.timeoutMs ?? settings.waitTimeoutMs, MAX_WAIT_MS)
    const outcome = await waitForTask(settings, key, taskId, { timeoutMs, signal: options.signal })
    if (outcome.task !== null && (outcome.task.status === 'succeeded' || outcome.task.status === 'failed')) {
      const record = store.get(taskId) ?? await adopt(taskId)
      const applied = await applyTask(record, outcome.task, options.signal)
      return { record: applied.record, timedOut: false, newlySaved: applied.newlySaved }
    }
    const record = store.get(taskId)
    if (record !== undefined && outcome.task !== null) await store.put({ ...record, status: outcome.task.status, updatedAt: Date.now() })
    return { record: store.get(taskId) ?? null, timedOut: true, newlySaved: false, pollError: outcome.pollError }
  }

  async function list() {
    await ready
    return store.list()
  }

  async function forget(taskId) {
    await ready
    return store.remove(taskId)
  }

  async function readImage(taskId, index, signal) {
    await ready
    const image = store.get(taskId)?.images?.[index]
    if (image === undefined) throw new ImageStudioError('TASK_NOT_FOUND', '没有这张图片的本地记录')
    const info = await stat(image.path).catch(() => undefined)
    if (info?.isFile() !== true) throw new ImageStudioError('TASK_NOT_FOUND', '图片文件已不存在')
    if (info.size > settings.maxImageBytes) throw new ImageStudioError('INVALID_ARGUMENT', '图片超过大小上限')
    signal?.throwIfAborted()
    const bytes = new Uint8Array(await readFile(image.path))
    return { bytes, mediaType: image.mediaType ?? sniffImageMediaType(bytes) ?? 'application/octet-stream' }
  }

  return {
    settings,
    stateDir,
    status,
    catalog,
    configure,
    saveProfile,
    activateProfile,
    deleteProfile,
    submit,
    refresh,
    refreshActive,
    wait,
    list,
    forget,
    readImage,
    async audioOutput(sessionId, saving) {
      const result = await resolveOutputDir(sessionId, 'audio-studio', undefined, saving)
      if (!result.outsideWorkspace) return result.dir
      const dir = path.join(stateDir, 'audio', 'results')
      await mkdir(dir, { recursive: true, mode: 0o700 })
      return dir
    },
    /** Count one registered browser route, or remember why one could not be registered. */
    recordRoute(error) {
      if (error === undefined) routes.registered += 1
      else routes.errors.push(error)
    },
  }
}

/** Whether the calling model route declares image input, so a result image can be shown to it. */
async function imageCapableRoute(ctx, exec) {
  try {
    const routed = exec.agent?.session?.requestHeader()?.config
    const provider = routed?.provider ?? exec.agent?.options?.provider
    const model = routed?.model ?? exec.agent?.options?.model
    const llm = ctx.get('llm')
    if (provider === undefined || model === undefined || llm === undefined) return false
    const info = await llm.resolveModelInfo(provider, model, exec.signal)
    return Array.isArray(info?.inputModalities) && info.inputModalities.includes('image')
  } catch {
    return false
  }
}

/** Commit saved images to the attachment store so the tool result can carry them. */
async function attachImages(ctx, record, exec) {
  const attachments = ctx.get('attachments')
  if (attachments === undefined || record.images.length === 0) return { attached: [], note: undefined }
  if (!(await imageCapableRoute(ctx, exec))) {
    return { attached: [], note: '当前模型未声明图片输入，图片没有内嵌到对话；请在右侧「多媒体工作台」面板或输出文件中查看。' }
  }
  const limits = attachments.imageLimits
  const attached = []
  const notes = []
  for (const image of record.images) {
    const name = path.basename(image.path)
    if (image.mediaType === null || !limits.mediaTypes.includes(image.mediaType)) {
      notes.push(`${name} 不是 PNG/JPEG/WebP/GIF，未内嵌`)
      continue
    }
    if (image.bytes > limits.maxImageBytes) {
      notes.push(`${name} 超过 ${limits.maxImageBytes} 字节上限，未内嵌`)
      continue
    }
    try {
      const ref = await attachments.saveImage({ data: new Uint8Array(await readFile(image.path)), mediaType: image.mediaType, name })
      attached.push({ path: image.path, attachmentId: ref.attachmentId, mediaType: ref.mediaType, bytes: ref.bytes, width: ref.width, height: ref.height, ...ref.name === undefined ? {} : { name: ref.name } })
    } catch (error) {
      notes.push(`${name} 内嵌失败：${error instanceof Error ? error.message : String(error)}`)
    }
  }
  return { attached, note: notes.length === 0 ? undefined : notes.join('；') }
}

const TASK_VALUE_PROPERTIES = {
  task_id: { type: 'string' },
  status: { type: 'string' },
  kind: { type: 'string' },
  model: { type: 'string' },
  prompt: { type: 'string' },
  n: { type: 'integer' },
  error: { type: 'string' },
  save_error: { type: 'string' },
  timed_out: { type: 'boolean' },
  poll_error: { type: 'string' },
  outside_workspace: { type: 'boolean' },
  images: {
    type: 'array',
    items: {
      type: 'object',
      additionalProperties: false,
      required: ['path', 'bytes'],
      properties: { path: { type: 'string' }, bytes: { type: 'integer' }, media_type: { type: 'string' } },
    },
  },
  attached: {
    type: 'array',
    items: {
      type: 'object',
      additionalProperties: false,
      required: ['path', 'attachmentId', 'mediaType', 'bytes', 'width', 'height'],
      properties: {
        path: { type: 'string' },
        attachmentId: { type: 'string' },
        mediaType: { type: 'string' },
        bytes: { type: 'integer' },
        width: { type: 'integer' },
        height: { type: 'integer' },
        name: { type: 'string' },
      },
    },
  },
  note: { type: 'string' },
  next_step: { type: 'string' },
}

const TASK_VALUE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['task_id', 'status', 'images', 'attached'],
  properties: TASK_VALUE_PROPERTIES,
}

/** Canonical tool value of one task: only defined fields are present. */
function taskValue(record, extra = {}) {
  const value = {
    task_id: record.taskId,
    status: record.status,
    images: record.images.map(image => ({ path: image.path, bytes: image.bytes, ...image.mediaType === null ? {} : { media_type: image.mediaType } })),
    attached: [],
  }
  if (record.kind !== 'unknown') value.kind = record.kind
  if (typeof record.model === 'string') value.model = record.model
  if (typeof record.prompt === 'string') value.prompt = record.prompt
  if (Number.isInteger(record.n)) value.n = record.n
  if (typeof record.error === 'string') value.error = record.error
  if (typeof record.saveError === 'string') value.save_error = record.saveError
  if (record.outsideWorkspace === true) value.outside_workspace = true
  for (const [name, item] of Object.entries(extra)) if (item !== undefined && item !== null) value[name] = item
  return value
}

function renderTask(value) {
  const lines = [
    `task_id: ${value.task_id}`,
    `status: ${value.status}`,
    value.kind === undefined ? null : `kind: ${value.kind}`,
    value.model === undefined ? null : `model: ${value.model}`,
    value.prompt === undefined ? null : `prompt: ${truncate(value.prompt, 300)}`,
    value.error === undefined ? null : `error: ${value.error}`,
    value.save_error === undefined ? null : `save_error: ${value.save_error}`,
    value.timed_out === true ? 'timed_out: true（任务仍在服务器上运行；稍后用同一 task_id 轮询，不要重复提交）' : null,
    value.poll_error === undefined ? null : `poll_error: ${value.poll_error}`,
    value.outside_workspace === true ? 'saved_outside_workspace: true（图片保存在工作区外的插件状态目录）' : null,
    ...value.images.map(image => `image: ${image.path} (${image.media_type ?? 'unknown'}, ${image.bytes} bytes)`),
    value.images.length === 0 ? 'images: none saved yet' : null,
    value.note === undefined ? null : `note: ${value.note}`,
    value.next_step === undefined ? null : `next_step: ${value.next_step}`,
  ].filter(line => line !== null)
  const blocks = [{ type: 'text', text: lines.join('\n') }]
  for (const image of value.attached) {
    blocks.push({
      type: 'image',
      attachment: {
        attachmentId: image.attachmentId,
        mediaType: image.mediaType,
        bytes: image.bytes,
        width: image.width,
        height: image.height,
        ...image.name === undefined ? {} : { name: image.name },
      },
    })
  }
  return blocks
}

function requireString(args, name) {
  const value = args[name]
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`${name} 必须是非空字符串`)
  return value
}

function optionalString(args, name) {
  const value = args[name]
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`${name} 必须是非空字符串`)
  return value
}

function optionalCount(args) {
  const value = args.n
  if (value === undefined || value === null) return undefined
  if (!Number.isInteger(value) || value < 1 || value > 10) throw new Error('n 必须是 1 到 10 的整数')
  return value
}

function optionalTimeout(args) {
  const value = args.timeout_ms
  if (value === undefined || value === null) return DEFAULT_TOOL_WAIT_MS
  if (!Number.isInteger(value) || value < 1000) throw new Error('timeout_ms 必须是不小于 1000 的整数')
  return Math.min(value, MAX_WAIT_MS)
}

function createTools(ctx, studio) {
  async function finish(record, exec, extra, include) {
    const { attached, note } = include ? await attachImages(ctx, record, exec) : { attached: [], note: undefined }
    return taskValue(record, { ...extra, attached, note })
  }

  function nextStep(record, timedOut) {
    if (timedOut) return 'The task is still running on the server. Poll the same task_id with image_task; do not submit again.'
    if (record.status === 'failed') return 'The task failed. Read the error; do not resubmit unchanged.'
    if (typeof record.saveError === 'string') {
      return record.local === true
        ? 'The request succeeded but its images were not saved. Check the error; do not resubmit blindly.'
        : 'The task succeeded but its images were not saved. Poll the same task_id again while the result link is valid; do not resubmit.'
    }
    return undefined
  }

  async function afterSubmit(record, args, exec) {
    if (args.wait === false && isActiveStatus(record.status)) {
      return finish(record, exec, { timed_out: false, next_step: 'Use image_task with this task_id to poll the same task.' }, false)
    }
    const outcome = await studio.wait(record.taskId, { timeoutMs: optionalTimeout(args), signal: exec.signal })
    if (outcome.record === null) throw new Error(`任务 ${record.taskId} 的本地记录丢失`)
    return finish(outcome.record, exec, {
      timed_out: outcome.timedOut,
      poll_error: outcome.pollError,
      next_step: nextStep(outcome.record, outcome.timedOut),
    }, true)
  }

  const modelsTool = {
    name: 'image_models',
    description: 'List the image-generation models the configured API key can use right now. '
      + 'Read-only: it queries the live model catalog and keeps models that declare the image-generation endpoint; '
      + 'a catalog without endpoint declarations (the plain OpenAI shape) returns every model id. '
      + 'Call it before every generation or edit; model ids are never stored in this tool.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        required: ['models', 'total_models', 'source', 'fallback_used', 'queried_at'],
        properties: {
          models: { type: 'array', items: { type: 'string' } },
          total_models: { type: 'integer' },
          source: { type: 'string' },
          fallback_used: { type: 'boolean' },
          queried_at: { type: 'string' },
        },
      },
      render: (_args, value) => {
        const lines = [
          `image-generation models (${value.models.length} of ${value.total_models} listed):`,
          ...value.models.map(id => `- ${id}`),
          value.models.length === 0 ? '- none: check the key\'s group and permissions; do not send a billed request' : null,
          `catalog source: ${value.source}${value.fallback_used ? ' (the primary catalog URL was blocked; the API origin answered)' : ''}`,
          'When a catalog declares no endpoint types, every listed model is returned; confirm image support in the model\'s own documentation.',
          'The list does not describe sizes, quality, or edit support: confirm those too and omit unconfirmed parameters.',
        ].filter(line => line !== null)
        return [{ type: 'text', text: lines.join('\n') }]
      },
    },
    isConcurrencySafe: () => true,
    async execute(_args, exec) {
      const catalog = await studio.catalog({ signal: exec.signal })
      return {
        models: catalog.models.map(entry => entry.id),
        total_models: catalog.totalModels,
        source: catalog.source,
        fallback_used: catalog.fallbackUsed,
        queried_at: catalog.queriedAt,
      }
    },
  }

  const billedNotice = 'This submits a billed request. Submit only after the user asked for an image.'
  const optionalParameters = {
    n: { type: 'integer', description: 'Number of images, 1 to 10; default 1. The real maximum depends on the model.' },
    size: { type: 'string', description: 'Size such as 1024x1024. Omit unless the model documentation confirms it.' },
    quality: { type: 'string', description: 'Quality level. Omit unless the model documentation confirms it.' },
    output_dir: { type: 'string', description: 'Directory for saved images, relative to the session working directory; default "image-studio".' },
    wait: { type: 'boolean', description: 'Wait for completion and return the saved files; default true. false returns right after submission.' },
    timeout_ms: { type: 'integer', description: 'Local waiting limit in milliseconds, at least 1000; default 600000. A timeout is not a failure.' },
  }

  const generateTool = {
    name: 'image_generate',
    description: 'Generate an image from text with an OpenAI-compatible image API. '
      + `${billedNotice} `
      + 'The model must come from image_models or be named by the user; a model the live catalog lacks is refused, never replaced. '
      + 'By default it waits for the result and returns the saved image files. A server that answers with a task_id may outlive the local wait; poll the same task_id later with image_task and never resubmit.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['model', 'prompt'],
      properties: {
        model: { type: 'string', description: 'Complete model id from image_models, or the model the user named.' },
        prompt: { type: 'string', description: 'Image description.' },
        ...optionalParameters,
        response_format: { type: 'string', enum: ['url', 'b64_json'], description: 'Omit unless the model documentation confirms it.' },
        extra_params: { type: 'object', description: 'Additional top-level request fields confirmed in the model documentation. Omit anything unconfirmed.' },
      },
    },
    output: { schema: TASK_VALUE_SCHEMA, render: (_args, value) => renderTask(value) },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const extra = args.extra_params
      if (extra !== undefined && (extra === null || typeof extra !== 'object' || Array.isArray(extra))) throw new Error('extra_params 必须是对象')
      const record = await studio.submit({
        kind: 'generation',
        model: requireString(args, 'model'),
        prompt: requireString(args, 'prompt'),
        n: optionalCount(args),
        size: optionalString(args, 'size'),
        quality: optionalString(args, 'quality'),
        responseFormat: optionalString(args, 'response_format'),
        extra,
        outputDir: optionalString(args, 'output_dir'),
        sessionId: exec.agent?.id,
        signal: exec.signal,
      })
      return afterSubmit(record, args, exec)
    },
  }

  const editTool = {
    name: 'image_edit',
    description: 'Edit or restyle an image with an OpenAI-compatible image API, using reference images from the session working directory. '
      + `${billedNotice} `
      + 'Use it only when the current model\'s documentation confirms edits support; if the model does not support edits the API refuses and the error is reported. '
      + 'One reference image is sent as "image"; several are sent as "image[]", whose support depends on the model.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['model', 'prompt', 'images'],
      properties: {
        model: { type: 'string', description: 'Complete model id from image_models, or the model the user named.' },
        prompt: { type: 'string', description: 'What to change or produce.' },
        images: { type: 'array', items: { type: 'string' }, description: 'One or more reference image paths (PNG/JPEG/WebP/GIF) inside the session working directory.' },
        ...optionalParameters,
      },
    },
    output: { schema: TASK_VALUE_SCHEMA, render: (_args, value) => renderTask(value) },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const images = args.images
      if (!Array.isArray(images) || images.length === 0 || images.some(entry => typeof entry !== 'string' || entry.trim() === '')) {
        throw new Error('images 必须是非空字符串数组')
      }
      const record = await studio.submit({
        kind: 'edit',
        model: requireString(args, 'model'),
        prompt: requireString(args, 'prompt'),
        n: optionalCount(args),
        size: optionalString(args, 'size'),
        quality: optionalString(args, 'quality'),
        images,
        outputDir: optionalString(args, 'output_dir'),
        sessionId: exec.agent?.id,
        signal: exec.signal,
      })
      return afterSubmit(record, args, exec)
    },
  }

  const taskTool = {
    name: 'image_task',
    description: 'Poll an image task by task_id (read-only; queries an asynchronous server task and saves its images once it succeeded). '
      + 'A task that already produced images locally returns immediately. Omit task_id to list tracked tasks. Never submits a new task.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        task_id: { type: 'string', description: 'Task id to poll. Omit to list tracked tasks.' },
        wait: { type: 'boolean', description: 'Keep polling this task until it ends or the local limit passes; default false.' },
        timeout_ms: { type: 'integer', description: 'Local waiting limit when wait is true, at least 1000; default 600000.' },
        include_images: { type: 'boolean', description: 'Show the saved images in the conversation when the route accepts images; default false (images are shown only when they were just saved).' },
        forget: { type: 'boolean', description: 'Remove this task from the local list; the server task is not cancelled. Default false.' },
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ...TASK_VALUE_PROPERTIES,
          count: { type: 'integer' },
          studio: {
            type: 'object',
            additionalProperties: false,
            required: ['api_base', 'catalog_url', 'key_ref', 'browser_routes'],
            properties: {
              api_base: { type: 'string' },
              catalog_url: { type: 'string' },
              key_ref: { type: 'string' },
              browser_routes: { type: 'integer' },
            },
          },
          tasks: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['task_id', 'status', 'created_at', 'images'],
              properties: {
                task_id: { type: 'string' },
                status: { type: 'string' },
                kind: { type: 'string' },
                model: { type: 'string' },
                prompt: { type: 'string' },
                created_at: { type: 'string' },
                images: { type: 'array', items: { type: 'string' } },
              },
            },
          },
        },
      },
      render: (_args, value) => {
        if (value.tasks !== undefined) {
          const lines = [
            `tracked tasks: ${value.count}`,
            ...value.tasks.map(task => `- ${task.task_id} [${task.status}] ${task.model ?? '?'} ${truncate(task.prompt, 80)} ${task.images.join(' ')}`.trim()),
            `studio: api ${value.studio.api_base}; catalog ${value.studio.catalog_url}; key ref ${value.studio.key_ref}; ${value.studio.browser_routes} browser routes registered`,
          ]
          return [{ type: 'text', text: lines.join('\n') }]
        }
        return renderTask(value)
      },
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      if (args.task_id === undefined || args.task_id === null) {
        const [tasks, info] = await Promise.all([studio.list(), studio.status()])
        return {
          count: tasks.length,
          studio: { api_base: info.apiBase, catalog_url: info.modelsUrl, key_ref: info.key.env, browser_routes: info.routes.registered },
          tasks: tasks.map(task => ({
            task_id: task.taskId,
            status: task.status,
            created_at: new Date(task.createdAt).toISOString(),
            images: task.images.map(image => image.path),
            ...task.kind === 'unknown' ? {} : { kind: task.kind },
            ...typeof task.model === 'string' ? { model: task.model } : {},
            ...typeof task.prompt === 'string' ? { prompt: truncate(task.prompt, 120) } : {},
          })),
        }
      }
      const taskId = requireString(args, 'task_id')
      if (args.forget === true) {
        const removed = await studio.forget(taskId)
        return taskValue(
          { taskId, kind: 'unknown', model: null, prompt: null, n: null, status: removed ? 'forgotten' : 'not-found', error: null, saveError: null, images: [], outsideWorkspace: false },
          { note: 'Removed from the local list only; the server task was not cancelled.' },
        )
      }
      const outcome = args.wait === true
        ? await studio.wait(taskId, { timeoutMs: optionalTimeout(args), signal: exec.signal })
        : await studio.refresh(taskId, { signal: exec.signal, adopt: true })
      if (outcome.record === null) throw new Error(`任务 ${taskId} 的本地记录丢失`)
      return finish(outcome.record, exec, {
        timed_out: outcome.timedOut === true,
        poll_error: outcome.pollError,
        next_step: nextStep(outcome.record, outcome.timedOut === true),
      }, args.include_images === true || outcome.newlySaved)
    },
  }

  return [modelsTool, generateTool, editTool, taskTool].map(tool => ({
    ...tool,
    async execute(args, exec) {
      try {
        return await tool.execute(args ?? {}, exec)
      } catch (error) {
        throw toError(error)
      }
    },
  }))
}

function registerSkill(ctx, config, name = 'image-studio') {
  if (config.registerSkill === false) return
  const file = fileURLToPath(new URL(`./skill/${name}/SKILL.md`, import.meta.url))
  try {
    const { fields, body } = parseFrontmatter(readFileSync(file, 'utf8'))
    if (!fields.name || !fields.description) throw new Error('SKILL.md frontmatter needs name and description')
    ctx.effect(() => ctx.skills.register({
      name: fields.name,
      description: fields.description,
      ...fields.whenToUse === undefined ? {} : { whenToUse: fields.whenToUse },
      content: body,
      source: 'runtime',
      path: file,
      resourceBase: { kind: 'directory', path: path.dirname(file) },
    }), 'image-studio: runtime skill')
  } catch (error) {
    ctx.logger?.warn(`image-studio: skill not registered: ${error?.message ?? error}`)
  }
}

/**
 * Host plugin body.
 * @param {object} ctx - Cordis context.
 * @param {object} [config] - row configuration; every field is optional.
 * @param {string} [config.apiBase] - image endpoint origin; default `https://api.openai.com`.
 * @param {string} [config.modelsUrl] - catalog URL queried before every run; default `{apiBase}/v1/models`.
 * @param {boolean} [config.modelsFallback] - query the API origin's catalog when the primary URL is blocked; default true.
 * @param {string} [config.keyEnv] - credential reference holding the key; default `IMAGE_API_KEY`.
 * @param {string} [config.defaultModel] - model used when a call names none; still validated against the live catalog.
 * @param {string} [config.outputDir] - directory for saved images, relative to the session working directory; default `image-studio`.
 * @param {string} [config.stateDir] - task registry directory; default `$DSH_HOME/image-studio`.
 * @param {boolean} [config.registerTools] - register the agent tools; default true.
 * @param {boolean} [config.registerRoutes] - register the browser routes; default true.
 * @param {boolean} [config.registerSkill] - register the bundled skill; default true.
 */
export function apply(ctx, config) {
  const settings = config ?? {}
  const studio = createStudio(ctx, settings)
  const audio = createAudio(path.join(studio.stateDir, 'audio'), undefined, undefined, studio.audioOutput)
  ctx.effect(() => () => audio.dispose(), 'multimedia-station: audio runtime')

  try {
    const provide = typeof ctx.provide === 'function' ? ctx.provide.bind(ctx) : ctx.reflect.provide.bind(ctx.reflect)
    const dispose = provide('imageStudio', {
      withModel: audio.withModel,
      status: () => studio.status(),
      listModels: options => studio.catalog(options),
      submit: request => studio.submit(request),
      refreshTask: (taskId, options) => studio.refresh(taskId, options).then(result => result.record),
      waitTask: (taskId, options) => studio.wait(taskId, options).then(result => result.record),
      listTasks: () => studio.list(),
      forgetTask: taskId => studio.forget(taskId),
    })
    ctx.effect(() => () => { void dispose?.() }, 'image-studio: service')
  } catch (error) {
    ctx.logger?.warn(`image-studio: service not provided: ${error?.message ?? error}`)
  }

  if (settings.registerTools !== false) {
    for (const tool of [...createTools(ctx, studio), ...audioTools(audio)]) {
      ctx.effect(() => ctx.tools.register(tool), `image-studio: tool ${tool.name}`)
    }
  }

  if (settings.registerRoutes !== false) {
    ctx.inject(['connection'], function registerBrowserRoutes(scoped) {
      for (const route of [...createRoutes(studio), audio.route]) {
        try {
          scoped.effect(() => scoped.connection.fetch.register(route), `image-studio: route ${route.path}`)
          studio.recordRoute()
        } catch (error) {
          const message = `${route.path}: ${error?.message ?? error}`
          studio.recordRoute(message)
          scoped.logger?.warn(`image-studio: route not registered: ${message}`)
        }
      }
    })
  }

  ctx.inject(['skills'], function registerBundledSkill(scoped) { registerSkill(scoped, settings); registerSkill(scoped, settings, 'audio-studio') })
  ctx.logger?.info(`image-studio: ready (api ${studio.settings.apiBase}, catalog ${studio.settings.modelsUrl}, key ref ${studio.settings.keyEnv})`)
}
