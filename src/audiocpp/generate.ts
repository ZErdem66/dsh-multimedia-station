import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { mkdir, open, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { evaluate, type ModelSchema, object } from '../shared/parameters.js'
import type { Profile } from './host.js'
import { musicBody } from './music.js'
import type { Endpoint } from './runtime.js'
import { speechBody } from './speech.js'

const maxWav = 128 * 1024 * 1024
const maxRef = 8 * 1024 * 1024
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
function ensure(v: unknown, msg: string): asserts v {
  if (!v) throw Error(msg)
}
function string(v: unknown, n = 16000) {
  ensure(typeof v === 'string' && v.length <= n && !v.includes('\0'), 'Invalid text')
  return v.trim()
}
export function validateWav(data: Buffer) {
  const bad = 'Invalid or unsupported WAV'
  ensure(
    data.length >= 44 &&
      data.toString('ascii', 0, 4) === 'RIFF' &&
      data.toString('ascii', 8, 12) === 'WAVE' &&
      data.readUInt32LE(4) + 8 === data.length,
    bad,
  )
  let block = 0,
    frames = 0,
    rate = 0
  for (let i = 12; i + 8 <= data.length; ) {
    const chunk = data.toString('ascii', i, i + 4),
      size = data.readUInt32LE(i + 4)
    i += 8
    ensure(size <= data.length - i, bad)
    if (chunk === 'fmt ') {
      ensure(size >= 16 && [1, 3, 65534].includes(data.readUInt16LE(i)), bad)
      rate = data.readUInt32LE(i + 4)
      block = data.readUInt16LE(i + 12)
      ensure(rate > 0 && block > 0 && data.readUInt16LE(i + 2) > 0, bad)
    }
    if (chunk === 'data') {
      ensure(block && size % block === 0, bad)
      frames += size / block
    }
    i += size + (size % 2)
  }
  ensure(frames > 0, bad)
  return frames / rate
}
function decode(raw: unknown, limit: number) {
  ensure(
    typeof raw === 'string' && raw.length <= Math.ceil(limit / 3) * 4 + 40,
    'Missing or oversized audio',
  )
  const b64 = raw.replace(/^data:audio\/wav;base64,/, '')
  ensure(b64.length % 4 === 0 && !/[^A-Za-z0-9+/=]/.test(b64), 'Invalid Base64')
  const data = Buffer.from(b64, 'base64')
  ensure(data.length <= limit, 'Oversized WAV')
  validateWav(data)
  return data
}
export async function audioResponse(res: Response) {
  const reader = res.body?.getReader()
  ensure(reader, 'Empty response')
  const chunks: Buffer[] = []
  let size = 0
  const limit = res.ok ? Math.ceil((maxWav * 4) / 3) + 1048576 : 16384
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      size += value.length
      ensure(size <= limit, 'Response too large')
      chunks.push(Buffer.from(value))
    }
  } finally {
    await reader.cancel().catch(() => {})
  }
  const bytes = Buffer.concat(chunks)
  if (res.ok && bytes.toString('ascii', 0, 4) === 'RIFF') {
    ensure(size <= maxWav, 'Oversized WAV')
    validateWav(bytes)
    return bytes
  }
  let json: unknown
  try {
    json = JSON.parse(bytes.toString())
  } catch {
    throw Error(`audio.cpp HTTP ${res.status}: expected WAV or JSON`)
  }
  ensure(object(json), 'Invalid response')
  if (!res.ok || json.error) {
    const msg = object(json.error) ? json.error.message : json.error
    throw Error(
      `audio.cpp HTTP ${res.status}: ${typeof msg === 'string' ? msg.slice(0, 300) : 'request failed'}`,
    )
  }
  return decode(json.audio, maxWav)
}
export function prepare(p: Profile, schema: ModelSchema, raw: Record<string, unknown>) {
  const text = string(raw.text),
    kind = raw.kind
  ensure(text && p.mode === 'offline', 'Select an offline model and enter text')
  ensure(object(raw.options), 'Invalid request options')
  const opts = { ...p.options.request, ...raw.options }
  const music = kind === 'music'
  if (music) {
    ensure(p.family === 'ace_music' && p.task === 'gen', 'Unsupported music profile')
    opts.lyrics = string(raw.lyrics)
    if (raw.duration !== undefined) opts.duration_sec = raw.duration
  } else
    ensure(
      kind === 'speech' && ['tts', 'clon', 'vdes'].includes(p.task),
      'Unsupported speech profile',
    )
  const { overrides, errors, unknown } = evaluate(schema, { ...p.options, request: opts })
  ensure(
    overrides && !unknown.length,
    `Invalid parameters: ${[...errors.keys(), ...unknown].join(', ')}`,
  )
  const options = overrides.request ?? {}
  for (const [name, value] of Object.entries(options))
    ensure(
      !/(path|file|dir|lora|command|script|url|voice_ref|audio_ref)/i.test(name) &&
        !(
          typeof value === 'string' &&
          name !== 'lyrics' &&
          (/[\\/\0]/.test(value) || value.length > 2048)
        ),
      `Unsupported option ${name}`,
    )
  if (music) return { path: '/v1/tasks/run', body: musicBody(p.id, text, options) }
  const design = raw.mode === 'design'
  ensure(
    design
      ? p.task !== 'clon' && p.family === 'breeze_tts'
      : raw.mode === 'reference' && p.task !== 'vdes',
    'Unsupported voice mode',
  )
  const wav = design ? '' : decode(raw.wav, maxRef).toString('base64'),
    transcript = design ? '' : string(raw.transcript ?? '')
  if (p.family !== 'breeze_tts')
    return {
      path: '/v1/audio/speech',
      body: speechBody(p.family, p.id, text, wav, transcript, options),
    }
  delete options.reference_text
  const instruction = string(raw.instruction ?? '', 2048)
  ensure(
    design ? instruction : transcript,
    design ? 'Describe the voice' : 'Reference transcript required',
  )
  if (instruction) options.instruct = instruction
  return {
    path: '/v1/audio/speech',
    body: {
      model: '',
      input: text,
      options,
      ...(design ? {} : { voice_ref: { type: 'base64', data: wav }, reference_text: transcript }),
    },
  }
}
export interface RecordItem {
  id: string
  sessionId: string
  kind: 'music' | 'speech'
  name: string
  text: string
  createdAt: number
  status: 'queued' | 'running' | 'failed' | 'succeeded'
  error?: string
  path?: string
  seconds?: number
}
type Target = (sessionId: string, saving: boolean) => Promise<string>
type Lease = (profile: Profile, use: (endpoint: Endpoint) => Promise<void>) => Promise<void>
export function jobs(dir: string, target: Target, lease: Lease) {
  const file = join(dir, 'history.json')
  let records: RecordItem[] = []
  let tail = Promise.resolve()
  const ready = readFile(file, 'utf8').then(
    (text) => {
      records = JSON.parse(text)
      for (const r of records)
        if (['queued', 'running'].includes(r.status)) {
          r.status = 'failed'
          r.error = 'Interrupted by restart'
        }
    },
    (e) => {
      if (e.code !== 'ENOENT') throw e
    },
  )
  void ready.catch(() => {})
  function save() {
    const run = tail.then(async () => {
      await mkdir(dir, { recursive: true, mode: 0o700 })
      const tmp = join(dir, randomUUID())
      await writeFile(tmp, JSON.stringify(records), { flag: 'wx', mode: 0o600 })
      await rename(tmp, file)
    })
    tail = run.catch(() => {})
    return run
  }
  async function execute(r: RecordItem, p: Profile, request: ReturnType<typeof prepare>) {
    try {
      await lease(p, async ({ url, model }) => {
        r.status = 'running'
        await save()
        const response = await fetch(url + request.path, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...request.body, model }),
          redirect: 'error',
          signal: AbortSignal.timeout(3600000),
        })
        const wav = await audioResponse(response)
        const dest = join(await target(r.sessionId, true), `${r.kind}-${r.id}.wav`)
        await writeFile(dest, wav, { flag: 'wx', mode: 0o600 })
        r.path = dest
        r.seconds = validateWav(wav)
        r.status = 'succeeded'
      })
    } catch (e) {
      r.status = 'failed'
      r.error = String(e).slice(0, 500)
    }
    await save()
  }
  async function history(raw: Record<string, unknown>) {
    await ready
    return records.filter((r) => r.sessionId === raw.sessionId && r.kind === raw.kind)
  }
  async function submit(raw: Record<string, unknown>, p: Profile, schema: ModelSchema) {
    await ready
    const id = string(raw.id, 64),
      sessionId = string(raw.sessionId, 512)
    ensure(uuid.test(id) && sessionId, 'Missing task or session ID')
    const old = records.find((r) => r.id === id)
    if (old) {
      ensure(old.sessionId === sessionId, 'Duplicate ID')
      return old
    }
    ensure(
      records.filter((r) => r.status === 'queued' || r.status === 'running').length < 4,
      'Queue full',
    )
    const request = prepare(p, schema, raw)
    await target(sessionId, false)
    const r: RecordItem = {
      id,
      sessionId,
      kind: raw.kind === 'music' ? 'music' : 'speech',
      name: p.name,
      text: string(raw.text).slice(0, 200),
      createdAt: Date.now(),
      status: 'queued',
    }
    records.unshift(r)
    const finished = records
      .filter((r) => r.status === 'succeeded' || r.status === 'failed')
      .slice(200)
    records = records.filter((r) => !finished.includes(r))
    try {
      await save()
    } catch (e) {
      records = records.filter((x) => x !== r)
      throw e
    }
    void execute(r, p, request).catch(() => console.warn('Could not persist audio task status'))
    return r
  }
  async function download(raw: Record<string, unknown>) {
    const r = (await history(raw)).find((r) => r.id === raw.id)
    ensure(r?.path && r.status === 'succeeded' && uuid.test(r.id), 'Unknown result')
    const f = await open(r.path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
    try {
      const info = await f.stat()
      ensure(info.isFile() && info.size <= maxWav, 'Invalid audio file')
      const data = await f.readFile()
      validateWav(data)
      return new Response(new Uint8Array(data), {
        headers: { 'content-type': 'audio/wav', 'cache-control': 'no-store' },
      })
    } finally {
      await f.close()
    }
  }
  return { history, submit, download }
}
