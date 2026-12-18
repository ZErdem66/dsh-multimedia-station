import { expect, test } from 'vitest'
import { musicBody } from '../src/audiocpp/music.js'

test('ACE Music keeps the caption separate from sectioned lyrics and sends native typed options', () => {
  const lyrics = '[Verse]\n窗外的雨\n\n[Chorus]\n落在水面'
  const options = Object.freeze({
    lyrics,
    duration_sec: 12.5,
    seed: 0,
    generate_score: false,
    sampler_mode: 'ab3',
  })
  const body = musicBody('server-id', 'Warm folk duet', options)
  expect(JSON.parse(JSON.stringify(body))).toEqual({
    model: 'server-id',
    request: { text: 'Warm folk duet', options },
  })
})

test('instrumental requests explicitly clear lyrics without pinning unspecified model defaults', () => {
  for (const options of [{}, { lyrics: '' }]) {
    expect(musicBody('m', 'Piano trio', Object.freeze(options))).toEqual({
      model: 'm',
      request: { text: 'Piano trio', options: { lyrics: '' } },
    })
  }
})

test('rejects missing inputs and semantic-only output before an audio request', () => {
  expect(() => musicBody('', 'Piano', {})).toThrow(/model/)
  expect(() => musicBody('m', '  ', { lyrics: 'Verse' })).toThrow(/description/)
  expect(() => musicBody('m', 'Piano', { lyrics: false })).toThrow(/lyrics/)
  expect(() => musicBody('m', 'Piano', { stop_after: 'semantic' })).toThrow(/audio/)
})
