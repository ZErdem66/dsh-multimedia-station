#!/usr/bin/env node
/**
 * Offline self-test of the core and the browser routes. No network, no key, no
 * billed request: every HTTP call is a stub that records what was sent.
 *
 *   node scripts/selftest.mjs
 */
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {
  ImageStudioError,
  assertModelAvailable,
  fetchCatalog,
  fetchTask,
  resolveSettings,
  saveTaskImages,
  submitGeneration,
  waitForTask,
} from '../lib/core.js'
import { createRoutes } from '../lib/http.js'
import { TaskStore } from '../lib/tasks.js'

const KEY = 'sk-test-secret'
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')
let passed = 0

async function test(name, run) {
  await run()
  passed += 1
  process.stdout.write(`ok - ${name}\n`)
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

const settings = resolveSettings({}, {})

await test('default settings keep the documented hosts and the two allowed auth origins', () => {
  assert.equal(settings.apiBase, 'https://api.openai.com')
  assert.equal(settings.modelsUrl, 'https://api.openai.com/v1/models')
  assert.deepEqual([...settings.authOrigins], ['https://api.openai.com'])
  assert.throws(() => resolveSettings({ apiBase: 'http://cdn.example.com' }, {}), (error) => error.code === 'CONFIG_INVALID')
  assert.throws(() => resolveSettings({ modelsUrl: 'not a url' }, {}), (error) => error.code === 'CONFIG_INVALID')
})

await test('catalog keeps only declared image-generation models and sends the key only to the catalog URL', async () => {
  const calls = []
  const catalog = await fetchCatalog(settings, KEY, {
    fetchImpl: async (url, init) => {
      calls.push({ url, init })
      return jsonResponse({ data: [
        { id: 'a-image', supported_endpoint_types: ['image-generation'] },
        { id: 'b-chat', supported_endpoint_types: ['chat'] },
        { id: 'c-none' },
      ] })
    },
  })
  assert.deepEqual(catalog.models.map(model => model.id), ['a-image'])
  assert.equal(catalog.totalModels, 3)
  assert.equal(catalog.fallbackUsed, false)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, 'https://api.openai.com/v1/models')
  assert.equal(calls[0].init.headers.Authorization, `Bearer ${KEY}`)
})

await test('a catalog without endpoint declarations returns every listed model', async () => {
  const catalog = await fetchCatalog(settings, KEY, {
    fetchImpl: async () => jsonResponse({ data: [{ id: 'dall-e-3' }, { id: 'gpt-image-1' }, { id: 'text-embedding-3-small' }] }),
  })
  assert.deepEqual(catalog.models.map(model => model.id), ['dall-e-3', 'gpt-image-1', 'text-embedding-3-small'])
  assert.equal(catalog.totalModels, 3)
})

await test('a blocked catalog host falls back to the API origin and says so', async () => {
  const urls = []
  const other = resolveSettings({ modelsUrl: 'https://catalog.example.com/v1/models' }, {})
  const catalog = await fetchCatalog(other, KEY, {
    fetchImpl: async (url) => {
      urls.push(url)
      if (url === other.modelsUrl) return new Response('<html>Attention Required</html>', { status: 403, headers: { 'content-type': 'text/html' } })
      return jsonResponse({ data: [{ id: 'a-image', supported_endpoint_types: ['image-generation'] }] })
    },
  })
  assert.deepEqual(urls, [other.modelsUrl, 'https://api.openai.com/v1/models'])
  assert.equal(catalog.fallbackUsed, true)
  assert.equal(catalog.source, 'https://api.openai.com/v1/models')
})

await test('an unavailable model is refused and never replaced', () => {
  const catalog = { models: [{ id: 'a-image' }] }
  assert.throws(() => assertModelAvailable(catalog, 'other'), (error) => error.code === 'MODEL_UNAVAILABLE' && error.message.includes('a-image'))
})

await test('generation sends only model, prompt, and n to the standard endpoint', async () => {
  let body
  const submitted = await submitGeneration(settings, KEY, { model: 'a-image', prompt: 'a shiba' }, {
    fetchImpl: async (url, init) => {
      assert.equal(url, 'https://api.openai.com/v1/images/generations')
      assert.equal(init.method, 'POST')
      body = JSON.parse(init.body)
      return jsonResponse({ task_id: 't-1', status: 'queued' })
    },
  })
  assert.deepEqual(body, { model: 'a-image', prompt: 'a shiba', n: 1 })
  assert.deepEqual(submitted, { kind: 'async', taskId: 't-1', status: 'queued' })
})

await test('a synchronous OpenAI response is returned as image data', async () => {
  const submitted = await submitGeneration(settings, KEY, { model: 'dall-e-3', prompt: 'a shiba' }, {
    fetchImpl: async () => jsonResponse({ created: 1, data: [{ url: 'https://storage.example.com/a.png' }] }),
  })
  assert.equal(submitted.kind, 'sync')
  assert.deepEqual(submitted.data, [{ url: 'https://storage.example.com/a.png' }])
})

await test('an uncertain submission is reported once and never retried', async () => {
  let posts = 0
  await assert.rejects(
    submitGeneration(settings, KEY, { model: 'a-image', prompt: 'x' }, {
      fetchImpl: async () => {
        posts += 1
        throw new TypeError('fetch failed')
      },
    }),
    (error) => error.code === 'SUBMIT_UNCERTAIN',
  )
  assert.equal(posts, 1)
})

await test('API error text never contains the key', async () => {
  await assert.rejects(
    fetchCatalog(settings, KEY, {
      fetchImpl: async () => jsonResponse({ error: { message: `bad token ${KEY}` } }, 401),
    }),
    (error) => error.code === 'API_ERROR' && !error.message.includes(KEY) && error.message.includes('***'),
  )
})

