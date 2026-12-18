// Request-only allowlists: a speech request may not supply server paths, history
// descriptors, session settings or an alternative model/voice.
const common = [
  'seed',
  'max_tokens',
  'text_chunk_size',
  'text_chunk_mode',
  'temperature',
  'top_p',
  'top_k',
]
const drama = new Set([
  ...common,
  'reference_text',
  'skip_empty_chunks',
  'postprocess_output',
  'duration_sec',
])
const index = new Set([
  ...common,
  'language',
  'emotion_alpha',
  'emotion_vector',
  'use_emotion_text',
  'emotion_text',
  'use_random_emotion',
  'interval_silence_ms',
  'do_sample',
  'trim_tail_noise',
  'length_penalty',
  'num_beams',
  'repetition_penalty',
  'text_chunk_tokens',
  'text_normalization',
  'duration_scale',
])

function emotion(options: Record<string, unknown>) {
  const { emotion_alpha: alpha, emotion_text: text, emotion_vector: vector } = options
  if (
    alpha !== undefined &&
    (typeof alpha !== 'number' || !Number.isFinite(alpha) || alpha < 0 || alpha > 1)
  )
    throw Error('emotion_alpha must be between 0 and 1')
  if (text !== undefined) {
    if (typeof text !== 'string') throw Error('Expected emotion_text string')
    if (text.trim()) options.use_emotion_text = true
    else delete options.emotion_text
  }
  if (vector !== undefined) {
    if (typeof vector !== 'string') throw Error('Expected emotion_vector string')
    if (!vector.trim()) {
      delete options.emotion_vector
      return
    }
    if (options.use_emotion_text) throw Error('Choose either emotion_text or emotion_vector')
    const parts = vector.split(',').map((v) => v.trim())
    if (
      parts.length !== 8 ||
      parts.some(
        (v) => !/^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i.test(v) || !Number.isFinite(Number(v)),
      )
    )
      throw Error('emotion_vector requires eight comma-separated finite numbers')
    options.emotion_vector = parts.join(',')
  }
}

/** Single-reference, complete WAV speech. Caller validates upload bytes and model schema. */
export function speechBody(
  family: string,
  model: string,
  text: string,
  wav: string,
  transcript: string,
  options: Record<string, unknown>,
): Record<string, unknown> {
  if (family !== 'fish_drama3' && family !== 'index_tts2') throw Error('Unsupported speech family')
  if (!model.trim() || !text.trim()) throw Error('Model and input are required')
  if (
    !wav ||
    wav.length % 4 !== 0 ||
    /[^A-Za-z0-9+/=]/.test(wav) ||
    (wav.indexOf('=') !== -1 && !/^[A-Za-z0-9+/]+={1,2}$/.test(wav))
  )
    throw Error('Expected base64 WAV reference')
  const allowed = family === 'fish_drama3' ? drama : index
  const request: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(options)) {
    if (
      !allowed.has(key) ||
      !(
        typeof value === 'string' ||
        typeof value === 'boolean' ||
        (typeof value === 'number' && Number.isFinite(value))
      )
    )
      throw Error(`Unsupported speech option: ${key}`)
    request[key] = value
  }
  const body: Record<string, unknown> = {
    model,
    input: text,
    voice_ref: { type: 'base64', data: wav },
    response_format: 'wav',
  }
  if (family === 'fish_drama3') {
    const reference =
      transcript.trim() ||
      (typeof request.reference_text === 'string' ? request.reference_text.trim() : '')
    if (!reference) throw Error('Drama 3 requires a reference transcript in reference mode')
    body.reference_text = reference
    delete request.reference_text
  } else {
    emotion(request)
    for (const key of ['temperature', 'duration_scale', 'top_p']) {
      const value = request[key]
      if (
        value !== undefined &&
        (typeof value !== 'number' || value <= 0 || (key === 'top_p' && value > 1))
      )
        throw Error(`Invalid ${key}`)
    }
  }
  if (Object.keys(request).length) body.options = request
  return body
}
