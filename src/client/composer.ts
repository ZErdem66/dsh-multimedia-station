import type { RecordItem } from '../audiocpp/generate.js'
import type { Profile } from '../audiocpp/host.js'
import type { Preset } from '../shared/parameters.js'
import { createPreview } from './preview.js'

export const enCompose = {
  voiceDesign: 'Voice design',
  voiceReference: 'Reference WAV',
  voicePrompt: 'Voice description',
  referenceWords: 'Exact words in the recording',
  audioScript: 'Text to speak',
  musicStyle: 'Music description',
  musicLyrics: 'Lyrics',
  musicOnly: 'Instrumental',
  musicSeconds: 'Duration (seconds)',
  generateMusic: 'Generate music',
  generateSpeech: 'Generate speech',
  audioOptions: 'Advanced parameters',
  audioHistory: 'Recent audio',
  wavHelp: 'Select an authorized WAV recording (up to 8 MiB).',
  wavError: 'Invalid WAV or larger than 8 MiB',
  audioModel: 'Offline model',
  audioNone: 'Add a supported offline profile in Local audio settings.',
  audioPending: 'Generating locally…',
  audioPlay: 'Load player',
  audioDownload: 'Download WAV',
  emotionText: 'Emotion description',
  emotionStrength: 'Emotion strength (0–1)',
  dramaHelp:
    'Use [sighs] or [laughs] in the script. Set sentence splitting in advanced parameters.',
  audioManage: 'Local audio settings',
  audioQueued: 'Queued',
  audioDone: 'Saved',
  audioFailed: 'Failed',
  audioReset: 'Use model default',
}
export const zhCompose: typeof enCompose = {
  voiceDesign: '音色设计',
  voiceReference: '参考音频',
  voicePrompt: '音色描述',
  referenceWords: '参考音频原文',
  audioScript: '朗读文本',
  musicStyle: '音乐描述',
  musicLyrics: '歌词',
  musicOnly: '纯音乐',
  musicSeconds: '时长（秒）',
  generateMusic: '生成音乐',
  generateSpeech: '生成语音',
  audioOptions: '高级参数',
  audioHistory: '音频记录',
  wavHelp: '选择已获授权的 WAV 录音，最多 8 MiB。',
  wavError: '无效 WAV 或文件大于 8 MiB',
  audioModel: '离线模型',
  audioNone: '请在本地音频设置中添加支持的离线档案。',
  audioPending: '正在本地生成…',
  audioPlay: '加载播放器',
  audioDownload: '下载 WAV',
  emotionText: '情绪描述',
  emotionStrength: '情绪强度（0–1）',
  dramaHelp: '可在台词中加入 [sighs]、[laughs] 等表达标签。分段模式可在高级参数中设置。',
  audioManage: '本地音频设置',
  audioQueued: '排队中',
  audioDone: '已保存',
  audioFailed: '失败',
  audioReset: '使用模型默认值',
}
type Props = {
  post: (path: string, body: unknown) => Promise<unknown>
  t: (key: string) => string
  workload: 'music' | 'speech'
  referencePick?: import('./library.js').Reference
  sessionId: string
  visible: boolean
  profiles: (Profile & { online: boolean })[]
  onStatus: (v: unknown) => void
}
type Change = { currentTarget: { value: string } }
const active = (r: RecordItem) => r.status === 'queued' || r.status === 'running'
export function readWav(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}
export function createComposer(
  React: Parameters<typeof createPreview>[0] & {
    useEffect: (callback: () => undefined | (() => void), deps: unknown[]) => void
  },
) {
  const { createElement: h, useState, useEffect } = React,
    Editor = createPreview(React)
  function Player({
    record: r,
    t,
    visible,
  }: {
    record: RecordItem
    t: Props['t']
    visible: boolean
  }) {
    const [url, setUrl] = useState(''),
      [busy, setBusy] = useState(false),
      [error, setError] = useState('')
    useEffect(
      () => () => {
        if (url) URL.revokeObjectURL(url)
      },
      [url],
    )
    async function load() {
      setBusy(true)
      try {
        const res = await fetch('/api/image-studio/audio', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'download',
            sessionId: r.sessionId,
            id: r.id,
            kind: r.kind,
          }),
        })
        if (!res.ok) throw Error(`HTTP ${res.status}`)
        setUrl(URL.createObjectURL(await res.blob()))
        setError('')
      } catch (e) {
        setError(String(e))
      } finally {
        setBusy(false)
      }
    }
    return h(
      'div',
      { className: 'image-studio-row' },
      error && h('span', { role: 'alert' }, error),
      url
        ? visible && h('audio', { controls: true, src: url, style: { width: '100%', minWidth: 0 } })
        : h(
            'button',
            { className: 'image-studio-button', disabled: busy, onClick: load },
            t(busy ? 'audioBusy' : 'audioPlay'),
          ),
      url && h('a', { href: url, download: `${r.kind}-${r.id}.wav` }, t('audioDownload')),
    )
  }
  return function Composer({
    referencePick,
    post,
    t,
    workload,
    sessionId,
    visible,
    profiles,
    onStatus,
  }: Props) {
    const music = workload === 'music'
    const eligible = profiles.filter(
      (p) =>
        p.online &&
        p.mode === 'offline' &&
        (music
          ? p.family === 'ace_music'
          : ['breeze_tts', 'index_tts2', 'fish_drama3'].includes(p.family)),
    )
    const [voices, setVoices] = useState<import('../audiocpp/voices.js').Voice[]>([]),
      [voiceId, chooseVoice] = useState('')
    const [id, choose] = useState(''),
      [text, setText] = useState(''),
      [instruction, describe] = useState(''),
      [transcript, transcribe] = useState(''),
      [file, setFile] = useState<File | null>(null),
      [design, setDesign] = useState(true),
      [lyrics, setLyrics] = useState(''),
      [instrumental, toggle] = useState(true),
      [seconds, duration] = useState(''),
      [emotion, setEmotion] = useState(''),
      [strength, setStrength] = useState(''),
      [options, setOptions] = useState<Preset>({}),
      [spec, setSpec] = useState<unknown>(null),
      [error, setError] = useState(''),
      [busy, setBusy] = useState(false),
      [items, list] = useState<RecordItem[]>([]),
      [refresh, bump] = useState(0),
      [guard] = useState({ busy: false })
    const current = eligible.find((p) => p.id === id) ?? (!id ? eligible[0] : undefined),
      family = current?.family,
      index = family === 'index_tts2',
      breeze = family === 'breeze_tts',
      useDesign = breeze && (current?.task === 'vdes' || (current?.task === 'tts' && design))
    useEffect(() => {
      if (!referencePick) return undefined
      setDesign(false)
      chooseVoice(referencePick.voice?.id ?? '')
      setFile(referencePick.file ?? null)
      transcribe(referencePick.transcript)
      if (current?.task === 'vdes') choose(eligible.find((p) => p.task !== 'vdes')?.id ?? '')
      return undefined
    }, [referencePick])
    useEffect(() => {
      if (!visible || music) return
      let live = true
      void post('/audio', { action: 'voices' })
        .then((result) => {
          if (live) setVoices((result as { items: typeof voices }).items)
        })
        .catch((e) => {
          if (live) setError(String(e))
        })
      return () => {
        live = false
      }
    }, [visible, music, post])
    const pending = items.some(active)
    useEffect(() => {
      if (!visible || !sessionId) return
      let live = true
      let timer: ReturnType<typeof setTimeout>
      async function poll() {
        try {
          const result = (await post('/audio', {
            action: 'history',
            sessionId,
            kind: workload,
          })) as { items: RecordItem[]; status: unknown }
          if (live) {
            list(result.items)
            onStatus(result.status)
            if (result.items.some(active)) timer = setTimeout(poll, 1800)
          }
        } catch (e) {
          if (live) setError(String(e))
        }
      }
      void poll()
      return () => {
        live = false
        clearTimeout(timer)
      }
    }, [visible, sessionId, workload, refresh, post])
    useEffect(() => {
      if (!visible || !family) return
      let live = true
      void post('/audio', { action: 'spec', family })
        .then((raw) => {
          if (!live) return
          const { spec } = raw as { spec: { options: { request?: { name: string }[] } } }
          const request =
            spec.options.request?.filter(
              (f) =>
                ![
                  'lyrics',
                  'duration_sec',
                  'instruct',
                  'reference_text',
                  'emotion_text',
                  'emotion_alpha',
                  'use_emotion_text',
                ].includes(f.name) && !/(path|file|lora|^stream_)/i.test(f.name),
            ) ?? []
          setSpec({ ...spec, options: { request } })
        })
        .catch((e) => {
          if (live) setError(String(e))
        })
      return () => {
        live = false
      }
    }, [visible, family, post])
    async function submit() {
      if (guard.busy || !visible || !current || pending) return
      guard.busy = true
      setBusy(true)
      setError('')
      try {
        const request = { ...options.request }
        if (index && emotion.trim()) request.emotion_text = emotion
        if (index && strength !== '') request.emotion_alpha = Number(strength)
        const payload = music
          ? {
              lyrics: instrumental ? '' : lyrics,
              duration: seconds === '' ? undefined : Number(seconds),
            }
          : useDesign
            ? { mode: 'design', instruction }
            : {
                mode: 'reference',
                voiceId: voiceId || undefined,
                wav: file ? await readWav(file) : '',
                transcript: index ? '' : transcript,
              }
        await post('/audio', {
          action: 'generate',
          sessionId,
          kind: workload,
          profileId: current.id,
          id: crypto.randomUUID(),
          text,
          options: request,
          ...payload,
        })
      } catch (e) {
        setError(String(e))
      } finally {
        bump(refresh + 1)
        guard.busy = false
        setBusy(false)
      }
    }
    const field = (
      key: string,
      value: string,
      set: (s: string) => void,
      numeric = false,
      hint = '',
    ) =>
      h(
        'label',
        { className: 'image-studio-cell' },
        t(key),
        h(numeric ? 'input' : 'textarea', {
          className: 'image-studio-input',
          type: numeric ? 'number' : undefined,
          step: 'any',
          rows: key === 'audioScript' || key === 'musicLyrics' ? 5 : 3,
          value,
          placeholder: hint,
          onChange: (e: Change) => set(e.currentTarget.value),
        }),
      )
    const missing =
      !current ||
      !text.trim() ||
      !sessionId ||
      (music
        ? !instrumental && !lyrics.trim()
        : useDesign
          ? !instruction.trim()
          : voiceId
            ? !voices.some((v) => v.id === voiceId)
            : !file || (!index && !transcript.trim()))
    return h(
      'div',
      { className: 'image-studio-row' },
      h(
        'div',
        { className: 'image-studio-card' },
        h(
          'label',
          { className: 'image-studio-cell' },
          t('audioModel'),
          h(
            'select',
            {
              className: 'image-studio-select',
              value: current?.id ?? '',
              onChange: (e: Change) => {
                choose(e.currentTarget.value)
                setOptions({})
                setError('')
              },
            },
            !current && h('option', { value: '' }, '—'),
            ...eligible.map((p) => h('option', { key: p.id, value: p.id }, p.name)),
          ),
        ),
        !current && h('small', null, t('audioNone')),
        breeze &&
          current?.task === 'tts' &&
          h(
            'div',
            { className: 'image-studio-tabs' },
            ...[false, true].map((v) =>
              h(
                'button',
                {
                  key: String(v),
                  className: 'image-studio-button',
                  'aria-pressed': v === design,
                  onClick: () => setDesign(v),
                },
                t(v ? 'voiceDesign' : 'voiceReference'),
              ),
            ),
          ),
        field(music ? 'musicStyle' : 'audioScript', text, setText),
        family === 'fish_drama3' && h('small', null, t('dramaHelp')),
        music &&
          h(
            'label',
            { className: 'image-studio-line' },
            h('input', {
              type: 'checkbox',
              checked: instrumental,
              onChange: () => toggle(!instrumental),
            }),
            t('musicOnly'),
          ),
        music && !instrumental && field('musicLyrics', lyrics, setLyrics),
        music &&
          field(
            'musicSeconds',
            seconds,
            duration,
            true,
            String(current?.options.request?.duration_sec ?? 30),
          ),
        !music && useDesign && field('voicePrompt', instruction, describe),
        !music &&
          !useDesign &&
          h(
            'label',
            { className: 'image-studio-cell' },
            t('voiceStored'),
            h(
              'select',
              {
                className: 'image-studio-select',
                value: voiceId,
                onChange: (e: Change) => {
                  chooseVoice(e.currentTarget.value)
                  setFile(null)
                  transcribe('')
                },
              },
              h('option', { value: '' }, t('voiceReference')),
              ...voices.map((v) => h('option', { key: v.id, value: v.id }, v.name)),
            ),
          ),
        !music &&
          !voiceId &&
          !useDesign &&
          h(
            'label',
            { className: 'image-studio-cell' },
            t('voiceReference'),
            h('input', {
              type: 'file',
              style: { width: '100%' },
              accept: '.wav,audio/wav',
              onChange: (e: { currentTarget: HTMLInputElement }) => {
                const f = e.currentTarget.files?.[0]
                setError('')
                if (f && (f.size > 8388608 || f.size < 44)) {
                  setFile(null)
                  setError(t('wavError'))
                  e.currentTarget.value = ''
                  return
                }
                setFile(f ?? null)
              },
            }),
            h('small', null, file?.name ?? t('wavHelp')),
          ),
        !music &&
          !useDesign &&
          !voiceId &&
          !index &&
          field('referenceWords', transcript, transcribe),
        index && field('emotionText', emotion, setEmotion),
        index && field('emotionStrength', strength, setStrength, true, t('audioReset')),
        spec &&
          current &&
          h(
            'details',
            { className: 'image-studio-details' },
            h('summary', null, t('audioOptions')),
            h(Editor, {
              key: current.id,
              t,
              compact: true,
              initialSpec: spec,
              initialPreset: options,
              onEdit: setOptions,
            }),
          ),
        error && h('p', { role: 'alert' }, error),
        h(
          'button',
          {
            className: 'image-studio-button',
            'data-variant': 'primary',
            disabled: missing || busy || pending,
            onClick: submit,
          },
          t(busy || pending ? 'audioPending' : music ? 'generateMusic' : 'generateSpeech'),
        ),
      ),
      items.length > 0 && h('strong', null, t('audioHistory')),
      ...items.map((r) =>
        h(
          'div',
          { className: 'image-studio-card', key: r.id },
          h('strong', null, r.text),
          h(
            'small',
            null,
            `${r.name} · ${new Date(r.createdAt).toLocaleString()} · ${t({ running: 'audioPending', queued: 'audioQueued', failed: 'audioFailed', succeeded: 'audioDone' }[r.status])}`,
          ),
          r.error && h('span', { role: 'alert' }, r.error),
          r.path && h('small', null, r.path),
          r.status === 'succeeded' && h(Player, { record: r, visible, t }),
        ),
      ),
    )
  }
}
