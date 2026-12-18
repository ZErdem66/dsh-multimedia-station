import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, vi } from 'vitest'
import { audioResponse, jobs, prepare } from '../src/audiocpp/generate.js'
import { parseSpec } from '../src/audiocpp/spec.js'

const wav = Buffer.from(
  '524946462600000057415645666d74201000000001000100803e0000007d00000200100064617461020000000000',
  'hex',
)
const base = {
  id: 'demo',
  family: 'breeze_tts',
  name: 'Demo',
  device: 'test',
  task: 'tts',
  mode: 'offline',
  path: 'demo',
  options: {},
}
const schema = parseSpec({
  family: 'breeze_tts',
  options: { request: [{ name: 'seed', type: 'int' }] },
})
const raw = {
  sessionId: 'session',
  kind: 'speech',
  text: 'sample',
  instruction: 'voice',
  mode: 'design',
  options: { seed: 0 },
}
test('Breeze offline tts separates voice instructions from uploaded reference', () => {
  expect(prepare(base, schema, raw).body).toMatchObject({
    input: 'sample',
    options: { seed: 0, instruct: 'voice' },
  })
  const ref = {
    ...raw,
    mode: 'reference',
    wav: wav.toString('base64'),
    instruction: '',
    transcript: 'words',
  }
  expect(prepare(base, schema, ref).body).toMatchObject({
    voice_ref: { type: 'base64', data: ref.wav },
    reference_text: 'words',
  })
  expect(() => prepare(base, schema, { ...ref, transcript: '' })).toThrow()
  expect(() => prepare(base, schema, { ...ref, wav: 'aGVsbG8=' })).toThrow()
  expect(() => prepare(base, schema, { ...raw, options: { url: 'unsafe' } })).toThrow()
})
test('WAV responses are bounded and validated for both transports', async () => {
  expect(await audioResponse(new Response(wav))).toEqual(wav)
  expect(await audioResponse(Response.json({ audio: wav.toString('base64') }))).toEqual(wav)
  await expect(audioResponse(new Response(wav.subarray(0, 44)))).rejects.toThrow('WAV')
  await expect(
    audioResponse(Response.json({ error: { message: 'invalid' } }, { status: 400 })),
  ).rejects.toThrow('invalid')
})
test('queue submits once, resolves destination at completion and isolates downloads', async ({
  onTestFinished,
}) => {
  const dir = await mkdtemp(join(tmpdir(), 'wav-'))
  onTestFinished(async () => {
    vi.unstubAllGlobals()
    await rm(dir, { recursive: true, force: true })
  })
  const target = vi.fn(async (_id: string, _saving: boolean) => dir)
  const request = vi.fn(async () => new Response(wav))
  vi.stubGlobal('fetch', request)
  let finish!: () => void
  const done = new Promise<void>((resolve) => {
    finish = resolve
  })
  const queue = jobs(dir, target, async (_p, use) => {
    await use({ url: 'http://localhost', model: 'server-model' })
    finish()
  })
  const body = { ...raw, id: randomUUID() }
  await queue.submit(body, base, schema)
  await queue.submit(body, base, schema)
  await done
  expect(request).toHaveBeenCalledTimes(1)
  expect(target.mock.calls).toEqual([
    ['session', false],
    ['session', true],
  ])
  expect(await queue.history({ ...body, kind: 'music' })).toEqual([])
  await expect(queue.download({ ...body, sessionId: 'other' })).rejects.toThrow()
  expect(Buffer.from(await (await queue.download(body)).arrayBuffer())).toEqual(wav)
  await vi.waitFor(async () =>
    expect(JSON.parse(await readFile(join(dir, 'history.json'), 'utf8'))[0].status).toBe(
      'succeeded',
    ),
  )
})
