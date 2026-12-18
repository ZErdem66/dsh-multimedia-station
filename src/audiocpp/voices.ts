import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { mkdir, open, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { validateWav } from './generate.js'
export interface Voice {
  id: string
  name: string
  transcript: string
  seconds: number
  createdAt: number
}
const limit = 8 * 1024 * 1024
export function voices(root: string) {
  const dir = join(root, 'voices'),
    index = join(dir, 'index.json')
  async function list(): Promise<Voice[]> {
    try {
      return JSON.parse(await readFile(index, 'utf8'))
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw e
    }
  }
  async function save(items: Voice[]) {
    await mkdir(dir, { recursive: true, mode: 0o700 })
    const tmp = join(dir, randomUUID())
    await writeFile(tmp, JSON.stringify(items), { flag: 'wx', mode: 0o600 })
    await rename(tmp, index)
  }
  function path(id: string) {
    if (!/^[a-f0-9-]{36}$/.test(id)) throw Error('Invalid voice ID')
    return join(dir, `${id}.wav`)
  }
  async function get(id: unknown) {
    const voice = (await list()).find((v) => v.id === id)
    if (!voice) throw Error('Voice not found')
    const f = await open(path(voice.id), constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
    try {
      const info = await f.stat()
      if (!info.isFile() || info.size > limit) throw Error('Invalid voice')
      const data = await f.readFile()
      validateWav(data)
      return { voice, data }
    } finally {
      await f.close()
    }
  }
  async function edit(body: Record<string, unknown>) {
    const items = await list()
    const existing = items.find((v) => v.id === body.id)
    if (body.action === 'deleteVoice') {
      if (!existing) throw Error('Voice not found')
      await save(items.filter((v) => v !== existing))
      await unlink(path(existing.id))
      return { ok: true }
    }
    const name = typeof body.name === 'string' ? body.name.trim() : ''
    if (!name || name.length > 80 || items.some((v) => v.name === name && v !== existing))
      throw Error('Invalid or duplicate voice name')
    if (body.action === 'renameVoice') {
      if (!existing) throw Error('Voice not found')
      existing.name = name
      await save(items)
      return existing
    }
    if (
      body.action !== 'saveVoice' ||
      body.authorized !== true ||
      typeof body.wav !== 'string' ||
      typeof body.transcript !== 'string' ||
      !body.transcript.trim() ||
      body.transcript.length > 16000 ||
      items.some((v) => v.name === name)
    )
      throw Error('Authorized WAV, unique name and transcript required')
    const data = Buffer.from(body.wav, 'base64')
    if (data.length > limit || data.toString('base64') !== body.wav)
      throw Error('Expected WAV up to 8 MiB')
    const voice = {
      name,
      id: randomUUID(),
      createdAt: Date.now(),
      seconds: validateWav(data),
      transcript: body.transcript.trim(),
    }
    await mkdir(dir, { recursive: true, mode: 0o700 })
    await writeFile(path(voice.id), data, { flag: 'wx', mode: 0o600 })
    try {
      await save([voice, ...items])
    } catch (e) {
      await unlink(path(voice.id))
      throw e
    }
    return voice
  }
  return { list, get, edit }
}
