import { parseSpec } from '../audiocpp/spec.js'
import {
  evaluate,
  type Field,
  type ModelSchema,
  object,
  type Preset,
  scopes,
  update,
} from '../shared/parameters.js'

interface ReactApi {
  createElement: (
    tag: string | ((...args: never[]) => unknown),
    props: Record<string, unknown> | null,
    ...children: unknown[]
  ) => unknown
  useState: <T>(initial: T) => [T, (value: T) => void]
}
type Change = { currentTarget: { value: string } }
export const enPreview = {
  specTitle: 'Model parameters · Offline preview',
  specHelp:
    'Paste audio.cpp v1 JSON. Editing stays in this tab. Reapply a spec to check your current preset.',
  specApply: 'Apply specification',
  specPreset: 'Preset JSON (load / session / request)',
  specRestore: 'Import preset',
  specReset: 'Reset',
  specOutput: 'Validated overrides',
  specOld: 'Retained but excluded',
  specInvalid: 'Check the highlighted fields',
  specDefault: 'Default',
  specLoad: 'Load',
  specSession: 'Session',
  specRequest: 'Request',
}
export const zhPreview = {
  specTitle: '模型参数 · 离线预览',
  specHelp: '粘贴 audio.cpp v1 规范 JSON。编辑仅在当前标签页生效，重新应用规范可检查现有预设。',
  specApply: '应用规范',
  specPreset: '预设 JSON（load / session / request）',
  specRestore: '导入预设',
  specReset: '重置',
  specOutput: '已校验的覆盖值',
  specOld: '已保留但不参与提交',
  specInvalid: '请检查标记的参数',
  specDefault: '默认',
  specLoad: '加载',
  specSession: '会话',
  specRequest: '请求',
}
export function createPreview({ createElement: h, useState }: ReactApi) {
  return function Preview({
    t,
    compact,
    initialSpec,
    initialPreset = {},
    onEdit,
  }: {
    t: (key: string) => string
    compact?: boolean
    initialSpec?: unknown
    initialPreset?: Preset
    onEdit?: (p: Preset) => void
  }) {
    const [source, setSource] = useState(''),
      [model, setModel] = useState<ModelSchema | null>(initialSpec ? parseSpec(initialSpec) : null),
      [draft, setDraft] = useState<Preset>(initialPreset),
      [error, setError] = useState(''),
      [text, setText] = useState(JSON.stringify(initialPreset, null, 2))
    const button = (label: string, onClick: () => void, disabled = false) =>
      h('button', { className: 'image-studio-button', type: 'button', onClick, disabled }, t(label))
    const area = (label: string, value: string, set: (value: string) => void) =>
      h('textarea', {
        className: 'image-studio-input',
        rows: 4,
        'aria-label': label,
        placeholder: label,
        value,
        onChange: (e: Change) => set(e.currentTarget.value),
      })
    function apply(importPreset: boolean) {
      try {
        if (importPreset) {
          const raw: unknown = JSON.parse(text)
          if (!object(raw) || scopes.some((s) => Object.hasOwn(raw, s) && !object(raw[s])))
            throw new Error(t('specPreset'))
          setDraft(raw)
          onEdit?.(raw)
        } else setModel(parseSpec(JSON.parse(source)))
        setError('')
      } catch (e) {
        setError(String(e))
      }
    }
    const result = model ? evaluate(model, draft) : null
    function render(field: Field) {
      const key = `${field.scope}.${field.name}`
      const group = draft[field.scope] ?? {},
        explicit = Object.hasOwn(group, field.name),
        value = explicit ? group[field.name] : field.default
      const issue = result?.errors.get(key),
        numeric = field.type === 'int' || field.type === 'float'
      const set = (v: unknown) => {
        const next = update(draft, field, v)
        setDraft(next)
        onEdit?.(next)
        setText(JSON.stringify(next, null, 2))
      }
      const props = {
        className: 'image-studio-input',
        'aria-label': key,
        'aria-invalid': !!issue,
        value: value === undefined ? '' : String(value),
        onChange: (event: Change) => {
          const v = event.currentTarget.value
          set(numeric && v !== '' ? Number(v) : field.type === 'bool' ? v === 'true' : v)
        },
      }
      const choices = field.type === 'bool' ? ['true', 'false'] : field.values
      const control = choices
        ? h(
            'select',
            { ...props, className: 'image-studio-select' },
            !choices.includes(props.value) &&
              h('option', { disabled: true, value: props.value }, props.value || '—'),
            ...choices.map((v) => h('option', { key: v, value: v }, v)),
          )
        : field.type === 'string' &&
            ['lyrics', 'instruction', 'transcript'].includes(field.semantic ?? '')
          ? h('textarea', { ...props, rows: 3 })
          : h('input', {
              ...props,
              type: numeric ? 'number' : 'text',
              step: field.type === 'int' ? 1 : 'any',
              min: field.min,
              max: field.max,
            })
      return h(
        'div',
        { key, className: 'image-studio-cell' },
        h(
          'div',
          { className: 'image-studio-line' },
          field.name,
          field.required ? ' *' : '',
          button('specReset', () => set(undefined), !explicit),
        ),
        control,
        h(
          'small',
          { className: 'image-studio-muted' },
          field.description,
          ' ',
          field.default !== undefined ? `${t('specDefault')}: ${String(field.default)}` : '',
          numeric ? ` [${field.min ?? '−∞'}, ${field.max ?? '∞'}]` : '',
        ),
        issue &&
          h(
            'span',
            { role: 'alert', className: 'image-studio-notice', 'data-tone': 'error' },
            `${key}: ${issue}`,
          ),
      )
    }
    if (compact && model)
      return h('div', { className: 'image-studio-row' }, ...model.fields.map(render))
    return h(
      'details',
      { className: 'image-studio-details image-studio-connection' },
      h('summary', null, t('specTitle')),
      h(
        'div',
        { className: 'image-studio-row' },
        !initialSpec && h('small', null, t('specHelp')),
        !initialSpec && area('audio.cpp model_specs JSON', source, setSource),
        !initialSpec && button('specApply', () => apply(false)),
        error && h('p', { role: 'alert' }, error),
        model &&
          result &&
          h(
            'div',
            { className: 'image-studio-row' },
            h('strong', null, model.title),
            h(
              'small',
              null,
              [model.family, ...model.tasks, ...model.modes, ...model.capabilities].join(' · '),
            ),
            area(t('specPreset'), text, setText),
            button('specRestore', () => apply(true)),
            model.warnings.length > 0 && h('p', { role: 'alert' }, model.warnings.join('; ')),
            result.unknown.length > 0 &&
              h('p', { role: 'alert' }, `${t('specOld')}: ${result.unknown.join(', ')}`),
            ...scopes.map((scope) => {
              const fields = model.fields.filter((f) => f.scope === scope)
              return (
                fields.length > 0 &&
                h(
                  'details',
                  { key: scope },
                  h(
                    'summary',
                    null,
                    t({ load: 'specLoad', session: 'specSession', request: 'specRequest' }[scope]),
                    ` (${fields.length})`,
                  ),
                  h('div', { className: 'image-studio-row' }, ...fields.map(render)),
                )
              )
            }),
            result.overrides
              ? area(t('specOutput'), JSON.stringify(result.overrides, null, 2), () => {})
              : h('p', { role: 'alert' }, t('specInvalid')),
          ),
      ),
    )
  }
}
