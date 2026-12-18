import type { Profile } from '../audiocpp/host.js'
import type { Preset } from '../shared/parameters.js'
import { createComposer, enCompose, zhCompose } from './composer.js'
import { createPreview } from './preview.js'

interface Status {
  phase: string
  activeId: string
  pending: number
  logs: string[]
}
interface Data {
  servers: string[]
  roots: string[]
  server: string
  minutes: number
  dir: string
  profiles: (Profile & { online: boolean })[]
  status: Status
  catalog?: {
    devices: { backend: string; index: number; description: string; id: string }[]
    loaders: Record<string, Record<string, string[]>>
  }
}
const empty: Profile = {
  id: '',
  name: '',
  path: '',
  family: '',
  task: '',
  mode: 'offline',
  device: '',
  options: {},
}
const tasksByPage = { music: ['gen'], speech: ['tts', 'clon', 'vdes'] }
type Workload = keyof typeof tasksByPage
export const enAudio = {
  ...enCompose,
  audioShared: 'Shared server',
  audioEmpty: 'No profiles yet. Save and detect the server to add one.',
  audioDetectHint: 'Save and detect to edit profiles.',

  audioTitle: 'Local audio · audio.cpp',
  audioRefresh: 'Refresh',
  audioDetect: 'Save and detect',
  audioDevice: 'Device',
  audioFamily: 'Family',
  audioTask: 'Task',
  audioMode: 'Mode',
  audioName: 'Profile name',
  audioPath: 'GGUF file or package folder',
  audioIdle: 'Stop after idle minutes (0 = keep running)',
  audioSave: 'Save profile',
  audioRemove: 'Remove profile',
  audioEdit: 'Edit / relocate',
  audioNew: 'New profile',
  audioStart: 'Start',
  audioStop: 'Stop server',
  audioOffline: 'Offline',
  audioHelp:
    'Approve local paths in trust.json under this private folder (servers and roots arrays), then refresh.',
  audioReady: 'Ready · weights load on first request',
  audioLoad: 'Load parameter form',
  audioStopped: 'Stopped',
  audioBusy: 'Working…',
}
export const zhAudio = {
  ...zhCompose,
  audioShared: '共享服务',
  audioEmpty: '暂无档案。请先保存并探测服务，再添加档案。',
  audioDetectHint: '编辑档案前请先保存并探测。',

  audioTitle: '本地音频 · audio.cpp',
  audioRefresh: '刷新',
  audioDetect: '保存并探测',
  audioDevice: '设备',
  audioFamily: '模型家族',
  audioTask: '任务',
  audioMode: '模式',
  audioName: '档案名称',
  audioPath: 'GGUF 文件或模型包目录',
  audioIdle: '空闲停止分钟数（0 为常驻）',
  audioSave: '保存档案',
  audioRemove: '移除档案',
  audioEdit: '编辑 / 重新定位',
  audioNew: '新建档案',
  audioStart: '启动',
  audioStop: '停止服务',
  audioOffline: '离线',
  audioHelp:
    '请在以下私有目录的 trust.json 设置获准程序 servers 和模型根目录 roots 两个数组，再刷新。',
  audioReady: '服务就绪 · 首次请求时加载权重',
  audioLoad: '载入参数表单',
  audioStopped: '已停止',
  audioBusy: '处理中…',
}
export function createAudioPanel(
  React: Parameters<typeof createPreview>[0] & {
    useEffect: (callback: () => undefined | (() => void), deps: unknown[]) => void
  },
) {
  const Composer = createComposer(React),
    Preview = createPreview(React),
    { createElement: h, useState, useEffect } = React
  return function AudioPanel({
    post,
    t,
    referencePick,
    sessionId,
    workload,
    visible,
  }: {
    referencePick?: import('./library.js').Reference
    sessionId?: string
    workload: Workload
    visible: boolean
    post: (path: string, data: unknown) => Promise<unknown>
    t: (k: string) => string
  }) {
    const [data, setData] = useState<Data | null>(null),
      [status, setStatus] = useState<Status | null>(null),
      [changed, setChanged] = useState(false),
      [busy, setBusy] = useState(false),
      [error, setError] = useState(''),
      [server, setServer] = useState(''),
      [minutes, setMinutes] = useState('10'),
      [draft, setDraft] = useState(empty),
      [spec, setSpec] = useState<unknown>(null)
    async function run(action: string, extra: object = {}) {
      setBusy(true)
      setError('')
      try {
        const result = (await post('/audio', { action, ...extra })) as Data & { spec: unknown }
        if (action === 'spec') {
          setSpec(result.spec)
          return
        }
        setData(result)
        setStatus(result.status)
        if (!changed || action === 'configure') {
          setServer(result.server || result.servers[0] || '')
          setMinutes(String(result.minutes))
          setChanged(false)
        }
        if (['configure', 'save', 'remove'].includes(action)) {
          setDraft(empty)
          setSpec(null)
        }
      } catch (e) {
        setError(String(e))
      } finally {
        setBusy(false)
      }
    }
    useEffect(() => {
      if (visible) void run('read')
      return undefined
    }, [visible])
    useEffect(() => {
      if (!visible || busy || !status?.activeId) return
      let active = true
      const timer = setInterval(() => {
        void post('/audio', { action: 'status' })
          .then((x) => {
            if (active) setStatus(x as Status)
          })
          .catch((e) => {
            if (active) setError(String(e))
          })
      }, 3000)
      return () => {
        active = false
        clearInterval(timer)
      }
    }, [visible, busy, post, status?.activeId])
    const button = (key: string, click: () => void, disabled = false) =>
      h(
        'button',
        {
          className: 'image-studio-button',
          type: 'button',
          disabled: busy || disabled,
          onClick: click,
        },
        t(key),
      )
    const field = (
      label: string,
      value: string,
      change: (s: string) => void,
      list?: string[][],
    ) => {
      const props = {
        className: list ? 'image-studio-select' : 'image-studio-input',
        value,
        disabled: busy,
        onChange: (e: { currentTarget: { value: string } }) => change(e.currentTarget.value),
      }
      return h(
        'label',
        { className: 'image-studio-cell' },
        label,
        list
          ? h(
              'select',
              props,
              h('option', { value: '' }, '—'),
              ...list.map(([id, name]) => h('option', { key: id, value: id }, name ?? id)),
            )
          : h('input', props),
      )
    }
    const accepts = (task: string) => tasksByPage[workload].includes(task)
    const profiles = data?.profiles.filter((p) => accepts(p.task)) ?? []
    const cat = data?.catalog,
      tasks = cat?.loaders[draft.family] ?? {},
      modes = tasks[draft.task] ?? []
    const line = (...items: unknown[]) => h('div', { className: 'image-studio-line' }, ...items)
    return h(
      'div',
      { className: 'image-studio-row' },
      error && h('p', { role: 'alert' }, error),
      h(Composer, {
        referencePick,
        sessionId,
        profiles,
        workload,
        t,
        visible,
        post,
        onStatus: setStatus,
      }),
      h(
        'details',
        { className: 'image-studio-details' },
        h('summary', null, t('audioManage')),
        h(
          'div',
          { className: 'image-studio-row' },
          h(
            'div',
            { className: 'image-studio-card' },
            h('strong', null, t('audioTitle'), ' · ', t('audioShared')),
            line(
              button('audioRefresh', () => run('read')),
              button('audioStop', () => run('stop'), !status?.activeId),
              busy ? t('audioBusy') : null,
            ),

            status &&
              h(
                'div',
                null,
                status.phase === 'ready'
                  ? t('audioReady')
                  : status.phase === 'stopped'
                    ? t('audioStopped')
                    : status.phase,
                ' ',
                data?.profiles.find((x) => x.id === status.activeId)?.name,
              ),
            status &&
              status.logs.length > 0 &&
              h(
                'pre',
                { style: { maxHeight: 180, overflow: 'auto', whiteSpace: 'pre-wrap' } },
                status.logs.join('\n'),
              ),
            data &&
              h(
                'div',
                { className: 'image-studio-row' },
                h('small', { style: { overflowWrap: 'anywhere' } }, t('audioHelp'), ' ', data.dir),
                field(
                  'audiocpp_server',
                  server,
                  (v) => {
                    setChanged(true)
                    setServer(v)
                  },
                  data.servers.map((s) => [s]),
                ),
                field(t('audioIdle'), minutes, (v) => {
                  setChanged(true)
                  setMinutes(v)
                }),
                button(
                  'audioDetect',
                  () => run('configure', { server, minutes: Number(minutes) }),
                  !server || !minutes.trim(),
                ),
                !cat && profiles.length > 0 && h('small', null, t('audioDetectHint')),
              ),
          ),
          data &&
            profiles.length === 0 &&
            h('p', { className: 'image-studio-muted' }, t('audioEmpty')),
          ...profiles.map((p) =>
            h(
              'div',
              { className: 'image-studio-card', key: p.id },
              h('strong', null, p.name, p.online ? '' : ` · ${t('audioOffline')}`),
              h(
                'small',
                { style: { overflowWrap: 'anywhere' } },
                p.family,
                ' · ',
                p.task,
                ' · ',
                p.path,
              ),
              line(
                button('audioStart', () => run('start', { id: p.id }), !p.online),
                button(
                  'audioEdit',
                  () => {
                    setDraft(p)
                    setSpec(null)
                  },
                  !cat,
                ),
                button('audioRemove', () => run('remove', { id: p.id })),
              ),
            ),
          ),
          cat &&
            h(
              'div',
              { className: 'image-studio-row' },
              button('audioNew', () => {
                setDraft(empty)
                setSpec(null)
              }),
              field(t('audioName'), draft.name, (name) => setDraft({ ...draft, name })),
              field(t('audioPath'), draft.path, (path) => setDraft({ ...draft, path })),
              h('small', { style: { overflowWrap: 'anywhere' } }, data?.roots.join(' · ')),
              field(
                t('audioDevice'),
                draft.device,
                (device) => setDraft({ ...draft, device }),
                cat.devices.map((d) => [d.id, `${d.backend} ${d.index} · ${d.description}`]),
              ),
              field(
                t('audioFamily'),
                draft.family,
                (family) => {
                  setDraft({ ...draft, family, task: '', options: {} })
                  setSpec(null)
                },
                Object.keys(cat.loaders)
                  .filter((f) => Object.keys(cat.loaders[f] ?? {}).some(accepts))
                  .sort()
                  .map((s) => [s]),
              ),
              field(
                t('audioTask'),
                draft.task,
                (task) => setDraft({ ...draft, task, mode: tasks[task]?.[0] ?? '' }),
                Object.keys(tasks)
                  .filter(accepts)
                  .map((s) => [s]),
              ),
              field(
                t('audioMode'),
                draft.mode,
                (mode) => setDraft({ ...draft, mode }),
                modes.map((s) => [s]),
              ),
              button('audioLoad', () => run('spec', { family: draft.family }), !draft.family),
              spec
                ? h(Preview, {
                    t,
                    initialSpec: spec,
                    initialPreset: draft.options,
                    onEdit: (options: Preset) => setDraft({ ...draft, options }),
                  })
                : null,
              button(
                'audioSave',
                () => run('save', { profile: draft }),
                !draft.name.trim() || !draft.path || !draft.device || !modes.includes(draft.mode),
              ),
            ),
        ),
      ),
    )
  }
}
