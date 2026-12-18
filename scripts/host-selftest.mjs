#!/usr/bin/env node
/**
 * Offline contract test of the Host plugin against a mock Harness context: tool
 * registration, output schemas, the billed-call rules, saving and attaching
 * images, and the browser routes. No network, no key, no billed request.
 *
 *   node scripts/host-selftest.mjs
 *
 * When `--with-harness` is passed with an explicit `DSH_INSTALL_DIR`,
 * the tool output schemas are also checked with that installation's own JSON
 * Schema validator.
 */
import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'
import { apply } from '../index.js'

for (const key of Object.keys(process.env)) {
  if (key.startsWith('IMAGE_')) delete process.env[key]
}

const cwd = await mkdtemp(path.join(os.tmpdir(), 'image-host-'))
const stateDir = await mkdtemp(path.join(os.tmpdir(), 'image-state-'))
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')
const keyRef = { value: undefined }
const agent = { id: 'session-1', session: { requestHeader: () => ({ config: { provider: 'p', model: 'm' } }) }, options: {} }
const tools = []
const routes = []
const skills = []
const provided = {}
const services = {
  tools: { register: def => { tools.push(def); return () => {} } },
  connection: { fetch: { register: route => { routes.push(route); return async () => {} } } },
  credentials: {
    resolve: async () => keyRef.value ? { value: keyRef.value, source: 'test' } : undefined,
    describe: async () => ({ configured: Boolean(keyRef.value), source: 'test', writable: true, masked: 'sk-***' }),
  },
  agents: { get: id => id === 'session-1' ? agent : undefined },
  workingDirectory: { defaultDirectory: cwd, ensure: async () => cwd, get: () => cwd },
  sandboxPolicy: { resolve: () => ({ mode: 'workspace-write', workspaceRoot: cwd }) },
  skills: { register: skill => { skills.push(skill); return () => {} } },
  attachments: {
    imageLimits: { maxImageBytes: 1e8, mediaTypes: ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] },
    saveImage: async ({ data, mediaType, name }) => ({ attachmentId: 'att-1', mediaType, bytes: data.byteLength, width: 2, height: 2, name }),
  },
  llm: { resolveModelInfo: async () => ({ inputModalities: ['text', 'image'] }) },
}
const ctx = {
  get: name => services[name],
  ...services,
  effect: fn => { fn(); return () => {} },
  inject: (_deps, fn) => { fn(ctx); return {} },
  provide: (name, value) => { provided[name] = value; return () => {} },
  logger: { warn: console.warn, info: () => {} },
}

apply(ctx, { stateDir })

let validate = () => []
if (process.argv.includes('--with-harness')) {
  assert.ok(process.env.DSH_INSTALL_DIR, 'Set DSH_INSTALL_DIR to use the installed validator')
  const harnessTools = path.join(path.dirname(path.dirname(process.env.DSH_INSTALL_DIR)), '@deepseek-ai', 'dsh-tools', 'lib', 'index.js')
  const harness = await import(pathToFileURL(harnessTools).href)
  for (const def of tools) harness.assertSupportedJsonSchema(def.output.schema)
  validate = value => harness.validateJsonSchemaValue(value.schema, value.value)
  process.stdout.write('output schemas checked with the installed Harness validator\n')
}

const exec = { agent, signal: AbortSignal.timeout(20_000) }
const tool = name => tools.find(def => def.name === name)

assert.deepEqual(tools.map(def => def.name).sort(), ['audio_models','audio_music','audio_tts','audio_voices','image_edit', 'image_generate', 'image_models', 'image_task','media_task'])
assert.equal(routes.length, 9)
assert.equal(skills.length, 2)
assert.equal(skills[1].name,'audio-studio')
assert.equal(skills[0].name, 'image-studio')
assert.ok(skills[0].content.includes('image_models'))
assert.ok(Object.hasOwn(provided, 'imageStudio'))

await assert.rejects(tool('image_models').execute({}, exec), error => error.code === 'KEY_MISSING')

