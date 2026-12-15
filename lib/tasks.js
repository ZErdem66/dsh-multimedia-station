/**
 * Durable task registry: the local record of every submitted asynchronous task,
 * so a `task_id` survives restarts and can always be polled again.
 * @module dsh-multimedia-station/tasks
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'

const MAX_TASKS = 200

/** JSON-file backed map of task records with serialized atomic writes. */
export class TaskStore {
  /** @param {string} file - absolute path of the registry file. */
  constructor(file) {
    this.file = file
    this.tasks = new Map()
    this.queue = Promise.resolve()
  }

  /** Load the registry once; an unreadable file starts empty instead of failing. */
  async load() {
    try {
      const parsed = JSON.parse(await readFile(this.file, 'utf8'))
      for (const task of Array.isArray(parsed?.tasks) ? parsed.tasks : []) {
        if (typeof task?.taskId === 'string' && task.taskId !== '') this.tasks.set(task.taskId, task)
      }
    } catch (error) {
      if (error?.code !== 'ENOENT') console.warn(`[image-studio] task registry unreadable, starting empty: ${error?.message ?? error}`)
    }
  }

  /** @returns {object[]} tasks, newest first. */
  list() {
    return [...this.tasks.values()].sort((left, right) => (right.createdAt ?? 0) - (left.createdAt ?? 0))
  }

  get(taskId) {
    return this.tasks.get(taskId)
  }

  async put(task) {
    this.tasks.set(task.taskId, task)
    if (this.tasks.size > MAX_TASKS) {
      const droppable = this.list().filter(entry => entry.status === 'succeeded' || entry.status === 'failed').slice(MAX_TASKS - 1)
      for (const entry of droppable) this.tasks.delete(entry.taskId)
    }
    await this.flush()
    return task
  }

  async remove(taskId) {
    const existed = this.tasks.delete(taskId)
    if (existed) await this.flush()
    return existed
  }

  /** Queue one atomic rewrite; concurrent callers share the order. */
  flush() {
    this.queue = this.queue.then(async () => {
      await mkdir(path.dirname(this.file), { recursive: true })
      const temporary = `${this.file}.${process.pid}.tmp`
      await writeFile(temporary, `${JSON.stringify({ version: 1, tasks: this.list() }, null, 2)}\n`, 'utf8')
      await rename(temporary, this.file)
    }).catch((error) => {
      console.warn(`[image-studio] task registry write failed: ${error?.message ?? error}`)
    })
    return this.queue
  }
}
