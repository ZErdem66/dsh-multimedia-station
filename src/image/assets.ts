import { ImageStudioError, messageOf, type Transport, timeoutSignal } from './transport.js'

interface DownloadOptions extends Transport {
  maxBytes?: number | undefined
}
interface SaveOptions extends DownloadOptions {
  outputDir: string
  basename: string
  writeFile?: (file: string, bytes: Uint8Array) => Promise<void>
}
const EXTENSION_BY_MEDIA_TYPE = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
}

function startsWith(data: Uint8Array, offset: number, bytes: number[]) {
  if (data.byteLength < offset + bytes.length) return false
  return bytes.every((byte, index) => data[offset + index] === byte)
}

function startsWithAscii(data: Uint8Array, offset: number, text: string) {
  return startsWith(
    data,
    offset,
    [...text].map((character) => character.charCodeAt(0)),
  )
}

/** Identify a supported image format from its file signature. */
export function sniffImageMediaType(
  data: Uint8Array,
): keyof typeof EXTENSION_BY_MEDIA_TYPE | undefined {
  if (startsWith(data, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png'
  if (startsWith(data, 0, [0xff, 0xd8, 0xff])) return 'image/jpeg'
  if (startsWithAscii(data, 0, 'GIF87a') || startsWithAscii(data, 0, 'GIF89a')) return 'image/gif'
  if (startsWithAscii(data, 0, 'RIFF') && startsWithAscii(data, 8, 'WEBP')) return 'image/webp'
  return undefined
}

/**
 * Download one image URL without any credential. Redirects are followed
 * manually so no header is ever forwarded to another host.
 * @returns {Promise<Uint8Array>}
 */
export async function downloadWithoutAuth(
  url: string,
  { maxBytes, signal, fetchImpl = fetch }: DownloadOptions = {},
) {
  let current = url
  for (let hop = 0; hop < 6; hop += 1) {
    let parsed: URL
    try {
      parsed = new URL(current)
    } catch {
      throw new ImageStudioError('DOWNLOAD_FAILED', '图片链接不是合法 URL')
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new ImageStudioError('DOWNLOAD_FAILED', `不支持的图片链接协议：${parsed.protocol}`)
    }
    const timeout = timeoutSignal(signal, 120_000)
    let response: Response
    try {
      // No Authorization header and no cookies: image storage must never see the key.
      response = await fetchImpl(current, {
        method: 'GET',
        redirect: 'manual',
        signal: timeout.signal,
      })
    } catch (error) {
      throw new ImageStudioError('DOWNLOAD_FAILED', `图片下载失败：${messageOf(error)}`)
    } finally {
      timeout.dispose()
    }
    const location = response.headers.get('location')
    if (response.status >= 300 && response.status < 400 && location !== null) {
      current = new URL(location, current).toString()
      continue
    }
    if (!response.ok)
      throw new ImageStudioError('DOWNLOAD_FAILED', `图片下载失败：HTTP ${response.status}`)
    const bytes = new Uint8Array(await response.arrayBuffer())
    if (typeof maxBytes === 'number' && Number.isInteger(maxBytes) && bytes.byteLength > maxBytes) {
      throw new ImageStudioError(
        'DOWNLOAD_FAILED',
        `图片大小 ${bytes.byteLength} 字节超过上限 ${maxBytes} 字节`,
      )
    }
    return bytes
  }
  throw new ImageStudioError('DOWNLOAD_FAILED', '图片下载重定向次数过多')
}

/**
 * Save every image of a succeeded task into `outputDir`.
 * @param {{result: object | null}} task - normalized task from {@link fetchTask}.
 * @param {{outputDir: string, basename: string, maxBytes?: number, signal?: AbortSignal, fetchImpl?: Function, writeFile?: Function}} options
 *   `writeFile(file, bytes)` defaults to an exclusive `node:fs/promises` write.
 * @returns {Promise<Array<{path: string, bytes: number, mediaType: string | null, source: 'url' | 'b64_json'}>>}
 */
export async function saveTaskImages(task: { result: object | null }, options: SaveOptions) {
  const { outputDir, basename, maxBytes, signal, fetchImpl = fetch, writeFile } = options
  const items: unknown = task?.result && 'data' in task.result ? task.result.data : null
  if (!Array.isArray(items) || items.length === 0) {
    throw new ImageStudioError(
      'NO_IMAGE_DATA',
      '任务已成功，但结果中没有 data 图片条目；请检查原始响应，不会伪造图片链接',
    )
  }
  const write =
    writeFile ??
    (async (file, bytes) => {
      const { writeFile: writeFileFs } = await import('node:fs/promises')
      await writeFileFs(file, bytes, { flag: 'wx' })
    })
  const saved = []
  for (const [index, item] of items.entries()) {
    let bytes: Uint8Array
    let source: 'url' | 'b64_json'
    if (typeof item?.b64_json === 'string' && item.b64_json !== '') {
      bytes = new Uint8Array(Buffer.from(item.b64_json, 'base64'))
      source = 'b64_json'
    } else if (typeof item?.url === 'string' && item.url !== '') {
      bytes = await downloadWithoutAuth(item.url, { maxBytes, signal, fetchImpl })
      source = 'url'
    } else {
      throw new ImageStudioError('NO_IMAGE_DATA', `第 ${index + 1} 项既没有 url 也没有 b64_json`)
    }
    const mediaType = sniffImageMediaType(bytes) ?? null
    const extension = mediaType === null ? 'bin' : EXTENSION_BY_MEDIA_TYPE[mediaType]
    const stem = `${basename}${items.length > 1 ? `-${index + 1}` : ''}`
    let file = `${outputDir}/${stem}.${extension}`
    for (let attempt = 2; ; attempt += 1) {
      try {
        await write(file, bytes)
        break
      } catch (error) {
        if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) throw error
        file = `${outputDir}/${stem}-${attempt}.${extension}`
      }
    }
    saved.push({ path: file, bytes: bytes.byteLength, mediaType, source })
  }
  return saved
}

/** Safe basename for files derived from a task id. */
export function taskBasename(taskId: string) {
  const cleaned = String(taskId)
    .replace(/[^A-Za-z0-9_-]/gu, '')
    .slice(-12)
  const stamp = new Date()
    .toISOString()
    .replace(/[-:]/gu, '')
    .replace(/\..*/u, '')
    .replace('T', '-')
  return `image-${stamp}-${cleaned || 'task'}`
}
