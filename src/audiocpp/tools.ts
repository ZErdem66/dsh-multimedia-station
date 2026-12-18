import { randomUUID } from 'node:crypto'
import type { RecordItem } from './generate.js'
import type { createAudio } from './host.js'
import type { Voice } from './voices.js'

type Args = Record<string, unknown>
const str = { type: 'string' },
  id = { ...str, description: 'Exact configured profile ID returned by audio_models.' }
const entry = {
  type: 'object',
  additionalProperties: false,
  required: ['id', 'name'],
  properties: {
    id: str,
    name: str,
    status: str,
    kind: str,
    path: str,
    error: str,
    family: str,
    task: str,
    online: { type: 'boolean' },
  },
}
const output = {
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['items'],
    properties: { items: { type: 'array', items: entry } },
  },
  render: (_: unknown, value: unknown) => [{ type: 'text', text: JSON.stringify(value) }],
}
export function audioTools(audio: ReturnType<typeof createAudio>) {
  const command = audio.command
  const tool = (
    name: string,
    description: string,
    properties: Args,
    required: string[],
    run: (args: Args, sessionId: string) => Promise<unknown[]>,
  ) => ({
    name,
    description,
    parameters: { type: 'object', additionalProperties: false, properties, required },
    output,
    isConcurrencySafe: () => !['audio_tts', 'audio_music'].includes(name),
    async execute(args: Args, exec: { agent?: { id?: string } }) {
      const sessionId = exec.agent?.id
      if (!sessionId) throw Error('Session required')
      return { items: await run(args ?? {}, sessionId) }
    },
  })
  const row = ({ id, name, status, kind, path, error }: RecordItem) => ({
    id,
    name,
    status,
    kind,
    ...(path ? { path } : {}),
    ...(error ? { error } : {}),
  })
  const common = {
    profile_id: id,
    text: str,
    request_id: {
      ...str,
      description: 'Optional UUID v4. Reuse for retries; use media_task to check status.',
    },
  }
  function submit(kind: string) {
    return async (a: Args, sessionId: string) => {
      if (kind === 'speech' && Boolean(a.voice_id) === Boolean(a.instruction))
        throw Error('Choose exactly one voice_id or instruction')
      const r = (await command({
        action: 'generate',
        sessionId,
        kind,
        id: a.request_id ?? randomUUID(),
        profileId: a.profile_id,
        text: a.text,
        options: {},
        mode: a.voice_id ? 'reference' : 'design',
        voiceId: a.voice_id,
        instruction: a.instruction,
        lyrics: a.lyrics ?? '',
        duration: a.duration,
      })) as RecordItem
      return [row(r)]
    }
  }
  return [
    tool(
      'audio_models',
      'List configured local offline synthesis profiles. Use only online IDs.',
      {},
      [],
      async () => {
        const data = (await command({ action: 'read' })) as {
          profiles: {
            id: string
            name: string
            family: string
            task: string
            online: boolean
            mode: string
          }[]
        }
        return data.profiles
          .filter(
            (p) =>
              p.mode === 'offline' &&
              ['ace_music', 'breeze_tts', 'fish_drama3', 'index_tts2'].includes(p.family),
          )
          .map(({ id, name, family, task, online }) => ({ id, name, family, task, online }))
      },
    ),
    tool(
      'audio_voices',
      'List saved local voice names and IDs. Use authorized voices only.',
      {},
      [],
      async () =>
        ((await command({ action: 'voices' })) as { items: Voice[] }).items.map(({ id, name }) => ({
          id,
          name,
        })),
    ),
    tool(
      'audio_tts',
      'Queue local speech on explicit request. Supply either a saved voice_id or a Breeze design instruction. Check returned id with media_task.',
      { ...common, voice_id: str, instruction: str },
      ['profile_id', 'text'],
      submit('speech'),
    ),
    tool(
      'audio_music',
      'Queue local ACE music on request. text describes the music. Omit lyrics for instrumental. Check returned id via media_task.',
      { ...common, lyrics: str, duration: { type: 'number', description: 'Seconds' } },
      ['profile_id', 'text'],
      submit('music'),
    ),
    tool(
      'media_task',
      'Read current session local audio jobs by task_id, or list recent jobs. Never submits inference. Use image_task for images.',
      { task_id: str },
      [],
      async (a, sessionId) => {
        const items: RecordItem[] = []
        for (const kind of ['music', 'speech'])
          items.push(
            ...((await command({ action: 'history', kind, sessionId })) as { items: RecordItem[] })
              .items,
          )
        return items
          .filter((r) => !a.task_id || r.id === a.task_id)
          .sort((a, b) => b.createdAt - a.createdAt)
          .slice(0, 30)
          .map(row)
      },
    ),
  ]
}
