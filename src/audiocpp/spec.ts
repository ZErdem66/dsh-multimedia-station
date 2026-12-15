import {
  type Field,
  issue,
  type ModelSchema,
  object,
  type Scope,
  type Semantic,
  scopes,
} from '../shared/parameters.js'

const common = new Map<string, Semantic>([
  ['seed', 'seed'],
  ['duration_sec', 'duration'],
  ['lyrics', 'lyrics'],
  ['instruct', 'instruction'],
  ['reference_text', 'transcript'],
  ['language', 'language'],
])
const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string') : []
// Named v1 framework presets, verified against audio.cpp 0.9.8 CLI option help.
const namedChoices = new Map<string, string[]>([
  ['weight_type_full', ['native', 'f32', 'f16', 'bf16', 'q8_0']],
  ['weight_type_conv', ['native', 'f32', 'f16']],
  ['text_chunk_mode_full', ['word_budget', 'tag_aware', 'japanese', 'endline']],
])
function parseField(
  scope: Scope,
  raw: unknown,
  overlay: ReadonlyMap<string, Semantic>,
): Field | undefined {
  if (!object(raw)) return
  const { name, type, description, required, min, max, values } = raw
  if (
    typeof name !== 'string' ||
    !name.trim() ||
    ['__proto__', 'constructor', 'prototype'].includes(name)
  )
    return
  if (type !== 'int' && type !== 'float' && type !== 'bool' && type !== 'string' && type !== 'enum')
    return
  if (required !== undefined && typeof required !== 'boolean') return
  const field: Field = {
    scope,
    name,
    type,
    description: typeof description === 'string' ? description : '',
    required: required === true,
  }
  if (type === 'enum') {
    const list =
      values === undefined && typeof raw.preset === 'string' ? namedChoices.get(raw.preset) : values
    const choices = strings(list)
    if (!Array.isArray(list) || !choices.length || choices.length !== list.length) return
    field.values = [...new Set(choices)]
  }
  if (type === 'int' || type === 'float') {
    if (min !== undefined) {
      if (typeof min !== 'number' || !Number.isFinite(min)) return
      field.min = min
    }
    if (max !== undefined) {
      if (typeof max !== 'number' || !Number.isFinite(max)) return
      field.max = max
    }
    if (field.min !== undefined && field.max !== undefined && field.min > field.max) return
  }
  const semantic = overlay.get(`${scope}.${name}`) ?? common.get(name)
  if (semantic) field.semantic = semantic
  return field
}
export function parseSpec(
  raw: unknown,
  overlay: ReadonlyMap<string, Semantic> = new Map(),
): ModelSchema {
  if (
    !object(raw) ||
    (raw.schema_version !== undefined && raw.schema_version !== 1) ||
    typeof raw.family !== 'string' ||
    !raw.family.trim() ||
    !object(raw.options)
  )
    throw new Error('Expected audio.cpp model_specs v1: family + options')
  const fields: Field[] = [],
    warnings: string[] = []
  for (const scope of scopes) {
    const entries = raw.options[scope]
    if (entries === undefined) continue
    if (!Array.isArray(entries)) throw new Error(`options.${scope}: expected array`)
    const seen = new Set<string>()
    for (const [index, entry] of entries.entries()) {
      const field = parseField(scope, entry, overlay)
      if (!field || !object(entry)) {
        warnings.push(
          `${scope}.${object(entry) && typeof entry.name === 'string' ? entry.name : index}: unsupported field`,
        )
        continue
      }
      if (seen.has(field.name)) throw new Error(`${scope}.${field.name}: duplicate`)
      seen.add(field.name)
      const value = entry.default
      if (value !== undefined) {
        if (
          (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'string') &&
          !issue(field, value)
        )
          field.default = value
        else warnings.push(`${scope}.${field.name}: invalid default`)
      }
      fields.push(field)
    }
  }
  const tasks = strings(raw.tasks),
    modes = strings(raw.modes)
  const capabilities = new Set(
    object(raw.capabilities) ? Object.values(raw.capabilities).flatMap(strings) : [],
  )
  for (const [id, cap] of [
    ['music', 'audio.music'],
    ['tts', 'audio.tts'],
    ['clone', 'audio.tts.reference'],
    ['design', 'audio.tts.design'],
  ] as const)
    if (tasks.includes(id)) capabilities.add(cap)
  if (capabilities.has('voice_design')) capabilities.add('audio.tts.design')
  if (capabilities.has('speaker_reference') && tasks.includes('tts'))
    capabilities.add('audio.tts.reference')
  return {
    family: raw.family,
    title: typeof raw.display_name === 'string' ? raw.display_name : raw.family,
    tasks,
    modes,
    capabilities: [...capabilities],
    fields,
    warnings,
  }
}
