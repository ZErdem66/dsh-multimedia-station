import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdir, readdir, readFile, realpath, rename, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path'
import { promisify } from 'node:util'
import { evaluate, object, type Preset } from '../shared/parameters.js'
import { voices } from './voices.js'

export { audioTools } from './tools.js'

import { jobs } from './generate.js'
import { type Endpoint, environment, Runtime } from './runtime.js'
import { parseSpec } from './spec.js'

export interface Profile {
  id: string
  name: string
  path: string
  family: string
  task: string
  mode: string
  device: string
  options: Preset
}
interface State {
  server: string
  minutes: number
  profiles: Profile[]
}
interface Device {
  id: string
  backend: string
  index: number
  description: string
}
interface Discovery {
  devices: Device[]
  loaders: Record<string, Record<string, string[]>>
}
function check(value: unknown, msg = 'Invalid audio.cpp configuration'): asserts value {
  if (!value) throw Error(msg)
}
const valid = (s: unknown): s is string =>
  typeof s === 'string' && !!s.trim() && s.length < 4096 && !s.includes('\0')
function absolute(v: unknown): asserts v is string {
  check(valid(v) && isAbsolute(v), 'Expected absolute path')
}
async function json(file: string) {
  const info = await stat(file)
  check(info.isFile() && info.size < 4194304)
  return JSON.parse(await readFile(file, 'utf8'))
}
async function below(root: string, file: string) {
  const path = await realpath(file)
  const rel = relative(await realpath(root), path)
  check(
    !isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${sep}`),
    'Path outside approved directory',
  )
  return path
}
async function binary(path: string, name: string) {
  absolute(path)
  const resolved = await realpath(path)
  check(
    resolved === path &&
      basename(resolved) === name + (process.platform === 'win32' ? '.exe' : '') &&
      (await stat(path)).isFile(),
    'Use canonical audio.cpp executable path',
  )
  return path
}
export function parseDiscovery(a: unknown, b: unknown): Discovery {
  check(
    object(a) && Array.isArray(a.devices) && object(b) && object(b.loaders),
    'Unsupported discovery format',
  )
  const devices: Device[] = a.devices.map((d: unknown) => {
    check(
      object(d) &&
        valid(d.backend) &&
        /^[a-z0-9_]+$/.test(d.backend) &&
        typeof d.index === 'number' &&
        Number.isSafeInteger(d.index) &&
        d.index >= 0 &&
        valid(d.description),
    )
    return {
      id: `${d.backend}:${valid(d.pci_bus_id) ? d.pci_bus_id : `${d.index}:${d.description}`}`,
      backend: d.backend,
      index: d.index,
      description: d.description,
    }
  })
  const loaders: Discovery['loaders'] = Object.create(null)
  for (const [family, loader] of Object.entries(b.loaders)) {
    if (!/^[a-z0-9][a-z0-9_-]*$/i.test(family) || !object(loader) || !object(loader.tasks)) continue
    const tasks: Record<string, string[]> = Object.create(null)
    for (const [task, modes] of Object.entries(loader.tasks))
      if (Array.isArray(modes) && modes.length)
        tasks[task] = modes.filter((m) => m === 'offline' || m === 'streaming')
    if (Object.keys(tasks).length) loaders[family] = tasks
  }
  return { devices, loaders }
}
async function discover(server: string) {
  const cli = await binary(
    join(dirname(server), process.platform === 'win32' ? 'audiocpp_cli.exe' : 'audiocpp_cli'),
    'audiocpp_cli',
  )
  const query = async (file: string, flag: string) =>
    JSON.parse(
      (
        await promisify(execFile)(file, [flag, '--json'], {
          env: environment(),
          cwd: dirname(server),
          windowsHide: true,
          timeout: 15000,
          maxBuffer: 4194304,
          killSignal: 'SIGKILL',
        })
      ).stdout,
    )
  return parseDiscovery(await query(server, '--list-devices'), await query(cli, '--list-loaders'))
}
function profile(raw: unknown): Profile {
  check(object(raw))
  const { id, name, path, family, task, mode, device, options } = raw
  absolute(path)
  check(
    valid(name) && valid(family) && valid(task) && valid(mode) && valid(device) && object(options),
  )
  return { id: valid(id) ? id : randomUUID(), name, path, family, task, mode, device, options }
}
export function createAudio(
  dir: string,
  probe = discover,
  runtime = new Runtime(),
  target: (sessionId: string, saving: boolean) => Promise<string> = async () => {
    throw Error('No session resolver')
  },
) {
  const library = voices(dir)
  const file = join(dir, 'profiles.json')
  let catalog: Discovery | undefined
  let selected = ''
  let mutex = Promise.resolve()
  async function trust() {
    const servers = process.env.DSH_AUDIOCPP_SERVER,
      roots = process.env.DSH_AUDIOCPP_ROOT
    if (servers && roots) return { servers: [servers], roots: [roots] }
    try {
      const t = await json(join(dir, 'trust.json'))
      check(Array.isArray(t.servers) && Array.isArray(t.roots))
      return {
        servers: t.servers.filter(valid) as string[],
        roots: t.roots.filter(valid) as string[],
      }
    } catch {
      return { servers: [] as string[], roots: [] as string[] }
    }
  }
  async function state(): Promise<State> {
    try {
      const data = await json(file)
      check(
        Array.isArray(data.profiles) &&
          Number.isInteger(data.minutes) &&
          data.minutes >= 0 &&
          data.minutes <= 1440 &&
          typeof data.server === 'string',
      )
      return { profiles: data.profiles.map(profile), server: data.server, minutes: data.minutes }
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
      return { profiles: [], server: '', minutes: 10 }
    }
  }
  async function serverPath(server: string) {
    check((await trust()).servers.includes(server), 'Server not approved by Host')
    return binary(server, 'audiocpp_server')
  }
  async function pathFor(path: string) {
    for (const root of (await trust()).roots) {
      try {
        absolute(root)
        const p = await below(root, path)
        const info = await stat(p)
        if (info.isFile() && /\.gguf$/i.test(p)) return p
        if (
          info.isDirectory() &&
          (await readdir(p, { withFileTypes: true })).some(
            (f) => f.isFile() && /\.gguf$/i.test(f.name),
          )
        )
          return p
      } catch {
        /* removable root offline */
      }
    }
    throw Error('GGUF or package unavailable outside approved roots, or disk offline')
  }
  async function inspect(server: string, family: string) {
    check(/^[a-z0-9][a-z0-9_-]*$/i.test(family))
    const root = dirname(await serverPath(server))
    const spec = await json(await below(root, join(root, 'model_specs', `${family}.json`)))
    check(spec.family === family)
    parseSpec(spec)
    return spec
  }
  async function resolve(s: State, p: Profile) {
    const server = await serverPath(s.server)
    if (!catalog || selected !== server) {
      catalog = await probe(server)
      selected = server
    }
    const devices = catalog.devices.filter((d) => d.id === p.device),
      device = devices[0]
    check(device && devices.length === 1, 'Re-select an available device')
    check(catalog.loaders[p.family]?.[p.task]?.includes(p.mode), 'Unavailable family, task or mode')
    const path = await pathFor(p.path)
    const schema = parseSpec(await inspect(server, p.family))
    const { errors, unknown, overrides } = evaluate(schema, p.options)
    check(
      overrides && !unknown.length,
      `Review options: ${[...errors.keys(), ...unknown].join(', ')}`,
    )
    for (const [scope, group] of Object.entries(overrides))
      for (const [k, v] of Object.entries(group))
        check(
          !/(path|file|dir|lora|command|script|url)/i.test(k) &&
            !(typeof v === 'string' && (/[\\/\0]/.test(v) || v.length > 2048)),
          `Unsupported option ${scope}.${k}`,
        )
    return {
      server,
      dir,
      id: p.id,
      backend: device.backend,
      device: device.index,
      minutes: s.minutes,
      model: {
        family: p.family,
        path,
        task: p.task,
        mode: p.mode,
        load_options: overrides.load,
        session_options: overrides.session,
        default_request_options: overrides.request,
      },
    }
  }
  function withModel<T>(id: string, use: (endpoint: Endpoint) => Promise<T>) {
    return runtime.withModel(async () => {
      const s = await state(),
        p = s.profiles.find((p) => p.id === id)
      check(p, 'Unknown profile')
      return resolve(s, p)
    }, use)
  }
  const queue = jobs(dir, target, (profile, use) =>
    runtime.withModel(async () => {
      const s = await state()
      check(
        JSON.stringify(s.profiles.find((p) => p.id === profile.id)) === JSON.stringify(profile),
        'Profile changed while queued',
      )
      return resolve(s, profile)
    }, use),
  )
  async function action(body: unknown) {
    check(object(body))
    const { action } = body
    if (action === 'voices') return { items: await library.list() }
    if (action === 'saveVoice' || action === 'renameVoice' || action === 'deleteVoice')
      return library.edit(body)
    if (action === 'history') return { items: await queue.history(body), status: runtime.status() }
    if (action === 'stop') await runtime.stop()
    if (action === 'start') {
      check(valid(body.id))
      await withModel(body.id, async () => {})
    }
    const s = await state()
    if (action === 'generate') {
      const profileId = body.profileId
      const p = s.profiles.find((p) => p.id === profileId)
      check(p, 'Unknown profile')
      if (body.voiceId !== undefined) {
        check(body.kind === 'speech' && body.mode === 'reference' && !body.wav)
        const { voice, data } = await library.get(body.voiceId)
        body = { ...body, wav: data.toString('base64'), transcript: voice.transcript }
      }
      check(object(body))
      return queue.submit(body, p, parseSpec(await inspect(s.server, p.family)))
    }
    if (action === 'spec') {
      check(valid(body.family))
      return { spec: await inspect(s.server, body.family) }
    }
    if (action === 'configure' || action === 'save' || action === 'remove') {
      if (action === 'configure') {
        check(
          typeof body.server === 'string' &&
            typeof body.minutes === 'number' &&
            Number.isInteger(body.minutes) &&
            body.minutes >= 0 &&
            body.minutes <= 1440,
        )
        const server = await serverPath(body.server)
        const found = await probe(server)
        if (s.server !== server || s.minutes !== body.minutes) await runtime.stop()
        s.server = server
        s.minutes = body.minutes
        catalog = found
        selected = server
      } else if (action === 'save') {
        const p = profile(body.profile)
        await resolve(s, p)
        const index = s.profiles.findIndex((x) => x.id === p.id)
        if (index < 0) {
          check(s.profiles.length < 128)
          s.profiles.push(p)
        } else {
          if (runtime.status().activeId === p.id) await runtime.stop()
          s.profiles[index] = p
        }
      } else {
        if (runtime.status().activeId === body.id) await runtime.stop()
        s.profiles = s.profiles.filter((p) => p.id !== body.id)
      }
      await mkdir(dir, { recursive: true, mode: 0o700 })
      const tmp = join(dir, randomUUID())
      await writeFile(tmp, JSON.stringify(s), { mode: 0o600, flag: 'wx' })
      await rename(tmp, file)
    }
    if (action === 'status') return runtime.status()
    const trusted = await trust()
    return {
      ...s,
      ...trusted,
      dir,
      catalog: selected === s.server ? catalog : undefined,
      status: runtime.status(),
      profiles: await Promise.all(
        s.profiles.map(async (p) => ({
          ...p,
          online: await pathFor(p.path).then(
            () => true,
            () => false,
          ),
        })),
      ),
    }
  }
  function command(body: unknown) {
    const next = mutex.then(() => action(body))
    mutex = next.then(
      () => {},
      () => {},
    )
    return next
  }
  const route = {
    path: '/api/image-studio/audio',
    methods: ['POST'],
    requestBody: 'buffered',
    async fetch(req: Request) {
      const send = (data: unknown, status = 200) =>
        Response.json(data, { status, headers: { 'cache-control': 'no-store' } })
      const url = new URL(req.url),
        origin = req.headers.get('origin')
      if (
        !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
        (origin && origin !== url.origin) ||
        !req.headers.get('content-type')?.startsWith('application/json')
      )
        return send({ error: { message: 'Local JSON required' } }, 403)
      try {
        const text = await req.text()
        check(text.length <= 12 * 1024 * 1024, 'Reference WAV limit: 8 MiB')
        const body = JSON.parse(text)
        if (body?.action === 'voiceDownload') {
          const { data } = await library.get(body.id)
          return new Response(new Uint8Array(data), {
            headers: { 'content-type': 'audio/wav', 'cache-control': 'no-store' },
          })
        }
        if (body?.action === 'download') return await queue.download(body)
        check(body?.action === 'generate' || body?.action === 'saveVoice' || text.length <= 65536)
        return send(await command(body))
      } catch (e) {
        return send(
          {
            error: {
              code: 'AUDIO',
              message: (e instanceof Error ? e.message : 'Audio error').slice(0, 500),
            },
          },
          400,
        )
      }
    },
  }
  return { route, command, withModel, dispose: () => runtime.dispose() }
}
