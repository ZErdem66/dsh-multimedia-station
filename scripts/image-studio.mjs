#!/usr/bin/env node
/**
 * Command-line front end for the OpenAI-compatible image core, for use outside
 * DeepSeek Harness or when the plugin is not installed.
 *
 * The key is read only from the environment variable IMAGE_API_KEY.
 * Run `models` before every generation or edit: the script never stores a model list.
 *
 *   node scripts/image-studio.mjs models [--json]
 *   node scripts/image-studio.mjs generate --model <id> --prompt "<text>" [--n 1] [--size ...] [--quality ...] [--out <dir>] [--no-wait]
 *   node scripts/image-studio.mjs edit --model <id> --prompt "<text>" --image <file> [--image <file> ...] [--out <dir>]
 *   node scripts/image-studio.mjs task --task <task_id> [--wait] [--timeout-ms 600000]
 *
 * @module scripts/image-studio
 */
import { mkdir, readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import {
  ImageStudioError,
  assertModelAvailable,
  fetchCatalog,
  fetchTask,
  resolveSettings,
  saveTaskImages,
  sniffImageMediaType,
  submitEdit,
  submitGeneration,
  taskBasename,
  waitForTask,
} from '../lib/core.js'

const USAGE = `Usage:
  image-studio models [--json]
  image-studio generate --model <id> --prompt <text> [--n 1] [--size <size>] [--quality <q>] [--out <dir>] [--no-wait] [--timeout-ms <ms>]
  image-studio edit --model <id> --prompt <text> --image <file> [--image <file> ...] [--size <size>] [--out <dir>] [--no-wait]
  image-studio task --task <id> [--wait] [--timeout-ms <ms>]

Environment:
  IMAGE_API_KEY    API key (required)
  IMAGE_MODEL      model used when --model is omitted (still checked against the live catalog)
  IMAGE_API_BASE   image endpoint origin (default https://api.openai.com)
  IMAGE_MODELS_URL model catalog URL (default https://api.openai.com/v1/models)`

function parseArgs(argv) {
  const options = { images: [], flags: new Set() }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    const next = () => {
      const value = argv[index + 1]
      if (value === undefined || value.startsWith('--')) throw new ImageStudioError('INVALID_ARGUMENT', `${arg} 缺少取值`)
      index += 1
      return value
    }
    switch (arg) {
      case '--model': options.model = next(); break
      case '--prompt': options.prompt = next(); break
      case '--n': options.n = Number.parseInt(next(), 10); break
      case '--size': options.size = next(); break
      case '--quality': options.quality = next(); break
      case '--out': options.out = next(); break
      case '--image': options.images.push(next()); break
      case '--task': options.task = next(); break
      case '--timeout-ms': options.timeoutMs = Number.parseInt(next(), 10); break
      case '--no-wait': options.flags.add('no-wait'); break
      case '--wait': options.flags.add('wait'); break
      case '--json': options.flags.add('json'); break
      default: throw new ImageStudioError('INVALID_ARGUMENT', `未知参数 ${arg}`)
    }
  }
  return options
}

function report(error) {
  const code = error instanceof ImageStudioError ? error.code : 'ERROR'
  process.stderr.write(`${code}: ${error instanceof Error ? error.message : String(error)}\n`)
  if (error instanceof ImageStudioError && error.code === 'SUBMIT_UNCERTAIN') {
    process.stderr.write('The server may have accepted and billed this request. Check the usage log; do not resubmit blindly.\n')
  }
  process.exitCode = 1
}

