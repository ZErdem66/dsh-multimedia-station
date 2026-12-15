/**
 * Durable task registry: the local record of every submitted asynchronous task,
 * so a `task_id` survives restarts and can always be polled again.
 * @module dsh-multimedia-station/tasks
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'

const MAX_TASKS = 200

/** JSON-file backed map of task records with serialized atomic writes. */
export interface TaskRecord {
  taskId: string
  createdAt?: number
  status?: string
}
function isTask(value: unknown): value is TaskRecord {
  return (
    typeof value === 'object' &&
    value !== null &&
    'taskId' in value &&
    typeof value.taskId === 'string' &&
    value.taskId !== '' &&
    (!('createdAt' in value) || typeof value.createdAt === 'number') &&
    (!('status' in value) || typeof value.status === 'string')
  )
}
export class TaskStore {
  private tasks = new Map<string, TaskRecord>()
  private queue = Promise.resolve()

  /** @param {string} file - absolute path of the registry file. */
  constructor(readonly file: string) {}

  /** Load the registry once; an unreadable file starts empty instead of failing. */
  async load() {
    try {
      const parsed = JSON.parse(await readFile(this.file, 'utf8'))
      for (const task of Array.isArray(parsed?.tasks) ? parsed.tasks : []) {
        if (isTask(task)) this.tasks.set(task.taskId, task)
      }
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT'))
        console.warn(
          `[multimedia-station] task registry unreadable, starting empty: ${error instanceof Error ? error.message : error}`,
        )
    }
  }

  /** @returns {object[]} tasks, newest first. */
  list() {
    return [...this.tasks.values()].sort(
      (left, right) => (right.createdAt ?? 0) - (left.createdAt ?? 0),
    )
  }

  get(taskId: string) {
    return this.tasks.get(taskId)
  }

  async put<T extends TaskRecord>(task: T) {
    this.tasks.set(task.taskId, task)
    if (this.tasks.size > MAX_TASKS) {
      const droppable = this.list()
        .filter((entry) => entry.status === 'succeeded' || entry.status === 'failed')
        .slice(MAX_TASKS - 1)
      for (const entry of droppable) this.tasks.delete(entry.taskId)
    }
    await this.flush()
    return task
  }

  async remove(taskId: string) {
    const existed = this.tasks.delete(taskId)
    if (existed) await this.flush()
    return existed
  }

  /** Queue one atomic rewrite; concurrent callers share the order. */
  flush() {
    this.queue = this.queue
      .then(async () => {
        await mkdir(path.dirname(this.file), { recursive: true })
        const temporary = `${this.file}.${process.pid}.tmp`
        await writeFile(
          temporary,
          `${JSON.stringify({ version: 1, tasks: this.list() }, null, 2)}\n`,
          'utf8',
        )
        await rename(temporary, this.file)
      })
      .catch((error) => {
        console.warn(
          `[multimedia-station] task registry write failed: ${error instanceof Error ? error.message : error}`,
        )
      })
    return this.queue
  }
}
