// Generated from src/audiocpp/host.ts by npm run generate. Edit the source instead.

// src/audiocpp/host.ts
import { execFile } from "node:child_process";
import { randomUUID as randomUUID5 } from "node:crypto";
import { mkdir as mkdir3, readdir, readFile as readFile3, realpath, rename as rename3, stat, writeFile as writeFile4 } from "node:fs/promises";
import { basename, dirname as dirname2, isAbsolute, join as join4, relative, sep } from "node:path";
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

// src/audiocpp/voices.ts
import { randomUUID as randomUUID2 } from "node:crypto";
import { constants as constants2 } from "node:fs";
import { mkdir as mkdir2, open as open2, readFile as readFile2, rename as rename2, unlink, writeFile as writeFile2 } from "node:fs/promises";
import { join as join2 } from "node:path";

// src/audiocpp/generate.ts
import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { mkdir, open, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

// src/audiocpp/music.ts
function musicBody(model, text, options) {
  if (!model.trim()) throw new Error("Missing server model ID");
  if (!text.trim()) throw new Error("Missing music description");
  const { lyrics = "", stop_after } = options;
  if (typeof lyrics !== "string") throw new Error("Expected lyrics as text");
  if (stop_after === "semantic") throw new Error("Music generation requires audio output");
  return { model, request: { text, options: { ...options, lyrics } } };
}

// src/audiocpp/speech.ts
var common = [
  "seed",
  "max_tokens",
  "text_chunk_size",
  "text_chunk_mode",
  "temperature",
  "top_p",
  "top_k"
];
var drama = /* @__PURE__ */ new Set([
  ...common,
  "reference_text",
  "skip_empty_chunks",
  "postprocess_output",
  "duration_sec"
]);
var index = /* @__PURE__ */ new Set([
  ...common,
  "language",
  "emotion_alpha",
  "emotion_vector",
  "use_emotion_text",
  "emotion_text",
  "use_random_emotion",
  "interval_silence_ms",
  "do_sample",
  "trim_tail_noise",
  "length_penalty",
  "num_beams",
  "repetition_penalty",
  "text_chunk_tokens",
  "text_normalization",
  "duration_scale"
]);
function emotion(options) {
  const { emotion_alpha: alpha, emotion_text: text, emotion_vector: vector } = options;
  if (alpha !== void 0 && (typeof alpha !== "number" || !Number.isFinite(alpha) || alpha < 0 || alpha > 1))
    throw Error("emotion_alpha must be between 0 and 1");
  if (text !== void 0) {
    if (typeof text !== "string") throw Error("Expected emotion_text string");
    if (text.trim()) options.use_emotion_text = true;
    else delete options.emotion_text;
  }
  if (vector !== void 0) {
    if (typeof vector !== "string") throw Error("Expected emotion_vector string");
    if (!vector.trim()) {
      delete options.emotion_vector;
      return;
    }
    if (options.use_emotion_text) throw Error("Choose either emotion_text or emotion_vector");
    const parts = vector.split(",").map((v) => v.trim());
    if (parts.length !== 8 || parts.some(
      (v) => !/^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i.test(v) || !Number.isFinite(Number(v))
    ))
      throw Error("emotion_vector requires eight comma-separated finite numbers");
    options.emotion_vector = parts.join(",");
  }
}
function speechBody(family, model, text, wav, transcript, options) {
  if (family !== "fish_drama3" && family !== "index_tts2") throw Error("Unsupported speech family");
  if (!model.trim() || !text.trim()) throw Error("Model and input are required");
  if (!wav || wav.length % 4 !== 0 || /[^A-Za-z0-9+/=]/.test(wav) || wav.indexOf("=") !== -1 && !/^[A-Za-z0-9+/]+={1,2}$/.test(wav))
    throw Error("Expected base64 WAV reference");
  const allowed = family === "fish_drama3" ? drama : index;
  const request = {};
  for (const [key, value] of Object.entries(options)) {
    if (!allowed.has(key) || !(typeof value === "string" || typeof value === "boolean" || typeof value === "number" && Number.isFinite(value)))
      throw Error(`Unsupported speech option: ${key}`);
    request[key] = value;
  }
  const body = {
    model,
    input: text,
    voice_ref: { type: "base64", data: wav },
    response_format: "wav"
  };
  if (family === "fish_drama3") {
    const reference = transcript.trim() || (typeof request.reference_text === "string" ? request.reference_text.trim() : "");
    if (!reference) throw Error("Drama 3 requires a reference transcript in reference mode");
    body.reference_text = reference;
    delete request.reference_text;
  } else {
    emotion(request);
    for (const key of ["temperature", "duration_scale", "top_p"]) {
      const value = request[key];
      if (value !== void 0 && (typeof value !== "number" || value <= 0 || key === "top_p" && value > 1))
        throw Error(`Invalid ${key}`);
    }
  }
  if (Object.keys(request).length) body.options = request;
  return body;
}

// src/audiocpp/generate.ts
var maxWav = 128 * 1024 * 1024;
var maxRef = 8 * 1024 * 1024;
var uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function ensure(v, msg) {
  if (!v) throw Error(msg);
}
function string(v, n = 16e3) {
  ensure(typeof v === "string" && v.length <= n && !v.includes("\0"), "Invalid text");
  return v.trim();
}
function validateWav(data) {
  const bad = "Invalid or unsupported WAV";
  ensure(
    data.length >= 44 && data.toString("ascii", 0, 4) === "RIFF" && data.toString("ascii", 8, 12) === "WAVE" && data.readUInt32LE(4) + 8 === data.length,
    bad
  );
  let block = 0, frames = 0, rate = 0;
  for (let i = 12; i + 8 <= data.length; ) {
    const chunk = data.toString("ascii", i, i + 4), size = data.readUInt32LE(i + 4);
    i += 8;
    ensure(size <= data.length - i, bad);
    if (chunk === "fmt ") {
      ensure(size >= 16 && [1, 3, 65534].includes(data.readUInt16LE(i)), bad);
      rate = data.readUInt32LE(i + 4);
      block = data.readUInt16LE(i + 12);
      ensure(rate > 0 && block > 0 && data.readUInt16LE(i + 2) > 0, bad);
    }
    if (chunk === "data") {
      ensure(block && size % block === 0, bad);
      frames += size / block;
    }
    i += size + size % 2;
  }
  ensure(frames > 0, bad);
  return frames / rate;
}
function decode(raw, limit2) {
  ensure(
    typeof raw === "string" && raw.length <= Math.ceil(limit2 / 3) * 4 + 40,
    "Missing or oversized audio"
  );
  const b64 = raw.replace(/^data:audio\/wav;base64,/, "");
  ensure(b64.length % 4 === 0 && !/[^A-Za-z0-9+/=]/.test(b64), "Invalid Base64");
  const data = Buffer.from(b64, "base64");
  ensure(data.length <= limit2, "Oversized WAV");
  validateWav(data);
  return data;
}
async function audioResponse(res) {
  const reader = res.body?.getReader();
  ensure(reader, "Empty response");
  const chunks = [];
  let size = 0;
  const limit2 = res.ok ? Math.ceil(maxWav * 4 / 3) + 1048576 : 16384;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      ensure(size <= limit2, "Response too large");
      chunks.push(Buffer.from(value));
    }
  } finally {
    await reader.cancel().catch(() => {
    });
  }
  const bytes = Buffer.concat(chunks);
  if (res.ok && bytes.toString("ascii", 0, 4) === "RIFF") {
    ensure(size <= maxWav, "Oversized WAV");
    validateWav(bytes);
    return bytes;
  }
  let json2;
  try {
    json2 = JSON.parse(bytes.toString());
  } catch {
    throw Error(`audio.cpp HTTP ${res.status}: expected WAV or JSON`);
  }
  ensure(object(json2), "Invalid response");
  if (!res.ok || json2.error) {
    const msg = object(json2.error) ? json2.error.message : json2.error;
    throw Error(
      `audio.cpp HTTP ${res.status}: ${typeof msg === "string" ? msg.slice(0, 300) : "request failed"}`
    );
  }
  return decode(json2.audio, maxWav);
}
function prepare(p, schema, raw) {
  const text = string(raw.text), kind = raw.kind;
  ensure(text && p.mode === "offline", "Select an offline model and enter text");
  ensure(object(raw.options), "Invalid request options");
  const opts = { ...p.options.request, ...raw.options };
  const music = kind === "music";
  if (music) {
    ensure(p.family === "ace_music" && p.task === "gen", "Unsupported music profile");
    opts.lyrics = string(raw.lyrics);
    if (raw.duration !== void 0) opts.duration_sec = raw.duration;
  } else
    ensure(
      kind === "speech" && ["tts", "clon", "vdes"].includes(p.task),
      "Unsupported speech profile"
    );
  const { overrides, errors, unknown } = evaluate(schema, { ...p.options, request: opts });
  ensure(
    overrides && !unknown.length,
    `Invalid parameters: ${[...errors.keys(), ...unknown].join(", ")}`
  );
  const options = overrides.request ?? {};
  for (const [name, value] of Object.entries(options))
    ensure(
      !/(path|file|dir|lora|command|script|url|voice_ref|audio_ref)/i.test(name) && !(typeof value === "string" && name !== "lyrics" && (/[\\/\0]/.test(value) || value.length > 2048)),
      `Unsupported option ${name}`
    );
  if (music) return { path: "/v1/tasks/run", body: musicBody(p.id, text, options) };
  const design = raw.mode === "design";
  ensure(
    design ? p.task !== "clon" && p.family === "breeze_tts" : raw.mode === "reference" && p.task !== "vdes",
    "Unsupported voice mode"
  );
  const wav = design ? "" : decode(raw.wav, maxRef).toString("base64"), transcript = design ? "" : string(raw.transcript ?? "");
  if (p.family !== "breeze_tts")
    return {
      path: "/v1/audio/speech",
      body: speechBody(p.family, p.id, text, wav, transcript, options)
    };
  delete options.reference_text;
  const instruction = string(raw.instruction ?? "", 2048);
  ensure(
    design ? instruction : transcript,
    design ? "Describe the voice" : "Reference transcript required"
  );
  if (instruction) options.instruct = instruction;
  return {
    path: "/v1/audio/speech",
    body: {
      model: "",
      input: text,
      options,
      ...design ? {} : { voice_ref: { type: "base64", data: wav }, reference_text: transcript }
    }
  };
}
function jobs(dir, target, lease) {
  const file = join(dir, "history.json");
  let records = [];
  let tail = Promise.resolve();
  const ready = readFile(file, "utf8").then(
    (text) => {
      records = JSON.parse(text);
      for (const r of records)
        if (["queued", "running"].includes(r.status)) {
          r.status = "failed";
          r.error = "Interrupted by restart";
        }
    },
    (e) => {
      if (e.code !== "ENOENT") throw e;
    }
  );
  void ready.catch(() => {
  });
  function save() {
    const run = tail.then(async () => {
      await mkdir(dir, { recursive: true, mode: 448 });
      const tmp = join(dir, randomUUID());
      await writeFile(tmp, JSON.stringify(records), { flag: "wx", mode: 384 });
      await rename(tmp, file);
    });
    tail = run.catch(() => {
    });
    return run;
  }
  async function execute(r, p, request) {
    try {
      await lease(p, async ({ url, model }) => {
        r.status = "running";
        await save();
        const response = await fetch(url + request.path, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...request.body, model }),
          redirect: "error",
          signal: AbortSignal.timeout(36e5)
        });
        const wav = await audioResponse(response);
        const dest = join(await target(r.sessionId, true), `${r.kind}-${r.id}.wav`);
        await writeFile(dest, wav, { flag: "wx", mode: 384 });
        r.path = dest;
        r.seconds = validateWav(wav);
        r.status = "succeeded";
      });
    } catch (e) {
      r.status = "failed";
      r.error = String(e).slice(0, 500);
    }
    await save();
  }
  async function history(raw) {
    await ready;
    return records.filter((r) => r.sessionId === raw.sessionId && r.kind === raw.kind);
  }
  async function submit(raw, p, schema) {
    await ready;
    const id2 = string(raw.id, 64), sessionId = string(raw.sessionId, 512);
    ensure(uuid.test(id2) && sessionId, "Missing task or session ID");
    const old = records.find((r2) => r2.id === id2);
    if (old) {
      ensure(old.sessionId === sessionId, "Duplicate ID");
      return old;
    }
    ensure(
      records.filter((r2) => r2.status === "queued" || r2.status === "running").length < 4,
      "Queue full"
    );
    const request = prepare(p, schema, raw);
    await target(sessionId, false);
    const r = {
      id: id2,
      sessionId,
      kind: raw.kind === "music" ? "music" : "speech",
      name: p.name,
      text: string(raw.text).slice(0, 200),
      createdAt: Date.now(),
      status: "queued"
    };
    records.unshift(r);
    const finished = records.filter((r2) => r2.status === "succeeded" || r2.status === "failed").slice(200);
    records = records.filter((r2) => !finished.includes(r2));
    try {
      await save();
    } catch (e) {
      records = records.filter((x) => x !== r);
      throw e;
    }
    void execute(r, p, request).catch(() => console.warn("Could not persist audio task status"));
    return r;
  }
  async function download(raw) {
    const r = (await history(raw)).find((r2) => r2.id === raw.id);
    ensure(r?.path && r.status === "succeeded" && uuid.test(r.id), "Unknown result");
    const f = await open(r.path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try {
      const info = await f.stat();
      ensure(info.isFile() && info.size <= maxWav, "Invalid audio file");
      const data = await f.readFile();
      validateWav(data);
      return new Response(new Uint8Array(data), {
        headers: { "content-type": "audio/wav", "cache-control": "no-store" }
      });
    } finally {
      await f.close();
    }
  }
  return { history, submit, download };
}