async function main() {
  const [command, ...rest] = process.argv.slice(2)
  if (command === undefined || command === '--help' || command === '-h') {
    process.stdout.write(`${USAGE}\n`)
    return
  }
  const options = parseArgs(rest)
  const settings = resolveSettings({}, process.env)
  const key = process.env[settings.keyEnv]
  if (key === undefined || key === '') throw new ImageStudioError('KEY_MISSING', `请设置环境变量 ${settings.keyEnv}`)

  if (command === 'models') {
    const catalog = await fetchCatalog(settings, key)
    if (options.flags.has('json')) {
      process.stdout.write(`${JSON.stringify(catalog, null, 2)}\n`)
      return
    }
    process.stdout.write(`image-generation models (${catalog.models.length} of ${catalog.totalModels} listed)\n`)
    for (const model of catalog.models) process.stdout.write(`- ${model.id}\n`)
    if (catalog.models.length === 0) process.stdout.write('none: check the key group and permissions; do not send a billed request\n')
    process.stdout.write(`catalog source: ${catalog.source}${catalog.fallbackUsed ? ' (the primary catalog URL was blocked)' : ''}\n`)
    return
  }

  if (command === 'generate' || command === 'edit') {
    const model = options.model ?? settings.defaultModel
    if (model === undefined || model === '') throw new ImageStudioError('MODEL_REQUIRED', '必须用 --model 指定模型（或设置 IMAGE_MODEL）')
    const catalog = await fetchCatalog(settings, key)
    assertModelAvailable(catalog, model)
    const outputDir = path.resolve(options.out ?? 'image-studio')
    await mkdir(outputDir, { recursive: true })
    const submitted = command === 'edit'
      ? await submitEdit(settings, key, {
        model,
        prompt: options.prompt,
        n: options.n,
        size: options.size,
        images: await Promise.all(options.images.map(async file => {
          const bytes = new Uint8Array(await readFile(file))
          const mediaType = sniffImageMediaType(bytes)
          if (mediaType === undefined) throw new ImageStudioError('INVALID_ARGUMENT', `参考图不是 PNG/JPEG/WebP/GIF：${file}`)
          return { bytes, mediaType, name: path.basename(file) }
        })),
      })
      : await submitGeneration(settings, key, { model, prompt: options.prompt, n: options.n, size: options.size, quality: options.quality })
    if (command === 'edit' && options.images.length === 0) throw new ImageStudioError('INVALID_ARGUMENT', 'edit 至少需要一张 --image')
    if (submitted.kind === 'sync') {
      const saved = await saveTaskImages({ result: { data: submitted.data } }, {
        outputDir,
        basename: taskBasename(`local-${Date.now()}`),
        maxBytes: settings.maxImageBytes,
      })
      for (const image of saved) process.stdout.write(`image: ${image.path} (${image.mediaType ?? 'unknown'}, ${image.bytes} bytes)\n`)
      return
    }
    process.stdout.write(`task_id: ${submitted.taskId}\nstatus: ${submitted.status}\n`)
    if (options.flags.has('no-wait')) return
    const outcome = await waitForTask(settings, key, submitted.taskId, { timeoutMs: options.timeoutMs })
    if (outcome.timedOut) {
      process.stdout.write(`timed_out: the task is still running; poll it with: image-studio task --task ${submitted.taskId}\n`)
      return
    }
    if (outcome.task.status === 'failed') throw new ImageStudioError('TASK_FAILED', outcome.task.error ?? '生成失败', { taskId: submitted.taskId })
    const saved = await saveTaskImages(outcome.task, { outputDir, basename: taskBasename(submitted.taskId), maxBytes: settings.maxImageBytes })
    for (const image of saved) process.stdout.write(`image: ${image.path} (${image.mediaType ?? 'unknown'}, ${image.bytes} bytes)\n`)
    return
  }

  if (command === 'task') {
    if (options.task === undefined) throw new ImageStudioError('INVALID_ARGUMENT', '缺少 --task')
    const task = options.flags.has('wait')
      ? (await waitForTask(settings, key, options.task, { timeoutMs: options.timeoutMs })).task
      : await fetchTask(settings, key, options.task)
    if (task === null) throw new ImageStudioError('TIMEOUT', '本地等待超时；任务仍在服务器上运行，请稍后查询同一 task_id')
    process.stdout.write(`task_id: ${task.taskId}\nstatus: ${task.status}\n`)
    if (task.error !== null) process.stdout.write(`error: ${task.error}\n`)
    if (task.status === 'succeeded') {
      const outputDir = path.resolve(options.out ?? 'image-studio')
      await mkdir(outputDir, { recursive: true })
      const saved = await saveTaskImages(task, { outputDir, basename: taskBasename(task.taskId), maxBytes: settings.maxImageBytes })
      for (const image of saved) process.stdout.write(`image: ${image.path} (${image.mediaType ?? 'unknown'}, ${image.bytes} bytes)\n`)
    }
    return
  }

  throw new ImageStudioError('INVALID_ARGUMENT', `未知命令 ${command}`)
}

main().catch(report)