await test('the key is refused for any other origin', async () => {
  const other = resolveSettings({ apiBase: 'https://api.openai.com', modelsUrl: 'https://api.openai.com/v1/models' }, {})
  await assert.rejects(
    fetchTask({ ...other, apiBase: 'https://evil.example.com' }, KEY, 't-1', { fetchImpl: async () => jsonResponse({}) }),
    (error) => error.code === 'AUTH_HOST_NOT_ALLOWED',
  )
})

await test('a timeout while polling is "still running", not a failure', async () => {
  const outcome = await waitForTask(settings, KEY, 't-1', {
    timeoutMs: 30,
    intervalMs: 10,
    fetchImpl: async () => jsonResponse({ task_id: 't-1', status: 'running' }),
  })
  assert.equal(outcome.timedOut, true)
  assert.equal(outcome.task.status, 'running')
})

await test('images download without the key and are saved with a sniffed extension', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'image-studio-selftest-'))
  try {
    const saved = await saveTaskImages(
      { result: { data: [{ url: 'https://storage.example.com/a.png?sig=1' }, { b64_json: PNG.toString('base64') }] } },
      {
        outputDir: directory,
        basename: 'shot',
        fetchImpl: async (url, init) => {
          assert.equal(url, 'https://storage.example.com/a.png?sig=1')
          assert.equal(init.headers, undefined)
          assert.equal(init.redirect, 'manual')
          return new Response(PNG, { status: 200 })
        },
      },
    )
    assert.deepEqual(saved.map(image => [path.basename(image.path), image.mediaType, image.source]), [
      ['shot-1.png', 'image/png', 'url'],
      ['shot-2.png', 'image/png', 'b64_json'],
    ])
    assert.deepEqual(await readFile(saved[1].path), PNG)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

await test('a result without image data is an error, never an invented link', async () => {
  await assert.rejects(
    saveTaskImages({ result: { data: [{ revised_prompt: 'x' }] } }, { outputDir: '/tmp', basename: 'x' }),
    (error) => error.code === 'NO_IMAGE_DATA',
  )
})

await test('the task registry round-trips through its file', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'image-studio-selftest-'))
  try {
    const file = path.join(directory, 'tasks.json')
    const first = new TaskStore(file)
    await first.load()
    await first.put({ taskId: 't-1', status: 'queued', createdAt: 1, images: [] })
    await first.flush()
    const second = new TaskStore(file)
    await second.load()
    assert.equal(second.get('t-1').status, 'queued')
    assert.equal(await second.remove('t-1'), true)
    assert.equal(second.list().length, 0)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

await test('browser routes answer with JSON and map failures to status codes', async () => {
  const routes = createRoutes({
    status: async () => ({ key: { configured: false } }),
    configure: async patch => ({ apiBase: patch.apiBase, modelsUrl: `${patch.apiBase}/v1/models`, modelsUrlCustom: false }),
    saveProfile: async input => ({
      status: { profile: { id: 'p-1', ...input } },
      profile: { id: 'p-1', keyEnv: 'IMAGE_API_KEY_TEST', ...input },
    }),
    activateProfile: async id => ({ activeProfile: id }),
    deleteProfile: async () => ({ profiles: [] }),
    list: async () => [],
    catalog: async () => { throw new ImageStudioError('KEY_MISSING', 'no key') },
    submit: async () => { throw new ImageStudioError('MODEL_UNAVAILABLE', 'no model') },
    refresh: async () => { throw new ImageStudioError('TASK_NOT_FOUND', 'missing') },
    refreshActive: async () => [],
    forget: async () => true,
    readImage: async () => { throw new ImageStudioError('TASK_NOT_FOUND', 'missing') },
  })
  const route = name => routes.find(entry => entry.path.endsWith(name))
  const call = (entry, request) => entry.fetch(request)
  const state = await call(route('/state'), new Request('http://localhost/api/image-studio/state'))
  assert.equal(state.status, 200)
  assert.deepEqual(await state.json(), { status: { key: { configured: false } }, tasks: [], sessionId: null })
  const configured = await call(route('/config'), new Request('http://localhost/api/image-studio/config', {
    method: 'POST',
    body: '{"apiBase":"https://example.com"}',
  }))
  assert.equal(configured.status, 200)
  assert.deepEqual((await configured.json()).status, { apiBase: 'https://example.com', modelsUrl: 'https://example.com/v1/models', modelsUrlCustom: false })
  const profile = await call(route('/profiles'), new Request('http://localhost/api/image-studio/profiles', {
    method: 'POST',
    body: '{"action":"save","profile":{"name":"Test","apiBase":"https://example.com"}}',
  }))
  assert.equal(profile.status, 200)
  assert.equal((await profile.json()).profile.name, 'Test')
  const models = await call(route('/models'), new Request('http://localhost/api/image-studio/models', { method: 'POST' }))
  assert.equal(models.status, 428)
  assert.equal((await models.json()).error.code, 'KEY_MISSING')
  const submit = await call(route('/submit'), new Request('http://localhost/api/image-studio/submit', { method: 'POST', body: '{' }))
  assert.equal(submit.status, 400)
  const tasks = await call(route('/tasks'), new Request('http://localhost/api/image-studio/tasks', { method: 'POST', body: '{"taskId":"t-1"}' }))
  assert.equal(tasks.status, 404)
  const image = await call(route('/image'), new Request('http://localhost/api/image-studio/image?task=t-1&index=0'))
  assert.equal(image.status, 404)
})

process.stdout.write(`\n${passed} checks passed\n`)