// src/audiocpp/voices.ts
var limit = 8 * 1024 * 1024;
function voices(root) {
  const dir = join2(root, "voices"), index2 = join2(dir, "index.json");
  async function list() {
    try {
      return JSON.parse(await readFile2(index2, "utf8"));
    } catch (e) {
      if (e.code === "ENOENT") return [];
      throw e;
    }
  }
  async function save(items) {
    await mkdir2(dir, { recursive: true, mode: 448 });
    const tmp = join2(dir, randomUUID2());
    await writeFile2(tmp, JSON.stringify(items), { flag: "wx", mode: 384 });
    await rename2(tmp, index2);
  }
  function path(id2) {
    if (!/^[a-f0-9-]{36}$/.test(id2)) throw Error("Invalid voice ID");
    return join2(dir, `${id2}.wav`);
  }
  async function get(id2) {
    const voice = (await list()).find((v) => v.id === id2);
    if (!voice) throw Error("Voice not found");
    const f = await open2(path(voice.id), constants2.O_RDONLY | (constants2.O_NOFOLLOW ?? 0));
    try {
      const info = await f.stat();
      if (!info.isFile() || info.size > limit) throw Error("Invalid voice");
      const data = await f.readFile();
      validateWav(data);
      return { voice, data };
    } finally {
      await f.close();
    }
  }
  async function edit(body) {
    const items = await list();
    const existing = items.find((v) => v.id === body.id);
    if (body.action === "deleteVoice") {
      if (!existing) throw Error("Voice not found");
      await save(items.filter((v) => v !== existing));
      await unlink(path(existing.id));
      return { ok: true };
    }
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (!name || name.length > 80 || items.some((v) => v.name === name && v !== existing))
      throw Error("Invalid or duplicate voice name");
    if (body.action === "renameVoice") {
      if (!existing) throw Error("Voice not found");
      existing.name = name;
      await save(items);
      return existing;
    }
    if (body.action !== "saveVoice" || body.authorized !== true || typeof body.wav !== "string" || typeof body.transcript !== "string" || !body.transcript.trim() || body.transcript.length > 16e3 || items.some((v) => v.name === name))
      throw Error("Authorized WAV, unique name and transcript required");
    const data = Buffer.from(body.wav, "base64");
    if (data.length > limit || data.toString("base64") !== body.wav)
      throw Error("Expected WAV up to 8 MiB");
    const voice = {
      name,
      id: randomUUID2(),
      createdAt: Date.now(),
      seconds: validateWav(data),
      transcript: body.transcript.trim()
    };
    await mkdir2(dir, { recursive: true, mode: 448 });
    await writeFile2(path(voice.id), data, { flag: "wx", mode: 384 });
    try {
      await save([voice, ...items]);
    } catch (e) {
      await unlink(path(voice.id));
      throw e;
    }
    return voice;
  }
  return { list, get, edit };
}

