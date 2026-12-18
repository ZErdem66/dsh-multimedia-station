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
test('only the visible workload reads profiles, filters its tasks and polls the shared server', async () => {
  vi.useFakeTimers()
  const post = vi.fn(async (_path: string, body: unknown) =>
    body && (body as { action: string }).action === 'status' ? status : data,
  )
  const status = { phase: 'ready', activeId: 'another', logs: [] }
  const data = {
    servers: [],
    roots: [],
    minutes: 10,
    status,
    profiles: ['tts', 'gen', 'clon', 'vdes', 'asr'].map((task) => ({
      task,
      id: task,
      name: `profile:${task}`,
      online: true,
    })),
  }
  const states: unknown[] = []
  let cursor = 0
  const text: string[] = []
  const effects: Array<() => undefined | (() => void)> = []
  const panel = createAudioPanel({
    createElement: (_tag, _props, ...children) => {
      for (const c of children) if (typeof c === 'string' && c.startsWith('profile:')) text.push(c)
    },
    useState: <T>(initial: T) => {
      const i = cursor++
      if (!(i in states)) states[i] = initial
      return [
        states[i] as T,
        (v: T) => {
          states[i] = v
        },
      ]
    },
    useEffect: (cb) => {
      effects.push(cb)
    },
  })
  const render = (workload: 'music' | 'speech', visible: boolean) => {
    cursor = 0
    text.length = 0
    effects.length = 0
    panel({ workload, visible, t: (k) => zhAudio[k as keyof typeof zhAudio], post })
  }
  render('music', false)
  for (const effect of effects) effect()
  expect(post).not.toHaveBeenCalled()
  render('music', true)
  effects[0]?.()
  await vi.advanceTimersByTimeAsync(0)
  render('music', true)
  expect(text).toEqual(['profile:gen'])
  const stop = effects[1]?.()
  await vi.advanceTimersByTimeAsync(3000)
  stop?.()
  render('speech', true)
  expect(text).toEqual(['profile:tts', 'profile:clon', 'profile:vdes'])
  render('speech', false)
  for (const effect of effects) effect()
  await vi.advanceTimersByTimeAsync(6000)
  expect(post.mock.calls).toEqual([
    ['/audio', { action: 'read' }],
    ['/audio', { action: 'status' }],
  ])
})

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  return { resolve, promise }
}
