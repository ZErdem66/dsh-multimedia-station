export const scopes = ['load', 'session', 'request'] as const
export type Scope = (typeof scopes)[number]
export type Value = string | number | boolean
export type Preset = Partial<Record<Scope, Record<string, unknown>>>
export type Semantic = 'seed' | 'duration' | 'lyrics' | 'instruction' | 'transcript' | 'language'
export interface Field {
  scope: Scope
  name: string
  type: 'string' | 'int' | 'float' | 'enum' | 'bool'
  description: string
  required: boolean
  min?: number
  max?: number
  values?: string[]
  default?: Value
  semantic?: Semantic
}
export interface ModelSchema {
  family: string
  title: string
  tasks: string[]
  modes: string[]
  capabilities: string[]
  fields: Field[]
  warnings: string[]
}
export function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}
export function issue(field: Field, value: unknown) {
  if (value === undefined) return field.required ? 'required' : undefined
  switch (field.type) {
    case 'string':
      return typeof value !== 'string'
        ? 'string'
        : field.required && !value.trim()
          ? 'required'
          : undefined
    case 'bool':
      return typeof value !== 'boolean' ? 'bool' : undefined
    case 'enum':
      return typeof value === 'string' && field.values?.includes(value) ? undefined : 'enum'
    default:
      if (
        typeof value !== 'number' ||
        !Number.isFinite(value) ||
        (field.type === 'int' && !Number.isSafeInteger(value))
      )
        return field.type
      if (
        (field.min !== undefined && value < field.min) ||
        (field.max !== undefined && value > field.max)
      )
        return 'range'
  }
}
export function update(preset: Preset, field: Field, value: unknown): Preset {
  const group = { ...preset[field.scope] }
  if (value === undefined) delete group[field.name]
  else group[field.name] = value
  return { ...preset, [field.scope]: group }
}
/** Retain the caller's draft unchanged. Never serialize it as a provider request. */
export function evaluate(model: ModelSchema, preset: Preset) {
  const overrides: Preset = {},
    effective: Preset = {},
    errors = new Map<string, string>()
  const known = new Set<string>()
  for (const field of model.fields) {
    const { scope, name } = field,
      key = `${scope}.${name}`,
      group = preset[scope]
    known.add(key)
    const explicit = group !== undefined && Object.hasOwn(group, name)
    const value = explicit ? group[name] : field.default
    const problem = issue(field, value)
    if (problem) {
      errors.set(key, problem)
      continue
    }
    if (value === undefined) continue
    effective[scope] ??= {}
    effective[scope][name] = value
    if (explicit) {
      overrides[scope] ??= {}
      overrides[scope][name] = value
    }
  }
  const unknown: string[] = []
  for (const [scope, group] of Object.entries(preset)) {
    if (!scopes.some((s) => s === scope) || !object(group)) {
      unknown.push(scope)
      continue
    }
    for (const name of Object.keys(group))
      if (!known.has(`${scope}.${name}`)) unknown.push(`${scope}.${name}`)
  }
  return { effective, unknown, errors, overrides: errors.size ? null : overrides }
}
