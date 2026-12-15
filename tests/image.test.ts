import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, expect, test, vi } from 'vitest'
import { isActive, isUncertain, profileToConfig, submissionBody } from '../src/client/form.js'
import { resolveSettings, submitEdit } from '../src/image/core.js'
import { TaskStore } from '../src/shared/tasks.js'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

test('file upload overrides a stale path and generation omits edit fields', () => {
  const form = {
    mode: 'edit',
    model: 'model',
    prompt: 'caption',
    reference: ' old.png ',
    quality: ' ',
  }
  const upload = submissionBody(form, 's', 2, '', '', true)
  expect(upload).toEqual({ sessionId: 's', kind: 'edit', model: 'model', prompt: 'caption', n: 2 })
  expect(submissionBody({ ...form, mode: 'generation' }, 's', 2, '', '', false)).not.toHaveProperty(
    'images',
  )
  expect(submissionBody({ ...form, quality: ' high ' }, 's', 2, 512, 768, false)).toMatchObject({
    images: ['old.png'],
    size: '512x768',
    quality: 'high',
  })
})
test('profile changes clear automatic catalog URLs and uncertain writes do not poll', () => {
  expect(
    profileToConfig({
      id: 'a',
      name: 'a',
      modelsUrl: 'https://old.invalid/v1/models',
      apiBase: 'https://new.invalid',
      modelsUrlCustom: false,
    }).modelsUrl,
  ).toBe('')
  expect(isActive('pending')).toBe(true)
  expect(isActive('unconfirmed')).toBe(false)
  expect(isUncertain({ code: 'NO_TASK_ID' })).toBe(true)
  expect(isUncertain({ status: 400 })).toBe(false)
})
test('multipart edits keep the input order and let fetch create the boundary', async () => {
  const images = ['a', 'b'].map((name, index) => ({
    name,
    mediaType: 'image/png',
    bytes: new Uint8Array([index]),
  }))
  const result = await submitEdit(
    resolveSettings({}, {}),
    'fake',
    { model: 'model', prompt: 'caption', images },
    {
      fetchImpl: async (_, init) => {
        expect(new Headers(init?.headers).has('content-type')).toBe(false)
        const form = init?.body
        if (!(form instanceof FormData)) throw new Error('expected multipart form')
        expect(
          form.getAll('image[]').map((file) => (typeof file === 'string' ? file : file.name)),
        ).toEqual(['a', 'b'])
        expect(form.get('image')).toBeNull()
        return Response.json({ id: 'server-id' })
      },
    },
  )
  expect(result).toEqual({ kind: 'async', taskId: 'server-id', status: 'queued' })
})

test('v1 records retain unknown fields across concurrent updates and reload', async ({
  onTestFinished,
}) => {
  const root = await mkdtemp(join(tmpdir(), 'registry-'))
  onTestFinished(() => rm(root, { recursive: true, force: true }))
  const file = join(root, 'tasks.json')
  const original = { taskId: 'a', createdAt: 2, status: 'pending', custom: { value: 1 } }
  await writeFile(file, JSON.stringify({ version: 1, tasks: [null, {}, original] }))
  const store = new TaskStore(file)
  await store.load()
  await Promise.all([
    store.put({ taskId: 'b', createdAt: 1 }),
    store.put({ taskId: 'c', createdAt: 3 }),
    store.remove('b'),
  ])
  const restored = new TaskStore(file)
  await restored.load()
  expect(restored.list()).toEqual([{ taskId: 'c', createdAt: 3 }, original])
})

interface Studio {
  status(): Promise<{ apiBase: string; modelsUrl: string }>
  refreshTask(id: string): Promise<{ images: Array<{ path: string }>; outsideWorkspace: boolean }>
}
test.for(['workspace-write', 'read-only'])(
  'restart uses the original session and live %s policy',
  async (mode, { onTestFinished }) => {
    const root = await mkdtemp(join(tmpdir(), 'restore-'))
    onTestFinished(() => rm(root, { recursive: true, force: true }))
    const original = join(root, 'owner'),
      other = join(root, 'viewer')
    await Promise.all([mkdir(original), mkdir(other)])
    await writeFile(
      join(root, 'config.json'),
      JSON.stringify({
        version: 1,
        apiBase: 'https://legacy.invalid',
        modelsUrl: 'https://catalog.invalid/list',
      }),
    )
    await writeFile(
      join(root, 'tasks.json'),
      JSON.stringify({
        version: 1,
        tasks: [
          {
            taskId: 'remote',
            sessionId: 'owner',
            images: [],
            status: 'running',
            requestedOutputDir: 'results',
            outputDir: other,
            cwd: other,
          },
        ],
      }),
    )
    for (const key of Object.keys(process.env))
      if (key.startsWith('IMAGE_')) vi.stubEnv(key, undefined)
    const agent = { session: { id: 'owner' } }
    const services: Record<string, unknown> = {
      credentials: {
        describe: async () => ({ configured: true, source: 'test' }),
        resolve: async () => ({ value: 'fake' }),
      },
      agents: { get: (id: string) => (id === 'owner' ? agent : undefined) },
      workingDirectory: {
        defaultDirectory: other,
        ensure: async (a: unknown) => (a === agent ? original : other),
      },
      sandboxPolicy: {
        resolve: ({ session }: { session: unknown }) => ({
          mode: session === agent.session ? mode : 'danger-full-access',
          workspaceRoot: original,
        }),
      },
    }
    vi.stubEnv('IMAGE_API_KEY', 'synthetic-offline-value')
    const fetcher = vi.fn(async () =>
      Response.json({ status: 'succeeded', result: { data: [{ b64_json: 'iVBORw0KGgo=' }] } }),
    )
    vi.stubGlobal('fetch', fetcher)
    const host = await import(new URL('../index.js', import.meta.url).href)
    const provided: Record<string, Studio> = {}
    host.apply(
      {
        get: (id: string) => services[id],
        effect: (fn: () => void) => fn(),
        tools: { register: vi.fn() },
        inject: vi.fn(),
        provide: (name: string, value: Studio) => {
          provided[name] = value
        },
      },
      { stateDir: root },
    )
    const studio = provided.imageStudio
    if (!studio) throw new Error('missing service')
    expect(await studio.status()).toMatchObject({
      apiBase: 'https://legacy.invalid',
      modelsUrl: 'https://catalog.invalid/list',
    })
    const record = await studio.refreshTask('remote')
    expect(record.outsideWorkspace).toBe(mode === 'read-only')
    const file = record.images[0]?.path
    if (!file) throw new Error('missing image')
    expect(dirname(file)).toBe(
      mode === 'read-only' ? join(root, 'images') : join(original, 'results'),
    )
    expect((await readFile(file)).toString('base64')).toEqual('iVBORw0KGgo=')
    expect(await readdir(other)).toEqual([])
    await studio.refreshTask('remote')
    expect(fetcher).toHaveBeenCalledTimes(1)
  },
)