// src/audiocpp/tools.ts
import { randomUUID as randomUUID3 } from "node:crypto";
var str = { type: "string" };
var id = { ...str, description: "Exact configured profile ID returned by audio_models." };
var entry = {
  type: "object",
  additionalProperties: false,
  required: ["id", "name"],
  properties: {
    id: str,
    name: str,
    status: str,
    kind: str,
    path: str,
    error: str,
    family: str,
    task: str,
    online: { type: "boolean" }
  }
};
var output = {
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["items"],
    properties: { items: { type: "array", items: entry } }
  },
  render: (_, value) => [{ type: "text", text: JSON.stringify(value) }]
};
function audioTools(audio) {
  const command = audio.command;
  const tool = (name, description, properties, required, run) => ({
    name,
    description,
    parameters: { type: "object", additionalProperties: false, properties, required },
    output,
    isConcurrencySafe: () => !["audio_tts", "audio_music"].includes(name),
    async execute(args, exec) {
      const sessionId = exec.agent?.id;
      if (!sessionId) throw Error("Session required");
      return { items: await run(args ?? {}, sessionId) };
    }
  });
  const row = ({ id: id2, name, status, kind, path, error }) => ({
    id: id2,
    name,
    status,
    kind,
    ...path ? { path } : {},
    ...error ? { error } : {}
  });
  const common3 = {
    profile_id: id,
    text: str,
    request_id: {
      ...str,
      description: "Optional UUID v4. Reuse for retries; use media_task to check status."
    }
  };
  function submit(kind) {
    return async (a, sessionId) => {
      if (kind === "speech" && Boolean(a.voice_id) === Boolean(a.instruction))
        throw Error("Choose exactly one voice_id or instruction");
      const r = await command({
        action: "generate",
        sessionId,
        kind,
        id: a.request_id ?? randomUUID3(),
        profileId: a.profile_id,
        text: a.text,
        options: {},
        mode: a.voice_id ? "reference" : "design",
        voiceId: a.voice_id,
        instruction: a.instruction,
        lyrics: a.lyrics ?? "",
        duration: a.duration
      });
      return [row(r)];
    };
  }
  return [
    tool(
      "audio_models",
      "List configured local offline synthesis profiles. Use only online IDs.",
      {},
      [],
      async () => {
        const data = await command({ action: "read" });
        return data.profiles.filter(
          (p) => p.mode === "offline" && ["ace_music", "breeze_tts", "fish_drama3", "index_tts2"].includes(p.family)
        ).map(({ id: id2, name, family, task, online }) => ({ id: id2, name, family, task, online }));
      }
    ),
    tool(
      "audio_voices",
      "List saved local voice names and IDs. Use authorized voices only.",
      {},
      [],
      async () => (await command({ action: "voices" })).items.map(({ id: id2, name }) => ({
        id: id2,
        name
      }))
    ),
    tool(
      "audio_tts",
      "Queue local speech on explicit request. Supply either a saved voice_id or a Breeze design instruction. Check returned id with media_task.",
      { ...common3, voice_id: str, instruction: str },
      ["profile_id", "text"],
      submit("speech")
    ),
    tool(
      "audio_music",
      "Queue local ACE music on request. text describes the music. Omit lyrics for instrumental. Check returned id via media_task.",
      { ...common3, lyrics: str, duration: { type: "number", description: "Seconds" } },
      ["profile_id", "text"],
      submit("music")
    ),
    tool(
      "media_task",
      "Read current session local audio jobs by task_id, or list recent jobs. Never submits inference. Use image_task for images.",
      { task_id: str },
      [],
      async (a, sessionId) => {
        const items = [];
        for (const kind of ["music", "speech"])
          items.push(
            ...(await command({ action: "history", kind, sessionId })).items
          );
        return items.filter((r) => !a.task_id || r.id === a.task_id).sort((a2, b) => b.createdAt - a2.createdAt).slice(0, 30).map(row);
      }
    )
  ];
}

