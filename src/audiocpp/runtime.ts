import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { dirname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

export interface Plan {
  server: string
  backend: string
  device: number
  model: Record<string, unknown>
  dir: string
  id: string
  minutes: number
}
export interface Endpoint {
  url: string
  model: string
}
export interface Worker extends Endpoint {
  ready: Promise<void>
  exited: Promise<void>
  stop: () => Promise<void>
}
export type Launch = (plan: Plan, log: (line: string) => void) => Promise<Worker>
export function environment() {
  const env: NodeJS.ProcessEnv = {}
  for (const key of [
    'HOME',
    'SystemRoot',
    'WINDIR',
    'USERPROFILE',
    'TMPDIR',
    'TEMP',
    'TMP',
    'XDG_RUNTIME_DIR',
    'LANG',
  ])
    if (process.env[key]) env[key] = process.env[key]
  return env
}
async function freePort() {
  const srv = createServer()
  await new Promise<void>((resolve, reject) => {
    srv.once('error', reject)
    srv.listen(0, '127.0.0.1', resolve)
  })
  const addr = srv.address()
  await new Promise<void>((resolve) => srv.close(() => resolve()))
  if (!addr || typeof addr === 'string') throw Error('No loopback port')
  return addr.port
}
export const launch: Launch = async (plan, log) => {
  const port = await freePort(),
    url = `http://127.0.0.1:${port}`,
    model = randomUUID()
  const dir = await mkdtemp(join(plan.dir, 'run-')),
    config = join(dir, 'server.json')
  const clean = () =>
    rm(dir, { recursive: true, force: true }).catch(() =>
      log('Could not remove temporary configuration'),
    )
  try {
    await writeFile(
      config,
      JSON.stringify({
        host: '127.0.0.1',
        port,
        backend: plan.backend,
        device: plan.device,
        lazy_load: true,
        max_loaded_models: 1,
        log_request_body: false,
        models: [{ ...plan.model, id: model }],
      }),
      { mode: 0o600 },
    )
    const child = spawn(plan.server, ['--config', config, '--no-ui'], {
      cwd: dirname(plan.server),
      env: environment(),
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    })
    let ended = false
    for (const stream of [child.stdout, child.stderr])
      stream.on('data', (chunk: Buffer) => log(chunk.toString().slice(-1024)))
    const exited = new Promise<void>((resolve) => {
      child.once('error', (e) => log(e.message))
      child.once('close', (code, signal) => {
        ended = true
        log(`exit ${code ?? signal}`)
        void clean().then(resolve)
      })
    })
    async function stop() {
      if (!ended) {
        child.kill('SIGTERM')
        const kill = setTimeout(() => {
          if (!ended) child.kill('SIGKILL')
        }, 3000)
        try {
          await exited
        } finally {
          clearTimeout(kill)
        }
      } else await exited
    }
    const ready = (async () => {
      const deadline = Date.now() + 30000
      while (!ended && Date.now() < deadline) {
        try {
          const get = (path: string) =>
            fetch(url + path, { redirect: 'error', signal: AbortSignal.timeout(1500) })
          const health = await get('/health')
          await health.body?.cancel()
          if (health.ok) {
            const response = await get('/v1/models')
            const payload = (await response.json()) as { data?: Array<{ id: string }> }
            if (!ended && response.ok && payload.data?.some((entry) => entry.id === model)) return
          }
        } catch {
          /* The process may not have bound its socket yet. */
        }
        await delay(150)
      }
      throw Error(ended ? 'Server exited during startup' : 'Server readiness timed out')
    })()
    return { url, model, ready, stop, exited }
  } catch (e) {
    await clean()
    throw e
  }
}

/** Only this queue owns child handles. A lease covers the complete response, including streaming. */
export class Runtime {
  private tail = Promise.resolve()
  private current: Worker | undefined
  private key = ''
  private activeId = ''
  private phase = 'stopped'
  private logs: string[] = []
  private pending = 0
  private closed = false
  private idle: NodeJS.Timeout | undefined
  private minutes = 0
  constructor(private readonly spawnWorker: Launch = launch) {}
  private log = (line: string) => {
    this.logs.push(
      line
        .replace(/\p{Cc}/gu, ' ')
        .replace(/(?:bearer|token|password|api[_-]?key)\s*[:= ]\s*\S+/gi, '[redacted]')
        .slice(-512),
    )
    this.logs = this.logs.slice(-40)
  }
  status() {
    return {
      phase: this.phase,
      activeId: this.activeId,
      pending: this.pending,
      logs: [...this.logs],
    }
  }
  private enqueue<T>(fn: () => Promise<T>) {
    clearTimeout(this.idle)
    this.pending++
    const result = this.tail
      .then(async () => {
        if (this.closed) throw Error('Runtime disposed')
        return fn()
      })
      .finally(() => {
        this.pending--
        if (!this.pending && !this.closed && this.current && this.minutes > 0)
          this.idle = setTimeout(() => {
            void this.stop().catch(() => this.log('Idle stop failed'))
          }, this.minutes * 60000).unref()
      })
    this.tail = result.then(
      () => {},
      () => {},
    )
    return result
  }
  private async halt() {
    const worker = this.current
    if (worker) {
      this.phase = 'stopping'
      await worker.stop()
      this.current = undefined
    }
    this.phase = 'stopped'
    this.activeId = ''
    this.key = ''
  }
  stop() {
    return this.enqueue(() => this.halt())
  }
  async dispose() {
    this.closed = true
    clearTimeout(this.idle)
    await this.halt()
    await this.tail
    await this.halt()
  }
  withModel<T>(resolve: () => Promise<Plan>, use: (endpoint: Endpoint) => Promise<T>) {
    return this.enqueue(async () => {
      const plan = await resolve()
      const key = JSON.stringify({ ...plan, minutes: 0 })
      if (this.closed) throw Error('Runtime disposed')
      if (!this.current || this.key !== key) {
        await this.halt()
        if (this.closed) throw Error('Runtime disposed')
        this.phase = 'starting'
        this.activeId = plan.id
        this.logs = []
        try {
          const worker = await this.spawnWorker(plan, this.log)
          this.current = worker
          void worker.exited.then(() => {
            if (this.current === worker) {
              this.current = undefined
              this.activeId = ''
              this.phase = this.phase === 'stopping' ? 'stopped' : 'failed'
              clearTimeout(this.idle)
            }
          })
          if (this.closed) {
            void worker.ready.catch(() => {})
            throw Error('Runtime disposed')
          }
          await worker.ready
          if (this.closed || this.current !== worker) throw Error('Server unavailable')
          this.phase = 'ready'
          this.key = key
        } catch (e) {
          await this.halt()
          this.phase = 'failed'
          throw e
        }
      }
      this.minutes = plan.minutes
      return use({ url: this.current.url, model: this.current.model })
    })
  }
}
