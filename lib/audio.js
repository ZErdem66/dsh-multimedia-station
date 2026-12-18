// Generated from src/audiocpp/host.ts by npm run generate. Edit the source instead.

// src/audiocpp/host.ts
import { execFile } from "node:child_process";
import { randomUUID as randomUUID2 } from "node:crypto";
import { mkdir, readdir, readFile, realpath, rename, stat, writeFile as writeFile2 } from "node:fs/promises";
import { basename, dirname as dirname2, isAbsolute, join as join2, relative, sep } from "node:path";
import { promisify } from "node:util";

// src/shared/parameters.ts
var scopes = ["load", "session", "request"];
function object(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function issue(field, value) {
  if (value === void 0) return field.required ? "required" : void 0;
  switch (field.type) {
    case "string":
      return typeof value !== "string" ? "string" : field.required && !value.trim() ? "required" : void 0;
    case "bool":
      return typeof value !== "boolean" ? "bool" : void 0;
    case "enum":
      return typeof value === "string" && field.values?.includes(value) ? void 0 : "enum";
    default:
      if (typeof value !== "number" || !Number.isFinite(value) || field.type === "int" && !Number.isSafeInteger(value))
        return field.type;
      if (field.min !== void 0 && value < field.min || field.max !== void 0 && value > field.max)
        return "range";
  }
}
function evaluate(model, preset) {
  const overrides = {}, effective = {}, errors = /* @__PURE__ */ new Map();
  const known = /* @__PURE__ */ new Set();
  for (const field of model.fields) {
    const { scope, name } = field, key = `${scope}.${name}`, group = preset[scope];
    known.add(key);
    const explicit = group !== void 0 && Object.hasOwn(group, name);
    const value = explicit ? group[name] : field.default;
    const problem = issue(field, value);
    if (problem) {
      errors.set(key, problem);
      continue;
    }
    if (value === void 0) continue;
    effective[scope] ??= {};
    effective[scope][name] = value;
    if (explicit) {
      overrides[scope] ??= {};
      overrides[scope][name] = value;
    }
  }
  const unknown = [];
  for (const [scope, group] of Object.entries(preset)) {
    if (!scopes.some((s) => s === scope) || !object(group)) {
      unknown.push(scope);
      continue;
    }
    for (const name of Object.keys(group))
      if (!known.has(`${scope}.${name}`)) unknown.push(`${scope}.${name}`);
  }
  return { effective, unknown, errors, overrides: errors.size ? null : overrides };
}

// src/audiocpp/runtime.ts
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
function environment() {
  const env = {};
  for (const key of [
    "HOME",
    "SystemRoot",
    "WINDIR",
    "USERPROFILE",
    "TMPDIR",
    "TEMP",
    "TMP",
    "XDG_RUNTIME_DIR",
    "LANG"
  ])
    if (process.env[key]) env[key] = process.env[key];
  return env;
}
async function freePort() {
  const srv = createServer();
  await new Promise((resolve, reject) => {
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", resolve);
  });
  const addr = srv.address();
  await new Promise((resolve) => srv.close(() => resolve()));
  if (!addr || typeof addr === "string") throw Error("No loopback port");
  return addr.port;
}
var launch = async (plan, log) => {
  const port = await freePort(), url = `http://127.0.0.1:${port}`, model = randomUUID();
  const dir = await mkdtemp(join(plan.dir, "run-")), config = join(dir, "server.json");
  const clean = () => rm(dir, { recursive: true, force: true }).catch(
    () => log("Could not remove temporary configuration")
  );
  try {
    await writeFile(
      config,
      JSON.stringify({
        host: "127.0.0.1",
        port,
        backend: plan.backend,
        device: plan.device,
        lazy_load: true,
        max_loaded_models: 1,
        log_request_body: false,
        models: [{ ...plan.model, id: model }]
      }),
      { mode: 384 }
    );
    const child = spawn(plan.server, ["--config", config, "--no-ui"], {
      cwd: dirname(plan.server),
      env: environment(),
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true
    });
    let ended = false;
    for (const stream of [child.stdout, child.stderr])
      stream.on("data", (chunk) => log(chunk.toString().slice(-1024)));
    const exited = new Promise((resolve) => {
      child.once("error", (e) => log(e.message));
      child.once("close", (code, signal) => {
        ended = true;
        log(`exit ${code ?? signal}`);
        void clean().then(resolve);
      });
    });
    async function stop() {
      if (!ended) {
        child.kill("SIGTERM");
        const kill = setTimeout(() => {
          if (!ended) child.kill("SIGKILL");
        }, 3e3);
        try {
          await exited;
        } finally {
          clearTimeout(kill);
        }
      } else await exited;
    }
    const ready = (async () => {
      const deadline = Date.now() + 3e4;
      while (!ended && Date.now() < deadline) {
        try {
          const get = (path) => fetch(url + path, { redirect: "error", signal: AbortSignal.timeout(1500) });
          const health = await get("/health");
          await health.body?.cancel();
          if (health.ok) {
            const response = await get("/v1/models");
            const payload = await response.json();
            if (!ended && response.ok && payload.data?.some((entry) => entry.id === model)) return;
          }
        } catch {
        }
        await delay(150);
      }
      throw Error(ended ? "Server exited during startup" : "Server readiness timed out");
    })();
    return { url, model, ready, stop, exited };
  } catch (e) {
    await clean();
    throw e;
  }
};
var Runtime = class {
  constructor(spawnWorker = launch) {
    this.spawnWorker = spawnWorker;
  }
  spawnWorker;
  tail = Promise.resolve();
  current;
  key = "";
  activeId = "";
  phase = "stopped";
  logs = [];
  pending = 0;
  closed = false;
  idle;
  minutes = 0;
  log = (line) => {
    this.logs.push(
      line.replace(/\p{Cc}/gu, " ").replace(/(?:bearer|token|password|api[_-]?key)\s*[:= ]\s*\S+/gi, "[redacted]").slice(-512)
    );
    this.logs = this.logs.slice(-40);
  };
  status() {
    return {
      phase: this.phase,
      activeId: this.activeId,
      pending: this.pending,
      logs: [...this.logs]
    };
  }
  enqueue(fn) {
    clearTimeout(this.idle);
    this.pending++;
    const result = this.tail.then(async () => {
      if (this.closed) throw Error("Runtime disposed");
      return fn();
    }).finally(() => {
      this.pending--;
      if (!this.pending && !this.closed && this.current && this.minutes > 0)
        this.idle = setTimeout(() => {
          void this.stop().catch(() => this.log("Idle stop failed"));
        }, this.minutes * 6e4).unref();
    });
    this.tail = result.then(
      () => {
      },
      () => {
      }
    );
    return result;
  }
  async halt() {
    const worker = this.current;
    if (worker) {
      this.phase = "stopping";
      await worker.stop();
      this.current = void 0;
    }
    this.phase = "stopped";
    this.activeId = "";
    this.key = "";
  }
  stop() {
    return this.enqueue(() => this.halt());
  }
  async dispose() {
    this.closed = true;
    clearTimeout(this.idle);
    await this.halt();
    await this.tail;
    await this.halt();
  }
  withModel(resolve, use) {
    return this.enqueue(async () => {
      const plan = await resolve();
      const key = JSON.stringify({ ...plan, minutes: 0 });
      if (this.closed) throw Error("Runtime disposed");
      if (!this.current || this.key !== key) {
        await this.halt();
        if (this.closed) throw Error("Runtime disposed");
        this.phase = "starting";
        this.activeId = plan.id;
        this.logs = [];
        try {
          const worker = await this.spawnWorker(plan, this.log);
          this.current = worker;
          void worker.exited.then(() => {
            if (this.current === worker) {
              this.current = void 0;
              this.activeId = "";
              this.phase = this.phase === "stopping" ? "stopped" : "failed";
              clearTimeout(this.idle);
            }
          });
          if (this.closed) {
            void worker.ready.catch(() => {
            });
            throw Error("Runtime disposed");
          }
          await worker.ready;
          if (this.closed || this.current !== worker) throw Error("Server unavailable");
          this.phase = "ready";
          this.key = key;
        } catch (e) {
          await this.halt();
          this.phase = "failed";
          throw e;
        }
      }
      this.minutes = plan.minutes;
      return use({ url: this.current.url, model: this.current.model });
    });
  }
};

// src/audiocpp/spec.ts
var common = /* @__PURE__ */ new Map([
  ["seed", "seed"],
  ["duration_sec", "duration"],
  ["lyrics", "lyrics"],
  ["instruct", "instruction"],
  ["reference_text", "transcript"],
  ["language", "language"]
]);
var strings = (v) => Array.isArray(v) ? v.filter((s) => typeof s === "string") : [];
var namedChoices = /* @__PURE__ */ new Map([
  ["weight_type_full", ["native", "f32", "f16", "bf16", "q8_0"]],
  ["weight_type_conv", ["native", "f32", "f16"]],
  ["text_chunk_mode_full", ["word_budget", "tag_aware", "japanese", "endline"]]
]);
function parseField(scope, raw, overlay) {
  if (!object(raw)) return;
  const { name, type, description, required, min, max, values } = raw;
  if (typeof name !== "string" || !name.trim() || ["__proto__", "constructor", "prototype"].includes(name))
    return;
  if (type !== "int" && type !== "float" && type !== "bool" && type !== "string" && type !== "enum")
    return;
  if (required !== void 0 && typeof required !== "boolean") return;
  const field = {
    scope,
    name,
    type,
    description: typeof description === "string" ? description : "",
    required: required === true
  };
  if (type === "enum") {
    const list = values === void 0 && typeof raw.preset === "string" ? namedChoices.get(raw.preset) : values;
    const choices = strings(list);
    if (!Array.isArray(list) || !choices.length || choices.length !== list.length) return;
    field.values = [...new Set(choices)];
  }
  if (type === "int" || type === "float") {
    if (min !== void 0) {
      if (typeof min !== "number" || !Number.isFinite(min)) return;
      field.min = min;
    }
    if (max !== void 0) {
      if (typeof max !== "number" || !Number.isFinite(max)) return;
      field.max = max;
    }
    if (field.min !== void 0 && field.max !== void 0 && field.min > field.max) return;
  }
  const semantic = overlay.get(`${scope}.${name}`) ?? common.get(name);
  if (semantic) field.semantic = semantic;
  return field;
}
function parseSpec(raw, overlay = /* @__PURE__ */ new Map()) {
  if (!object(raw) || raw.schema_version !== void 0 && raw.schema_version !== 1 || typeof raw.family !== "string" || !raw.family.trim() || !object(raw.options))
    throw new Error("Expected audio.cpp model_specs v1: family + options");
  const fields = [], warnings = [];
  for (const scope of scopes) {
    const entries = raw.options[scope];
    if (entries === void 0) continue;
    if (!Array.isArray(entries)) throw new Error(`options.${scope}: expected array`);
    const seen = /* @__PURE__ */ new Set();
    for (const [index, entry] of entries.entries()) {
      const field = parseField(scope, entry, overlay);
      if (!field || !object(entry)) {
        warnings.push(
          `${scope}.${object(entry) && typeof entry.name === "string" ? entry.name : index}: unsupported field`
        );
        continue;
      }
      if (seen.has(field.name)) throw new Error(`${scope}.${field.name}: duplicate`);
      seen.add(field.name);
      const value = entry.default;
      if (value !== void 0) {
        if ((typeof value === "number" || typeof value === "boolean" || typeof value === "string") && !issue(field, value))
          field.default = value;
        else warnings.push(`${scope}.${field.name}: invalid default`);
      }
      fields.push(field);
    }
  }
  const tasks = strings(raw.tasks), modes = strings(raw.modes);
  const capabilities = new Set(
    object(raw.capabilities) ? Object.values(raw.capabilities).flatMap(strings) : []
  );
  for (const [id, cap] of [
    ["music", "audio.music"],
    ["tts", "audio.tts"],
    ["clone", "audio.tts.reference"],
    ["design", "audio.tts.design"]
  ])
    if (tasks.includes(id)) capabilities.add(cap);
  if (capabilities.has("voice_design")) capabilities.add("audio.tts.design");
  if (capabilities.has("speaker_reference") && tasks.includes("tts"))
    capabilities.add("audio.tts.reference");
  return {
    family: raw.family,
    title: typeof raw.display_name === "string" ? raw.display_name : raw.family,
    tasks,
    modes,
    capabilities: [...capabilities],
    fields,
    warnings
  };
}

// src/audiocpp/host.ts
function check(value, msg = "Invalid audio.cpp configuration") {
  if (!value) throw Error(msg);
}
var valid = (s) => typeof s === "string" && !!s.trim() && s.length < 4096 && !s.includes("\0");
function absolute(v) {
  check(valid(v) && isAbsolute(v), "Expected absolute path");
}
async function json(file) {
  const info = await stat(file);
  check(info.isFile() && info.size < 4194304);
  return JSON.parse(await readFile(file, "utf8"));
}
async function below(root, file) {
  const path = await realpath(file);
  const rel = relative(await realpath(root), path);
  check(
    !isAbsolute(rel) && rel !== ".." && !rel.startsWith(`..${sep}`),
    "Path outside approved directory"
  );
  return path;
}
async function binary(path, name) {
  absolute(path);
  const resolved = await realpath(path);
  check(
    resolved === path && basename(resolved) === name + (process.platform === "win32" ? ".exe" : "") && (await stat(path)).isFile(),
    "Use canonical audio.cpp executable path"
  );
  return path;
}
function parseDiscovery(a, b) {
  check(
    object(a) && Array.isArray(a.devices) && object(b) && object(b.loaders),
    "Unsupported discovery format"
  );
  const devices = a.devices.map((d) => {
    check(
      object(d) && valid(d.backend) && /^[a-z0-9_]+$/.test(d.backend) && typeof d.index === "number" && Number.isSafeInteger(d.index) && d.index >= 0 && valid(d.description)
    );
    return {
      id: `${d.backend}:${valid(d.pci_bus_id) ? d.pci_bus_id : `${d.index}:${d.description}`}`,
      backend: d.backend,
      index: d.index,
      description: d.description
    };
  });
  const loaders = /* @__PURE__ */ Object.create(null);
  for (const [family, loader] of Object.entries(b.loaders)) {
    if (!/^[a-z0-9][a-z0-9_-]*$/i.test(family) || !object(loader) || !object(loader.tasks)) continue;
    const tasks = /* @__PURE__ */ Object.create(null);
    for (const [task, modes] of Object.entries(loader.tasks))
      if (Array.isArray(modes) && modes.length)
        tasks[task] = modes.filter((m) => m === "offline" || m === "streaming");
    if (Object.keys(tasks).length) loaders[family] = tasks;
  }
  return { devices, loaders };
}
async function discover(server) {
  const cli = await binary(
    join2(dirname2(server), process.platform === "win32" ? "audiocpp_cli.exe" : "audiocpp_cli"),
    "audiocpp_cli"
  );
  const query = async (file, flag) => JSON.parse(
    (await promisify(execFile)(file, [flag, "--json"], {
      env: environment(),
      cwd: dirname2(server),
      windowsHide: true,
      timeout: 15e3,
      maxBuffer: 4194304,
      killSignal: "SIGKILL"
    })).stdout
  );
  return parseDiscovery(await query(server, "--list-devices"), await query(cli, "--list-loaders"));
}
function profile(raw) {
  check(object(raw));
  const { id, name, path, family, task, mode, device, options } = raw;
  absolute(path);
  check(
    valid(name) && valid(family) && valid(task) && valid(mode) && valid(device) && object(options)
  );
  return { id: valid(id) ? id : randomUUID2(), name, path, family, task, mode, device, options };
}
function createAudio(dir, probe = discover, runtime = new Runtime()) {
  const file = join2(dir, "profiles.json");
  let catalog;
  let selected = "";
  let mutex = Promise.resolve();
  async function trust() {
    const servers = process.env.DSH_AUDIOCPP_SERVER, roots = process.env.DSH_AUDIOCPP_ROOT;
    if (servers && roots) return { servers: [servers], roots: [roots] };
    try {
      const t = await json(join2(dir, "trust.json"));
      check(Array.isArray(t.servers) && Array.isArray(t.roots));
      return {
        servers: t.servers.filter(valid),
        roots: t.roots.filter(valid)
      };
    } catch {
      return { servers: [], roots: [] };
    }
  }
  async function state() {
    try {
      const data = await json(file);
      check(
        Array.isArray(data.profiles) && Number.isInteger(data.minutes) && data.minutes >= 0 && data.minutes <= 1440 && typeof data.server === "string"
      );
      return { profiles: data.profiles.map(profile), server: data.server, minutes: data.minutes };
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
      return { profiles: [], server: "", minutes: 10 };
    }
  }
  async function serverPath(server) {
    check((await trust()).servers.includes(server), "Server not approved by Host");
    return binary(server, "audiocpp_server");
  }
  async function pathFor(path) {
    for (const root of (await trust()).roots) {
      try {
        absolute(root);
        const p = await below(root, path);
        const info = await stat(p);
        if (info.isFile() && /\.gguf$/i.test(p)) return p;
        if (info.isDirectory() && (await readdir(p, { withFileTypes: true })).some(
          (f) => f.isFile() && /\.gguf$/i.test(f.name)
        ))
          return p;
      } catch {
      }
    }
    throw Error("GGUF or package unavailable outside approved roots, or disk offline");
  }
  async function inspect(server, family) {
    check(/^[a-z0-9][a-z0-9_-]*$/i.test(family));
    const root = dirname2(await serverPath(server));
    const spec = await json(await below(root, join2(root, "model_specs", `${family}.json`)));
    check(spec.family === family);
    parseSpec(spec);
    return spec;
  }
  async function resolve(s, p) {
    const server = await serverPath(s.server);
    if (!catalog || selected !== server) {
      catalog = await probe(server);
      selected = server;
    }
    const devices = catalog.devices.filter((d) => d.id === p.device), device = devices[0];
    check(device && devices.length === 1, "Re-select an available device");
    check(catalog.loaders[p.family]?.[p.task]?.includes(p.mode), "Unavailable family, task or mode");
    const path = await pathFor(p.path);
    const schema = parseSpec(await inspect(server, p.family));
    const { errors, unknown, overrides } = evaluate(schema, p.options);
    check(
      overrides && !unknown.length,
      `Review options: ${[...errors.keys(), ...unknown].join(", ")}`
    );
    for (const [scope, group] of Object.entries(overrides))
      for (const [k, v] of Object.entries(group))
        check(
          !/(path|file|dir|lora|command|script|url)/i.test(k) && !(typeof v === "string" && (/[\\/\0]/.test(v) || v.length > 2048)),
          `Unsupported option ${scope}.${k}`
        );
    return {
      server,
      dir,
      id: p.id,
      backend: device.backend,
      device: device.index,
      minutes: s.minutes,
      model: {
        family: p.family,
        path,
        task: p.task,
        mode: p.mode,
        load_options: overrides.load,
        session_options: overrides.session,
        default_request_options: overrides.request
      }
    };
  }
  function withModel(id, use) {
    return runtime.withModel(async () => {
      const s = await state(), p = s.profiles.find((p2) => p2.id === id);
      check(p, "Unknown profile");
      return resolve(s, p);
    }, use);
  }
  async function action(body) {
    check(object(body));
    const { action: action2 } = body;
    if (action2 === "stop") await runtime.stop();
    if (action2 === "start") {
      check(valid(body.id));
      await withModel(body.id, async () => {
      });
    }
    const s = await state();
    if (action2 === "spec") {
      check(valid(body.family));
      return { spec: await inspect(s.server, body.family) };
    }
    if (action2 === "configure" || action2 === "save" || action2 === "remove") {
      if (action2 === "configure") {
        check(
          typeof body.server === "string" && typeof body.minutes === "number" && Number.isInteger(body.minutes) && body.minutes >= 0 && body.minutes <= 1440
        );
        const server = await serverPath(body.server);
        const found = await probe(server);
        if (s.server !== server || s.minutes !== body.minutes) await runtime.stop();
        s.server = server;
        s.minutes = body.minutes;
        catalog = found;
        selected = server;
      } else if (action2 === "save") {
        const p = profile(body.profile);
        await resolve(s, p);
        const index = s.profiles.findIndex((x) => x.id === p.id);
        if (index < 0) {
          check(s.profiles.length < 128);
          s.profiles.push(p);
        } else {
          if (runtime.status().activeId === p.id) await runtime.stop();
          s.profiles[index] = p;
        }
      } else {
        if (runtime.status().activeId === body.id) await runtime.stop();
        s.profiles = s.profiles.filter((p) => p.id !== body.id);
      }
      await mkdir(dir, { recursive: true, mode: 448 });
      const tmp = join2(dir, randomUUID2());
      await writeFile2(tmp, JSON.stringify(s), { mode: 384, flag: "wx" });
      await rename(tmp, file);
    }
    if (action2 === "status") return runtime.status();
    const trusted = await trust();
    return {
      ...s,
      ...trusted,
      dir,
      catalog: selected === s.server ? catalog : void 0,
      status: runtime.status(),
      profiles: await Promise.all(
        s.profiles.map(async (p) => ({
          ...p,
          online: await pathFor(p.path).then(
            () => true,
            () => false
          )
        }))
      )
    };
  }
  function command(body) {
    const next = mutex.then(() => action(body));
    mutex = next.then(
      () => {
      },
      () => {
      }
    );
    return next;
  }
  const route = {
    path: "/api/image-studio/audio",
    methods: ["POST"],
    requestBody: "buffered",
    async fetch(req) {
      const send = (data, status = 200) => Response.json(data, { status, headers: { "cache-control": "no-store" } });
      const url = new URL(req.url), origin = req.headers.get("origin");
      if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || origin && origin !== url.origin || !req.headers.get("content-type")?.startsWith("application/json"))
        return send({ error: { message: "Local JSON required" } }, 403);
      try {
        const text = await req.text();
        check(text.length <= 65536);
        return send(await command(JSON.parse(text)));
      } catch (e) {
        return send(
          {
            error: {
              code: "AUDIO",
              message: (e instanceof Error ? e.message : "Audio error").slice(0, 500)
            }
          },
          400
        );
      }
    }
  };
  return { route, command, withModel, dispose: () => runtime.dispose() };
}
export {
  createAudio,
  parseDiscovery
};