// src/audiocpp/runtime.ts
import { spawn } from "node:child_process";
import { randomUUID as randomUUID4 } from "node:crypto";
import { mkdtemp, rm, writeFile as writeFile3 } from "node:fs/promises";
import { createServer } from "node:net";
import { dirname, join as join3 } from "node:path";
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
  const port = await freePort(), url = `http://127.0.0.1:${port}`, model = randomUUID4();
  const dir = await mkdtemp(join3(plan.dir, "run-")), config = join3(dir, "server.json");
  const clean = () => rm(dir, { recursive: true, force: true }).catch(
    () => log("Could not remove temporary configuration")
  );
  try {
    await writeFile3(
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
            if (!ended && response.ok && payload.data?.some((entry2) => entry2.id === model)) return;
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
var common2 = /* @__PURE__ */ new Map([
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
  const semantic = overlay.get(`${scope}.${name}`) ?? common2.get(name);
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
    for (const [index2, entry2] of entries.entries()) {
      const field = parseField(scope, entry2, overlay);
      if (!field || !object(entry2)) {
        warnings.push(
          `${scope}.${object(entry2) && typeof entry2.name === "string" ? entry2.name : index2}: unsupported field`
        );
        continue;
      }
      if (seen.has(field.name)) throw new Error(`${scope}.${field.name}: duplicate`);
      seen.add(field.name);
      const value = entry2.default;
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
  for (const [id2, cap] of [
    ["music", "audio.music"],
    ["tts", "audio.tts"],
    ["clone", "audio.tts.reference"],
    ["design", "audio.tts.design"]
  ])
    if (tasks.includes(id2)) capabilities.add(cap);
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
  return JSON.parse(await readFile3(file, "utf8"));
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
    join4(dirname2(server), process.platform === "win32" ? "audiocpp_cli.exe" : "audiocpp_cli"),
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
  const { id: id2, name, path, family, task, mode, device, options } = raw;
  absolute(path);
  check(
    valid(name) && valid(family) && valid(task) && valid(mode) && valid(device) && object(options)
  );
  return { id: valid(id2) ? id2 : randomUUID5(), name, path, family, task, mode, device, options };
}
function createAudio(dir, probe = discover, runtime = new Runtime(), target = async () => {
  throw Error("No session resolver");
}) {
  const library = voices(dir);
  const file = join4(dir, "profiles.json");
  let catalog;
  let selected = "";
  let mutex = Promise.resolve();
  async function trust() {
    const servers = process.env.DSH_AUDIOCPP_SERVER, roots = process.env.DSH_AUDIOCPP_ROOT;
    if (servers && roots) return { servers: [servers], roots: [roots] };
    try {
      const t = await json(join4(dir, "trust.json"));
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
    const spec = await json(await below(root, join4(root, "model_specs", `${family}.json`)));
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
  function withModel(id2, use) {
    return runtime.withModel(async () => {
      const s = await state(), p = s.profiles.find((p2) => p2.id === id2);
      check(p, "Unknown profile");
      return resolve(s, p);
    }, use);
  }
  const queue = jobs(
    dir,
    target,
    (profile2, use) => runtime.withModel(async () => {
      const s = await state();
      check(
        JSON.stringify(s.profiles.find((p) => p.id === profile2.id)) === JSON.stringify(profile2),
        "Profile changed while queued"
      );
      return resolve(s, profile2);
    }, use)
  );
  async function action(body) {
    check(object(body));
    const { action: action2 } = body;
    if (action2 === "voices") return { items: await library.list() };
    if (action2 === "saveVoice" || action2 === "renameVoice" || action2 === "deleteVoice")
      return library.edit(body);
    if (action2 === "history") return { items: await queue.history(body), status: runtime.status() };
    if (action2 === "stop") await runtime.stop();
    if (action2 === "start") {
      check(valid(body.id));
      await withModel(body.id, async () => {
      });
    }
    const s = await state();
    if (action2 === "generate") {
      const profileId = body.profileId;
      const p = s.profiles.find((p2) => p2.id === profileId);
      check(p, "Unknown profile");
      if (body.voiceId !== void 0) {
        check(body.kind === "speech" && body.mode === "reference" && !body.wav);
        const { voice, data } = await library.get(body.voiceId);
        body = { ...body, wav: data.toString("base64"), transcript: voice.transcript };
      }
      check(object(body));
      return queue.submit(body, p, parseSpec(await inspect(s.server, p.family)));
    }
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
        const index2 = s.profiles.findIndex((x) => x.id === p.id);
        if (index2 < 0) {
          check(s.profiles.length < 128);
          s.profiles.push(p);
        } else {
          if (runtime.status().activeId === p.id) await runtime.stop();
          s.profiles[index2] = p;
        }
      } else {
        if (runtime.status().activeId === body.id) await runtime.stop();
        s.profiles = s.profiles.filter((p) => p.id !== body.id);
      }
      await mkdir3(dir, { recursive: true, mode: 448 });
      const tmp = join4(dir, randomUUID5());
      await writeFile4(tmp, JSON.stringify(s), { mode: 384, flag: "wx" });
      await rename3(tmp, file);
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
        check(text.length <= 12 * 1024 * 1024, "Reference WAV limit: 8 MiB");
        const body = JSON.parse(text);
        if (body?.action === "voiceDownload") {
          const { data } = await library.get(body.id);
          return new Response(new Uint8Array(data), {
            headers: { "content-type": "audio/wav", "cache-control": "no-store" }
          });
        }
        if (body?.action === "download") return await queue.download(body);
        check(body?.action === "generate" || body?.action === "saveVoice" || text.length <= 65536);
        return send(await command(body));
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
  audioTools,
  createAudio,
  parseDiscovery
};
