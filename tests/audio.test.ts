import { mkdir, mkdtemp, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, test, vi } from 'vitest'
import { createAudio, parseDiscovery } from '../src/audiocpp/host.js'
import { environment, type Plan, Runtime } from '../src/audiocpp/runtime.js'
import { createAudioPanel, zhAudio } from '../src/client/audio.js'

const plan = (id: string): Plan => ({
  id,
  dir: '',
  server: '',
  device: 0,
  backend: 'cpu',
  model: {},
  minutes: 1,
})
function harness() {
  const events: string[] = []
  const runtime = new Runtime(async ({ id }, log) => {
    events.push(`start:${id}`)
    log('token=secret')
    const { promise: exited, resolve } = deferred()
    return {
      model: id,
      url: 'local',
      ready: id === 'bad' ? Promise.reject(Error('load failed')) : Promise.resolve(),
      exited,
      stop: async () => {
        await Promise.resolve()
        events.push(`closed:${id}`)
        resolve()
      },
    }
  })
  return { runtime, events }
}
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})
test('queues behind active work, reuses the server and waits for exit before switching', async () => {
  vi.useFakeTimers()
  const { runtime, events } = harness()
  const gate = deferred(),
    started = deferred()
  const first = runtime.withModel(
    async () => plan('a'),
    async () => {
      started.resolve()
      await gate.promise
    },
  )
  await started.promise
  const second = runtime.withModel(
    async () => plan('a'),
    async () => events.push('second'),
  )
  const third = runtime.withModel(
    async () => plan('b'),
    async () => events.push('third'),
  )
  await vi.advanceTimersByTimeAsync(120000)
  expect(events).toEqual(['start:a'])
  gate.resolve()
  await Promise.all([first, second, third])
  expect(events).toEqual(['start:a', 'second', 'closed:a', 'start:b', 'third'])
  await vi.advanceTimersByTimeAsync(59000)
  expect(runtime.status().phase).toBe('ready')
  expect(runtime.status().logs.join()).not.toContain('secret')
  await vi.advanceTimersByTimeAsync(1000)
  expect(events.at(-1)).toBe('closed:b')
})
test('failure cleans up and disposal prevents reuse', async () => {
  const { runtime, events } = harness()
  const run = (id: string) =>
    runtime.withModel(
      async () => plan(id),
      async () => {},
    )
  await expect(run('bad')).rejects.toThrow('load failed')
  await run('ok')
  await runtime.dispose()
  await expect(run('ok')).rejects.toThrow('disposed')
  expect(events).toEqual(['start:bad', 'closed:bad', 'start:ok', 'closed:ok'])
})
test('trusted profiles persist, retain offline entries and reject invalid paths and devices', async ({
  onTestFinished,
}) => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'audio smoke ')))
  onTestFinished(() => rm(dir, { recursive: true, force: true }))
  const server = join(
      dir,
      process.platform === 'win32' ? 'audiocpp_server.exe' : 'audiocpp_server',
    ),
    root = join(dir, 'models'),
    path = join(root, 'sample.gguf')
  await mkdir(root)
  await mkdir(join(dir, 'model_specs'))
  await writeFile(
    join(dir, 'model_specs', 'demo.json'),
    JSON.stringify({
      family: 'demo',
      options: { request: [{ name: 'amount', type: 'int', min: 1 }] },
    }),
  )
  await writeFile(server, '')
  await writeFile(path, '')
  vi.stubEnv('DSH_AUDIOCPP_SERVER', server)
  vi.stubEnv('DSH_AUDIOCPP_ROOT', root)
  vi.stubEnv('IMAGE_API_KEY', 'fake')
  expect(environment().IMAGE_API_KEY).toBeUndefined()
  const probe = vi.fn(async () =>
    parseDiscovery(
      { devices: [{ backend: 'cpu', index: 0, description: 'demo' }] },
      { loaders: { demo: { tasks: { gen: ['offline'] } } } },
    ),
  )
  const { runtime } = harness()
  const audio = createAudio(dir, probe, runtime)
  await expect(audio.command({ action: 'configure', server: path, minutes: 0 })).rejects.toThrow(
    'approved',
  )
  expect(probe).not.toHaveBeenCalled()
  await audio.command({ action: 'configure', server, minutes: 0 })
  const profile = {
    id: 'example',
    name: 'demo',
    family: 'demo',
    path,
    mode: 'offline',
    task: 'gen',
    device: 'cpu:0:demo',
    options: { request: { amount: 1 } },
  }
  const save = (patch: object) =>
    audio.command({ action: 'save', profile: { ...profile, ...patch } })
  await expect(save({ device: 'missing' })).rejects.toThrow('device')
  await expect(save({ options: { request: { amount: 0 } } })).rejects.toThrow('amount')
  await expect(save({ path: server })).rejects.toThrow('GGUF')
  await save({})
  await audio.command({ action: 'start', id: 'example' })
  await audio.dispose()
  await rename(root, join(dir, 'detached'))
  const restored = createAudio(dir, probe)
  expect(await restored.command({ action: 'read' })).toMatchObject({
    profiles: [{ id: 'example', online: false }],
  })
  expect(
    (
      await restored.route.fetch(
        new Request('http://remote.invalid/api/image-studio/audio', { method: 'POST' }),
      )
    ).status,
  ).toBe(403)
})
test('closed audio panel makes no requests and opens on demand', async () => {
  let toggle: unknown
  const post = vi.fn(async () => ({ servers: [], profiles: [] }))
  const panel = createAudioPanel({
    createElement: (tag, props) => {
      if (tag === 'details') toggle = props?.onToggle
    },
    useState: <T>(initial: T) => [initial, () => {}],
    useEffect: () => {},
  })
  panel({ t: (k) => zhAudio[k as keyof typeof zhAudio], post })
  expect(post).not.toHaveBeenCalled()
  expect(toggle).toBeTypeOf('function')
  ;(toggle as (event: unknown) => void)({ currentTarget: { open: true } })
  expect(post).toHaveBeenCalledWith('/audio', { action: 'read' })
})

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  return { resolve, promise }
}