keyRef.value = 'sk-test-secret'
const calls = []
let polls = 0
let submissions = 0
globalThis.fetch = async (url, init = {}) => {
  const target = String(url)
  calls.push({ url: target, method: init.method ?? 'GET', auth: init.headers?.Authorization, body: init.body })
  if (target.endsWith('/v1/models')) {
    return Response.json({ data: [{ id: 'img-1', supported_endpoint_types: ['image-generation'] }, { id: 'chat-1', supported_endpoint_types: ['chat'] }] })
  }
  if (target.endsWith('/v1/images/generations')) {
    submissions += 1
    const body = init.body === undefined ? {} : JSON.parse(String(init.body))
    if (body.prompt === 'unload session') return Response.json({ task_id: 't-5', status: 'queued' })
    // A synchronous server answers with data; an asynchronous one with a task id.
    if (String(body.prompt).includes('sync')) return Response.json({ created: 1, data: [{ b64_json: PNG.toString('base64') }] })
    return submissions === 1
      ? Response.json({ task_id: 't-1', status: 'queued' })
      : Response.json({ task_id: 't-2', status: 'pending' })
  }
  if (target.includes('/v1/images/tasks/t-1')) {
    polls += 1
    return polls < 2
      ? Response.json({ task_id: 't-1', status: 'running' })
      : Response.json({ task_id: 't-1', status: 'succeeded', result: { data: [{ url: 'https://storage.example.com/x.png?sig=1' }] } })
  }
  // A status the manual does not document: still running as far as this plugin knows.
  if (target.includes('/v1/images/tasks/t-2')) {
    if (finishSecond) return Response.json({ task_id: 't-2', status: 'succeeded', result: { data: [{ b64_json: PNG.toString('base64') }] } })
    return Response.json({ task_id: 't-2', status: 'pending' })
  }
  if (target.includes('/v1/images/tasks/t-3')) return Response.json({ error: { message: 'not found' } }, { status: 404 })
  if (target.includes('/v1/images/tasks/t-4') || target.includes('/v1/images/tasks/t-5')) {
    return Response.json({ task_id: new URL(target).pathname.split('/').pop(), status: 'succeeded', result: { data: [{ b64_json: PNG.toString('base64') }] } })
  }
  if (target.startsWith('https://storage.example.com/')) return new Response(PNG, { status: 200 })
  throw new Error(`unexpected request ${target}`)
}

let finishSecond = false
const models = tool('image_models')
const modelsValue = await models.execute({}, exec)
assert.deepEqual(modelsValue.models, ['img-1'])
assert.deepEqual(validate({ schema: models.output.schema, value: modelsValue }), [])
assert.ok(models.output.render({}, modelsValue)[0].text.includes('img-1'))

await assert.rejects(tool('image_generate').execute({ model: 'img-9', prompt: 'x' }, exec), error => error.code === 'MODEL_UNAVAILABLE')

const generate = tool('image_generate')
const value = await generate.execute({ model: 'img-1', prompt: 'a shiba', timeout_ms: 5000 }, exec)
assert.deepEqual(validate({ schema: generate.output.schema, value }), [])
const blocks = generate.output.render({}, value)
assert.equal(value.status, 'succeeded')
assert.equal(value.images.length, 1)
assert.equal(blocks[1].type, 'image')
assert.equal((await readdir(path.join(cwd, 'image-studio'))).length, 1)
assert.equal(calls.filter(call => call.method === 'POST').length, 1)
assert.deepEqual(JSON.parse(calls.find(call => call.method === 'POST').body), { model: 'img-1', prompt: 'a shiba', n: 1 })
assert.equal(calls.find(call => call.url.startsWith('https://storage.example.com/')).auth, undefined)
assert.ok(calls.filter(call => call.url.endsWith('/v1/models')).every(call => call.auth === 'Bearer sk-test-secret'))

const task = tool('image_task')
const list = await task.execute({}, exec)
assert.deepEqual(validate({ schema: task.output.schema, value: list }), [])
assert.equal(list.count, 1)
assert.equal(list.studio.browser_routes, routes.length)
const got = await task.execute({ task_id: 't-1' }, exec)
assert.deepEqual(validate({ schema: task.output.schema, value: got }), [])
assert.equal(got.status, 'succeeded')
assert.equal(got.attached.length, 0)

// A synchronous response is saved and terminal without any task polling.
const syncValue = await generate.execute({ model: 'img-1', prompt: 'a sync image' }, exec)
assert.equal(syncValue.status, 'succeeded')
assert.equal(syncValue.images.length, 1)
assert.equal(calls.filter(call => call.url.includes('/v1/images/tasks/')).length, 2)

// An undocumented status keeps being polled by the panel's batch refresh.
await generate.execute({ model: 'img-1', prompt: 'second', wait: false }, exec)
const refreshed = await routes.find(route => route.path.endsWith('/tasks')).fetch(new Request('http://x/api/image-studio/tasks', { method: 'POST', body: '{}' }))
const refreshedTasks = (await refreshed.json()).tasks
assert.equal(refreshedTasks.find(entry => entry.taskId === 't-2').status, 'pending')
assert.equal(calls.filter(call => call.url.includes('/v1/images/tasks/t-2')).length, 1)

// A task id nobody recorded is adopted; a 404 leaves no trace behind.
await assert.rejects(task.execute({ task_id: 't-3' }, exec), error => error.code === 'TASK_NOT_FOUND')
assert.equal((await task.execute({}, exec)).tasks.some(entry => entry.task_id === 't-3'), false)
const adopted = await task.execute({ task_id: 't-4', wait: true, timeout_ms: 5000 }, exec)
assert.deepEqual(validate({ schema: task.output.schema, value: adopted }), [])
assert.equal(adopted.images.length, 1)

