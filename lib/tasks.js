// Generated from src/shared/tasks.ts by npm run generate. Edit the source instead.

// src/shared/tasks.ts
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
var MAX_TASKS = 200;
function isTask(value) {
  return typeof value === "object" && value !== null && "taskId" in value && typeof value.taskId === "string" && value.taskId !== "" && (!("createdAt" in value) || typeof value.createdAt === "number") && (!("status" in value) || typeof value.status === "string");
}
var TaskStore = class {
  /** @param {string} file - absolute path of the registry file. */
  constructor(file) {
    this.file = file;
  }
  file;
  tasks = /* @__PURE__ */ new Map();
  queue = Promise.resolve();
  /** Load the registry once; an unreadable file starts empty instead of failing. */
  async load() {
    try {
      const parsed = JSON.parse(await readFile(this.file, "utf8"));
      for (const task of Array.isArray(parsed?.tasks) ? parsed.tasks : []) {
        if (isTask(task)) this.tasks.set(task.taskId, task);
      }
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "ENOENT"))
        console.warn(
          `[multimedia-station] task registry unreadable, starting empty: ${error instanceof Error ? error.message : error}`
        );
    }
  }
  /** @returns {object[]} tasks, newest first. */
  list() {
    return [...this.tasks.values()].sort(
      (left, right) => (right.createdAt ?? 0) - (left.createdAt ?? 0)
    );
  }
  get(taskId) {
    return this.tasks.get(taskId);
  }
  async put(task) {
    this.tasks.set(task.taskId, task);
    if (this.tasks.size > MAX_TASKS) {
      const droppable = this.list().filter((entry) => entry.status === "succeeded" || entry.status === "failed").slice(MAX_TASKS - 1);
      for (const entry of droppable) this.tasks.delete(entry.taskId);
    }
    await this.flush();
    return task;
  }
  async remove(taskId) {
    const existed = this.tasks.delete(taskId);
    if (existed) await this.flush();
    return existed;
  }
  /** Queue one atomic rewrite; concurrent callers share the order. */
  flush() {
    this.queue = this.queue.then(async () => {
      await mkdir(path.dirname(this.file), { recursive: true });
      const temporary = `${this.file}.${process.pid}.tmp`;
      await writeFile(
        temporary,
        `${JSON.stringify({ version: 1, tasks: this.list() }, null, 2)}
`,
        "utf8"
      );
      await rename(temporary, this.file);
    }).catch((error) => {
      console.warn(
        `[multimedia-station] task registry write failed: ${error instanceof Error ? error.message : error}`
      );
    });
    return this.queue;
  }
};
export {
  TaskStore
};
