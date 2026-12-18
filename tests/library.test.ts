import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { audioTools, createAudio } from '../src/audiocpp/host.js'
import type { Voice } from '../src/audiocpp/voices.js'

test('voice copies survive reload, rename and deletion leave source intact; tools see names only', async ({
  onTestFinished,
}) => {
  const dir = await mkdtemp(join(tmpdir(), 'station-voice-'))
  onTestFinished(() => rm(dir, { force: true, recursive: true }))
  const wav = Buffer.from(
    '524946462600000057415645666d74201000000001000100803e0000007d00000200100064617461020000000100',
    'hex',
  )
  const original = join(dir, 'original.wav')
  await writeFile(original, wav)
  const body = {
    action: 'saveVoice',
    name: 'demo',
    transcript: 'private',
    wav: wav.toString('base64'),
  }
  const a = createAudio(dir)
  await expect(a.command(body)).rejects.toThrow()
  const voice = (await a.command({ ...body, authorized: true })) as Voice
  await a.dispose()
  const b = createAudio(dir)
  await b.command({ action: 'renameVoice', id: voice.id, name: 'test' })
  const tool = audioTools(b).find((t) => t.name === 'audio_voices')
  expect(await tool?.execute({}, { agent: { id: 's' } })).toEqual({
    items: [{ id: voice.id, name: 'test' }],
  })
  const download = () =>
    b.route.fetch(
      new Request('http://localhost/api/image-studio/audio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'voiceDownload', id: voice.id }),
      }),
    )
  expect(Buffer.from(await (await download()).arrayBuffer())).toEqual(wav)
  await b.command({ action: 'deleteVoice', id: voice.id })
  expect((await download()).ok).toBe(false)
  expect(await readFile(original)).toEqual(wav)
  await b.dispose()
})
test('agent task lookup isolates sessions and cannot select arbitrary models', async ({
  onTestFinished,
}) => {
  const dir = await mkdtemp(join(tmpdir(), 'station-agent-'))
  onTestFinished(() => rm(dir, { force: true, recursive: true }))
  await writeFile(
    join(dir, 'history.json'),
    JSON.stringify([
      { sessionId: 'owner', id: 'abc', name: 'demo', kind: 'music', status: 'succeeded' },
    ]),
  )
  const app = createAudio(dir)
  const run = (name: string, id: string) =>
    audioTools(app)
      .find((t) => t.name === name)
      ?.execute({ profile_id: 'unknown', text: 'a' }, { agent: { id } })
  expect((await run('media_task', 'owner'))?.items).toHaveLength(1)
  expect((await run('media_task', 'other'))?.items).toHaveLength(0)
  await expect(run('audio_music', 'other')).rejects.toThrow('Unknown profile')
  await app.dispose()
})
