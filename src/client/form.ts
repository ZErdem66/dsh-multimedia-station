const SETTLED = new Set(['succeeded', 'failed', 'unconfirmed'])
const UNCERTAIN_CODES = new Set(['SUBMIT_UNCERTAIN', 'NO_TASK_ID'])

/** Any status the API has not ended is still worth polling. */
export function isActive(status: string) {
  return !SETTLED.has(status)
}

/** A submission whose outcome cannot be told apart from "accepted and billed". */
export function isUncertain(error: {
  network?: boolean
  malformed?: boolean
  code?: string
  status?: number
}) {
  return (
    error.network === true ||
    error.malformed === true ||
    UNCERTAIN_CODES.has(error.code ?? '') ||
    (typeof error.status === 'number' && error.status >= 500)
  )
}

/** Form fields of one connection profile. */
export function profileToConfig(
  profile?: {
    id: string
    name: string
    apiBase: string
    modelsUrl: string
    modelsUrlCustom: boolean
  } | null,
) {
  return {
    id: profile?.id ?? '',
    name: profile?.name ?? '',
    apiBase: profile?.apiBase ?? '',
    modelsUrl: profile?.modelsUrlCustom === true ? profile.modelsUrl : '',
    busy: false,
  }
}

interface Draft {
  mode: string
  model: string
  prompt: string
  reference: string
  quality: string
}
export function submissionBody(
  form: Draft,
  sessionId: string,
  n: number,
  width: string | number,
  height: string | number,
  localFile: boolean,
) {
  const body: Record<string, string | string[] | number> = {
    sessionId,
    kind: form.mode,
    model: form.model,
    prompt: form.prompt,
    n,
  }
  if (form.mode === 'edit' && !localFile) body.images = [form.reference.trim()]
  if (width !== '') body.size = `${Number(width)}x${Number(height)}`
  if (form.quality.trim() !== '') body.quality = form.quality.trim()
  return body
}
