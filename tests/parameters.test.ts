import { expect, test } from 'vitest'
import { parseSpec } from '../src/audiocpp/spec.js'
import { createPreview } from '../src/client/preview.js'
import { evaluate, update } from '../src/shared/parameters.js'

const spec = {
  schema_version: 1,
  family: 'demo',
  tasks: ['tts', 'clone'],
  modes: ['offline'],
  capabilities: { design: ['voice_design'] },
  options: {
    load: [{ name: 'scale', type: 'float', min: 0, max: 2 }],
    session: [{ name: 'cache', type: 'bool', default: true }],
    request: [
      { name: 'scale', type: 'int', min: 1, max: 5, default: 2 },
      { name: 'style', type: 'enum', values: ['dry', 'wet'] },
      { name: 'hint', type: 'string', required: true },
    ],
  },
}
const model = parseSpec(spec, new Map([['request.hint', 'instruction']]))
test('maps tasks, capabilities and scoped semantic overlay', () => {
  expect(model.capabilities).toEqual(
    expect.arrayContaining(['audio.tts.reference', 'audio.tts.design']),
  )
  expect(model.fields.at(-1)?.semantic).toBe('instruction')
  expect(() => parseSpec({ ...spec, schema_version: 2 })).toThrow()
  expect(() => parseSpec({ ...spec, options: { load: {} } })).toThrow()
  expect(() =>
    parseSpec({
      ...spec,
      options: { request: [...spec.options.request, ...spec.options.request] },
    }),
  ).toThrow()
})
test('rejects invalid drafts while retaining stale fields without forwarding them', () => {
  const preset = {
    load: { scale: 3 },
    request: { hint: ' ', scale: 1.5, style: 'retired', unknown: 7 },
    session: { cache: 0 },
  }
  const r = evaluate(model, preset)
  expect(r.overrides).toBeNull()
  expect(Object.fromEntries(r.errors)).toEqual({
    'load.scale': 'range',
    'request.scale': 'int',
    'request.hint': 'required',
    'request.style': 'enum',
    'session.cache': 'bool',
  })
  expect(r.unknown).toEqual(['request.unknown'])
  expect(preset.request.style).toBe('retired')
})
test('explicit defaults and false survive upgrades, reset follows the new default', () => {
  const preset = {
    request: { scale: 2, hint: 'speak', removed: 1 },
    session: { cache: false },
    load: { scale: 0 },
  }
  const field = model.fields.find((f) => f.scope === 'request' && f.name === 'scale')
  if (!field) throw new Error('missing scale')
  const next = {
    ...model,
    fields: model.fields.map((f) => (f === field ? { ...f, default: 4 } : f)),
  }
  expect(evaluate(next, preset).overrides).toEqual({
    request: { scale: 2, hint: 'speak' },
    session: { cache: false },
    load: { scale: 0 },
  })
  const reset = update(preset, field, undefined)
  expect(evaluate(next, reset).effective.request?.scale).toBe(4)
  expect(evaluate(next, reset).overrides?.request).toEqual({ hint: 'speak' })
  expect(reset.request?.removed).toBe(1)
})
test('unsupported options and malformed defaults stay out of normalized values', () => {
  const result = parseSpec({
    ...spec,
    options: {
      request: [
        { name: 'vector', type: 'tensor' },
        { name: 'seed', type: 'int', default: '42' },
        { name: '__proto__', type: 'string' },
      ],
    },
  })
  expect(result.warnings).toHaveLength(3)
  expect(evaluate(result, { request: { vector: [] } }).effective).toEqual({})
})
test('offline preview edits a typed override, reports invalid presets and recovers', () => {
  const state: unknown[] = []
  let cursor = 0
  type Control = {
    value: string
    onChange: (e: { currentTarget: { value: string } }) => void
    onClick: () => void
  }
  const controls = new Map<string, Control>()
  const Preview = createPreview({
    useState<T>(initial: T) {
      const key = cursor++
      if (!(key in state)) state[key] = initial
      return [
        state[key] as T,
        (v: T) => {
          state[key] = v
        },
      ]
    },
    createElement(tag, props, ...children) {
      if (props)
        controls.set(String(tag === 'button' ? children[0] : props['aria-label']), props as Control)
    },
  })
  const render = () => {
    cursor = 0
    controls.clear()
    Preview({ t: (k) => k })
  }
  function change(key: string, value: string) {
    controls.get(key)?.onChange({ currentTarget: { value } })
    render()
  }
  function click(key: string) {
    controls.get(key)?.onClick()
    render()
  }
  render()
  change('audio.cpp model_specs JSON', JSON.stringify(spec))
  click('specApply')
  expect(controls.get('request.scale')?.value).toBe('2')
  change('request.hint', 'sample')
  change('request.scale', '3')
  change('session.cache', 'false')
  expect(JSON.parse(controls.get('specOutput')?.value ?? 'null')).toEqual({
    request: { hint: 'sample', scale: 3 },
    session: { cache: false },
  })
  change('specPreset', '{"request":{"scale":9,"hint":"ok","removed":true}}')
  click('specRestore')
  expect(controls.has('specOutput')).toBe(false)
  change('request.scale', '5')
  expect(controls.get('specPreset')?.value).toContain('removed')
  expect(controls.get('specOutput')?.value).not.toContain('removed')
})

test('unversioned family options resolve shared enums and respect explicit choices', () => {
  const parsed = parseSpec({
    family: 'sample',
    packages: [{ variant: 'first' }, { variant: 'second' }],
    options: {
      session: [
        { name: 'a', type: 'enum', preset: 'weight_type_full' },
        { name: 'b', type: 'enum', preset: 'weight_type_conv' },
      ],
      request: [
        { name: 'mode', type: 'enum', preset: 'text_chunk_mode_full' },
        { name: 'explicit', type: 'enum', values: ['local'], preset: 'text_chunk_mode_full' },
        { name: 'unused', type: 'enum', preset: 'unknown' },
      ],
    },
  })
  expect(parsed.fields.map((f) => f.values)).toEqual([
    ['native', 'f32', 'f16', 'bf16', 'q8_0'],
    ['native', 'f32', 'f16'],
    ['word_budget', 'tag_aware', 'japanese', 'endline'],
    ['local'],
  ])
  expect(parsed.warnings).toHaveLength(1)
  expect(evaluate(parsed, { session: { b: 'bf16' } }).overrides).toBeNull()
  expect(evaluate(parsed, { request: { unused: 'no' } }).overrides).toEqual({})
})
