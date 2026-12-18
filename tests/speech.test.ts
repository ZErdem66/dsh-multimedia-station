import { expect, test } from 'vitest'
import { speechBody } from '../src/audiocpp/speech.js'

// Synthetic payload: upload validation is performed before building the body.
const wav = 'UklGRg=='
const index = (options: Record<string, unknown>) =>
  speechBody('index_tts2', 'registered', '你好', wav, 'ignored', options)
test('Drama keeps event tags and resolves the live reference transcript exactly once', () => {
  const opts = Object.freeze({
    reference_text: 'old',
    seed: 0,
    skip_empty_chunks: false,
    text_chunk_mode: 'tag_aware',
  })
  const text = '<|speaker:0|> [laughs] Hi!'
  expect(speechBody('fish_drama3', 'id', text, wav, ' new ', opts)).toEqual({
    model: 'id',
    input: text,
    voice_ref: { type: 'base64', data: wav },
    reference_text: 'new',
    response_format: 'wav',
    options: { seed: 0, skip_empty_chunks: false, text_chunk_mode: 'tag_aware' },
  })
  expect(speechBody('fish_drama3', 'id', text, wav, '', opts).reference_text).toBe('old')
  expect(() => speechBody('fish_drama3', 'id', text, wav, ' ', {})).toThrow(/transcript/)
})
test('Index ignores reference transcripts and activates emotion text without mutating the draft', () => {
  const opts = Object.freeze({ emotion_text: '高兴', emotion_alpha: 0, do_sample: false })
  expect(index(opts)).toEqual({
    model: 'registered',
    input: '你好',
    response_format: 'wav',
    voice_ref: { type: 'base64', data: wav },
    options: { ...opts, use_emotion_text: true },
  })
  expect(index({ emotion_vector: '0, 1,0,0,0,0,0,0' }).options).toEqual({
    emotion_vector: '0,1,0,0,0,0,0,0',
  })
})
test('rejects invalid or conflicting Index emotion controls and invalid sampling bounds', () => {
  for (const emotion_vector of ['1,2,3', '1,2,,4,5,6,7,8', '1,2,3,4,5,6,7,1e400'])
    expect(() => index({ emotion_vector })).toThrow(/emotion_vector/)
  expect(() => index({ emotion_text: 'calm', emotion_vector: '1,2,3,4,5,6,7,8' })).toThrow(
    /emotion_text/,
  )
  for (const opts of [
    { emotion_alpha: 1.01 },
    { top_p: 0 },
    { temperature: 0 },
    { duration_scale: -1 },
  ])
    expect(() => index(opts)).toThrow()
})
test('rejects unsupported providers, non-inline references and file-bearing request overrides', () => {
  expect(() => speechBody('unknown', 'id', 'hi', wav, '', {})).toThrow(/family/)
  for (const ref of ['', 'data:audio/wav;base64,UklGRg==', 'ref.wav'])
    expect(() => speechBody('index_tts2', 'id', 'hi', ref, '', {})).toThrow(/WAV/)
  for (const key of [
    'references',
    'multi_reference_cond',
    'previous_takes',
    'previous_takes_file',
    'voice_ref',
    'model',
    'encode_reference_only',
  ])
    expect(() => speechBody('fish_drama3', 'id', 'hi', wav, 'test', { [key]: 'x' })).toThrow(
      /option/,
    )
})