const state = await routes.find(route => route.path.endsWith('/state')).fetch(new Request('http://x/api/image-studio/state'))
assert.equal(state.status, 200)
assert.equal((await state.json()).tasks.length, 4)
const image = await routes.find(route => route.path.endsWith('/image')).fetch(new Request('http://x/api/image-studio/image?task=t-1&index=0'))
assert.equal(image.status, 200)
assert.equal(image.headers.get('content-type'), 'image/png')
const refused = await routes.find(route => route.path.endsWith('/submit')).fetch(new Request('http://x/api/image-studio/submit', {
  method: 'POST',
  body: JSON.stringify({ model: 'img-9', prompt: 'x', sessionId: 'session-1' }),
}))
assert.equal(refused.status, 409)

// The session can change policy while a remote task is running.
finishSecond = true
services.sandboxPolicy.resolve = () => ({ mode: 'read-only', workspaceRoot: cwd })
const completed = await task.execute({ task_id: 't-2' }, exec)
assert.equal(completed.outside_workspace, true)
assert.equal(path.dirname(completed.images[0].path), path.join(stateDir, 'images'))
services.sandboxPolicy.resolve = () => ({ mode: 'workspace-write', workspaceRoot: cwd })
const lookup = services.agents.get
await generate.execute({ model: 'img-1', prompt: 'unload session', wait: false }, exec)
services.agents.get = () => undefined
const unloaded = await task.execute({ task_id: 't-5' }, exec)
assert.equal(unloaded.outside_workspace, true)
assert.equal(path.dirname(unloaded.images[0].path), path.join(stateDir, 'images'))
const before = submissions
await assert.rejects(generate.execute({ model: 'img-1', prompt: 'missing session' }, exec), error => error.code === 'INVALID_ARGUMENT')
assert.equal(submissions, before)
services.agents.get = lookup

const configRoute = routes.find(route => route.path.endsWith('/config'))
const configured = await configRoute.fetch(new Request('http://x/api/image-studio/config', {
  method: 'POST',
  body: JSON.stringify({ apiBase: 'https://example.com', modelsUrl: '' }),
}))
assert.equal(configured.status, 200)
const configuredStatus = (await configured.json()).status
assert.equal(configuredStatus.apiBase, 'https://example.com')
assert.equal(configuredStatus.modelsUrl, 'https://example.com/v1/models')
assert.equal(configuredStatus.modelsUrlCustom, false)
const badBase = await configRoute.fetch(new Request('http://x/api/image-studio/config', {
  method: 'POST',
  body: JSON.stringify({ apiBase: 'https://example.com/v1' }),
}))
assert.equal(badBase.status, 400)
const savedConfig = JSON.parse(await readFile(path.join(stateDir, 'config.json'), 'utf8'))
assert.equal(savedConfig.version, 2)
assert.equal(savedConfig.active, 'default')
assert.deepEqual(savedConfig.profiles.map(profile => [profile.id, profile.apiBase, profile.keyEnv]), [
  ['default', 'https://example.com', 'IMAGE_API_KEY'],
])

const profilesRoute = routes.find(route => route.path.endsWith('/profiles'))
const created = await profilesRoute.fetch(new Request('http://x/api/image-studio/profiles', {
  method: 'POST',
  body: JSON.stringify({ action: 'save', profile: { name: 'Test', apiBase: 'https://example.org', modelsUrl: '' } }),
}))
assert.equal(created.status, 200)
const createdBody = await created.json()
assert.equal(createdBody.profile.name, 'Test')
assert.equal(createdBody.profile.apiBase, 'https://example.org')
assert.equal(createdBody.profile.keyEnv, 'IMAGE_API_KEY_TEST')
assert.equal(createdBody.status.activeProfile, createdBody.profile.id)
assert.equal(createdBody.status.profiles.length, 2)

const activated = await profilesRoute.fetch(new Request('http://x/api/image-studio/profiles', {
  method: 'POST',
  body: JSON.stringify({ action: 'activate', id: 'default' }),
}))
const activatedStatus = (await activated.json()).status
assert.equal(activatedStatus.activeProfile, 'default')
assert.equal(activatedStatus.apiBase, 'https://example.com')

const deleted = await profilesRoute.fetch(new Request('http://x/api/image-studio/profiles', {
  method: 'POST',
  body: JSON.stringify({ action: 'delete', id: createdBody.profile.id }),
}))
const deletedStatus = (await deleted.json()).status
assert.equal(deletedStatus.profiles.length, 1)
assert.equal(deletedStatus.activeProfile, 'default')

const lastDelete = await profilesRoute.fetch(new Request('http://x/api/image-studio/profiles', {
  method: 'POST',
  body: JSON.stringify({ action: 'delete', id: 'default' }),
}))
assert.equal(lastDelete.status, 400)

await rm(cwd, { recursive: true, force: true })
await rm(stateDir, { recursive: true, force: true })
process.stdout.write('host contract test passed\n')
