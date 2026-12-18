import type { RecordItem } from '../audiocpp/generate.js'
import type { Voice } from '../audiocpp/voices.js'
import type { createComposer } from './composer.js'
export const enLibrary = {
  tab_library: 'Library',
  voiceBank: 'Voices',
  allMedia: 'All',
  searchMedia: 'Search titles, prompts or models',
  libraryEmpty: 'No matching items',
  voiceUse: 'Use for speech',
  voiceName: 'Voice name',
  voiceSave: 'Save voice',
  voiceRename: 'Rename',
  voiceDelete: 'Delete voice',
  confirmVoice: 'Delete this saved voice? The original recording will remain.',
  voiceConsent: 'I have permission to reuse this recording',
  voiceAdd: 'Add authorized WAV',
  voiceStored: 'Saved voices',
  voiceSaved: 'Voice saved',
  voiceScope: 'Works in this session · Voices shared in this profile',
}
export const zhLibrary: typeof enLibrary = {
  tab_library: '媒体库',
  voiceBank: '音色',
  allMedia: '全部',
  searchMedia: '搜索标题、提示词或模型',
  libraryEmpty: '没有匹配的作品',
  voiceUse: '用于语音',
  voiceName: '音色名称',
  voiceSave: '保存音色',
  voiceRename: '改名',
  voiceDelete: '删除音色',
  confirmVoice: '确定删除此音色？原始录音会保留。',
  voiceConsent: '我有权使用这段录音合成语音',
  voiceAdd: '添加授权 WAV',
  voiceStored: '已存音色',
  voiceSaved: '音色已保存',
  voiceScope: '作品仅显示本会话 · 音色在当前配置中共享',
}
export type Reference = { file?: File; voice?: Voice; transcript: string; sessionId: string }
interface ImageTask {
  sessionId: string
  taskId: string
  images: { path: string }[]
  prompt: string
  model: string
  createdAt: number
  outsideWorkspace: boolean
}
interface Props {
  visible: boolean
  sessionId: string
  post: (path: string, body: unknown) => Promise<unknown>
  request: (path: string) => Promise<unknown>
  t: (k: string) => string
  imageUrl: (id: string, i: number) => string
  edit: (path: string) => void
  reuse: (ref: Reference) => void
}
export async function blobFor(body: object) {
  const res = await fetch('/api/image-studio/audio', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.ok) throw Error(`HTTP ${res.status}`)
  return res.blob()
}
export function createLibrary(
  React: Parameters<typeof createComposer>[0],
  encode: (file: File) => Promise<string>,
) {
  const { createElement: h, useState, useEffect } = React
  return function Library({ visible, sessionId, post, request, t, imageUrl, edit, reuse }: Props) {
    const [voices, setVoices] = useState<Voice[]>([]),
      [images, setImages] = useState<ImageTask[]>([]),
      [audio, setAudio] = useState<RecordItem[]>([]),
      [query, search] = useState(''),
      [kind, filter] = useState('all'),
      [error, fail] = useState(''),
      [revision, refresh] = useState(0),
      [file, setFile] = useState<File | null>(null),
      [words, setWords] = useState(''),
      [name, setName] = useState(''),
      [consent, allow] = useState(false),
      [busy, block] = useState(false),
      [playing, play] = useState(''),
      [url, setUrl] = useState('')
    useEffect(() => {
      if (!visible || !sessionId) return
      let live = true
      fail('')
      void Promise.all([
        request(`/state?sessionId=${encodeURIComponent(sessionId)}`).then((x) => {
          if (live)
            setImages((x as { tasks: ImageTask[] }).tasks.filter((r) => r.sessionId === sessionId))
        }),
        post('/audio', { action: 'voices' }).then((x) => {
          if (live) setVoices((x as { items: Voice[] }).items)
        }),
        Promise.all(
          ['music', 'speech'].map((kind) => post('/audio', { action: 'history', kind, sessionId })),
        ).then((x) => {
          if (live)
            setAudio(
              (x as { items: RecordItem[] }[])
                .flatMap((r) => r.items)
                .filter((r) => r.status === 'succeeded'),
            )
        }),
      ]).catch((e) => {
        if (live) fail(String(e))
      })
      return () => {
        live = false
      }
    }, [visible, sessionId, revision, request, post])
    useEffect(
      () => () => {
        if (url) URL.revokeObjectURL(url)
      },
      [url],
    )
    async function run(fn: () => Promise<void>) {
      block(true)
      fail('')
      try {
        await fn()
      } catch (e) {
        fail(String(e))
      } finally {
        block(false)
      }
    }
    const button = (k: string, click: () => void, disabled = false) =>
      h(
        'button',
        {
          className: 'image-studio-button',
          type: 'button',
          onClick: click,
          disabled: busy || disabled,
        },
        t(k),
      )
    const field = (k: string, value: string, set: (v: string) => void) =>
      h(k === 'referenceWords' ? 'textarea' : 'input', {
        className: 'image-studio-input',
        'aria-label': t(k),
        placeholder: t(k),
        value,
        onChange: (e: { target: { value: string } }) => set(e.target.value),
      })
    const rows = [
      ...images.flatMap((r) =>
        r.images.map(
          (img, i) =>
            ({
              kind: 'image',
              id: `${r.taskId}-${i}`,
              title: r.prompt || img.path,
              model: r.model,
              time: r.createdAt,
              img,
              r,
              i,
            }) as const,
        ),
      ),
      ...audio.map(
        (r) =>
          ({ kind: r.kind, id: r.id, title: r.text, model: r.name, time: r.createdAt, r }) as const,
      ),
      ...voices.map(
        (r) =>
          ({
            kind: 'voice',
            id: r.id,
            title: r.name,
            model: r.transcript,
            time: r.createdAt,
            r,
          }) as const,
      ),
    ]
      .filter(
        (r) =>
          (kind === 'all' || r.kind === kind) &&
          `${r.title} ${r.model}`.toLowerCase().includes(query.trim().toLowerCase()),
      )
      .sort((a, b) => b.time - a.time)
    const labels = {
      all: 'allMedia',
      image: 'tab_image',
      music: 'tab_music',
      speech: 'tab_speech',
      voice: 'voiceBank',
    }
    return h(
      'div',
      { className: 'image-studio-row' },
      h('small', null, t('voiceScope')),
      field('searchMedia', query, search),
      h(
        'div',
        { className: 'image-studio-line' },
        ...Object.entries(labels).map(([key, label]) =>
          h(
            'button',
            {
              key,
              className: 'image-studio-button',
              'aria-pressed': kind === key,
              'data-variant': kind === key ? 'primary' : undefined,
              onClick: () => filter(key),
            },
            t(label),
          ),
        ),
        button('audioRefresh', () => refresh(revision + 1)),
      ),
      file
        ? h(
            'div',
            { className: 'image-studio-card' },
            h('strong', null, file.name),
            field('voiceName', name, setName),
            field('referenceWords', words, setWords),
            h(
              'label',
              null,
              h('input', { type: 'checkbox', checked: consent, onChange: () => allow(!consent) }),
              t('voiceConsent'),
            ),
            button(
              'voiceSave',
              () =>
                run(async () => {
                  await post('/audio', {
                    action: 'saveVoice',
                    authorized: consent,
                    name,
                    transcript: words,
                    wav: await encode(file),
                  })
                  setFile(null)
                  filter('voice')
                  search('')
                  refresh(revision + 1)
                }),
              !name.trim() || !words.trim() || !consent,
            ),
            button('clear', () => setFile(null)),
          )
        : h(
            'label',
            { className: 'image-studio-cell' },
            t('voiceAdd'),
            h('input', {
              type: 'file',
              accept: '.wav,audio/wav',
              style: { width: '100%' },
              onChange: (e: { target: HTMLInputElement }) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (!f) return
                if (f.size > 8388608 || f.size < 44) return fail(t('wavError'))
                setFile(f)
                setWords('')
                setName('')
                allow(false)
              },
            }),
          ),
      error && h('p', { role: 'alert' }, error),
      !rows.length && h('small', null, t('libraryEmpty')),
      ...rows.map((row) => {
        const { kind, id, title, model, time } = row
        const heading = h(
          'small',
          null,
          `${t(labels[kind])} · ${new Date(time).toLocaleString()} · ${model}`,
        )
        const card = (...children: unknown[]) =>
          h(
            'article',
            { key: `${kind}-${id}`, className: 'image-studio-card' },
            heading,
            h('strong', null, title),
            ...children,
          )
        if (row.kind === 'image') {
          const link = imageUrl(row.r.taskId, row.i)
          return card(
            h(
              'a',
              { href: link, target: '_blank', rel: 'noreferrer' },
              h('img', {
                src: link,
                alt: title,
                loading: 'lazy',
                style: { width: '100%', maxHeight: 200, objectFit: 'contain' },
              }),
            ),
            h(
              'div',
              { className: 'image-studio-line' },
              h('a', { href: link, download: row.img.path.split(/[\\/]/).pop() }, t('download')),
              !row.r.outsideWorkspace && button('useAsReference', () => edit(row.img.path)),
            ),
          )
        }
        const blob = () =>
          blobFor({ action: kind === 'voice' ? 'voiceDownload' : 'download', id, sessionId, kind })
        const preview =
          playing === id && url
            ? h(
                'div',
                { className: 'image-studio-row' },
                visible &&
                  h('audio', { controls: true, src: url, style: { width: '100%', minWidth: 0 } }),
                h('a', { href: url, download: `${kind}-${id}.wav` }, t('audioDownload')),
              )
            : button('audioPlay', () =>
                run(async () => {
                  setUrl(URL.createObjectURL(await blob()))
                  play(id)
                }),
              )
        if (row.kind === 'voice') {
          const voice = row.r
          return card(
            preview,
            h(
              'div',
              { className: 'image-studio-line' },
              button('voiceUse', () => reuse({ voice, sessionId, transcript: voice.transcript })),
              button('voiceRename', () =>
                run(async () => {
                  const name = window.prompt(t('voiceName'), voice.name)
                  if (!name) return
                  await post('/audio', { action: 'renameVoice', id, name })
                  refresh(revision + 1)
                }),
              ),
              button('voiceDelete', () =>
                run(async () => {
                  if (!window.confirm(t('confirmVoice'))) return
                  await post('/audio', { action: 'deleteVoice', id })
                  if (playing === id) {
                    play('')
                    setUrl('')
                  }
                  refresh(revision + 1)
                }),
              ),
            ),
          )
        }
        const reference = async (save: boolean) => {
          const data = await blob()
          if (data.size > 8388608) throw Error(t('wavError'))
          const f = new File([data], `${id}.wav`, { type: 'audio/wav' })
          if (save) {
            setFile(f)
            setName('')
            setWords(title)
            allow(false)
          } else reuse({ sessionId, file: f, transcript: title })
        }
        return card(
          preview,
          kind === 'speech' &&
            h(
              'div',
              { className: 'image-studio-line' },
              button('voiceUse', () => run(() => reference(false))),
              button('voiceSave', () => run(() => reference(true))),
            ),
        )
      }),
    )
  }
}
