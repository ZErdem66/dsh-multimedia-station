// Generated from src/client/panel.js by npm run generate. Edit the source instead.
"use strict";
(() => {
  // src/client/library.ts
  var enLibrary = {
    tab_library: "Library",
    voiceBank: "Voices",
    allMedia: "All",
    searchMedia: "Search titles, prompts or models",
    libraryEmpty: "No matching items",
    voiceUse: "Use for speech",
    voiceName: "Voice name",
    voiceSave: "Save voice",
    voiceRename: "Rename",
    voiceDelete: "Delete voice",
    confirmVoice: "Delete this saved voice? The original recording will remain.",
    voiceConsent: "I have permission to reuse this recording",
    voiceAdd: "Add authorized WAV",
    voiceStored: "Saved voices",
    voiceSaved: "Voice saved",
    voiceScope: "Works in this session · Voices shared in this profile"
  };
  var zhLibrary = {
    tab_library: "媒体库",
    voiceBank: "音色",
    allMedia: "全部",
    searchMedia: "搜索标题、提示词或模型",
    libraryEmpty: "没有匹配的作品",
    voiceUse: "用于语音",
    voiceName: "音色名称",
    voiceSave: "保存音色",
    voiceRename: "改名",
    voiceDelete: "删除音色",
    confirmVoice: "确定删除此音色？原始录音会保留。",
    voiceConsent: "我有权使用这段录音合成语音",
    voiceAdd: "添加授权 WAV",
    voiceStored: "已存音色",
    voiceSaved: "音色已保存",
    voiceScope: "作品仅显示本会话 · 音色在当前配置中共享"
  };
  async function blobFor(body) {
    const res = await fetch("/api/image-studio/audio", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    if (!res.ok) throw Error(`HTTP ${res.status}`);
    return res.blob();
  }
  function createLibrary(React, encode) {
    const { createElement: h, useState, useEffect } = React;
    return function Library({ visible, sessionId, post, request, t, imageUrl, edit, reuse }) {
      const [voices, setVoices] = useState([]), [images, setImages] = useState([]), [audio, setAudio] = useState([]), [query, search] = useState(""), [kind, filter] = useState("all"), [error, fail] = useState(""), [revision, refresh] = useState(0), [file, setFile] = useState(null), [words, setWords] = useState(""), [name, setName] = useState(""), [consent, allow] = useState(false), [busy, block] = useState(false), [playing, play] = useState(""), [url, setUrl] = useState("");
      useEffect(() => {
        if (!visible || !sessionId) return;
        let live = true;
        fail("");
        void Promise.all([
          request(`/state?sessionId=${encodeURIComponent(sessionId)}`).then((x) => {
            if (live)
              setImages(x.tasks.filter((r) => r.sessionId === sessionId));
          }),
          post("/audio", { action: "voices" }).then((x) => {
            if (live) setVoices(x.items);
          }),
          Promise.all(
            ["music", "speech"].map((kind2) => post("/audio", { action: "history", kind: kind2, sessionId }))
          ).then((x) => {
            if (live)
              setAudio(
                x.flatMap((r) => r.items).filter((r) => r.status === "succeeded")
              );
          })
        ]).catch((e) => {
          if (live) fail(String(e));
        });
        return () => {
          live = false;
        };
      }, [visible, sessionId, revision, request, post]);
      useEffect(
        () => () => {
          if (url) URL.revokeObjectURL(url);
        },
        [url]
      );
      async function run(fn) {
        block(true);
        fail("");
        try {
          await fn();
        } catch (e) {
          fail(String(e));
        } finally {
          block(false);
        }
      }
      const button = (k, click, disabled = false) => h(
        "button",
        {
          className: "image-studio-button",
          type: "button",
          onClick: click,
          disabled: busy || disabled
        },
        t(k)
      );
      const field = (k, value, set) => h(k === "referenceWords" ? "textarea" : "input", {
        className: "image-studio-input",
        "aria-label": t(k),
        placeholder: t(k),
        value,
        onChange: (e) => set(e.target.value)
      });
      const rows = [
        ...images.flatMap(
          (r) => r.images.map(
            (img, i) => ({
              kind: "image",
              id: `${r.taskId}-${i}`,
              title: r.prompt || img.path,
              model: r.model,
              time: r.createdAt,
              img,
              r,
              i
            })
          )
        ),
        ...audio.map(
          (r) => ({ kind: r.kind, id: r.id, title: r.text, model: r.name, time: r.createdAt, r })
        ),
        ...voices.map(
          (r) => ({
            kind: "voice",
            id: r.id,
            title: r.name,
            model: r.transcript,
            time: r.createdAt,
            r
          })
        )
      ].filter(
        (r) => (kind === "all" || r.kind === kind) && `${r.title} ${r.model}`.toLowerCase().includes(query.trim().toLowerCase())
      ).sort((a, b) => b.time - a.time);
      const labels = {
        all: "allMedia",
        image: "tab_image",
        music: "tab_music",
        speech: "tab_speech",
        voice: "voiceBank"
      };
      return h(
        "div",
        { className: "image-studio-row" },
        h("small", null, t("voiceScope")),
        field("searchMedia", query, search),
        h(
          "div",
          { className: "image-studio-line" },
          ...Object.entries(labels).map(
            ([key, label]) => h(
              "button",
              {
                key,
                className: "image-studio-button",
                "aria-pressed": kind === key,
                "data-variant": kind === key ? "primary" : void 0,
                onClick: () => filter(key)
              },
              t(label)
            )
          ),
          button("audioRefresh", () => refresh(revision + 1))
        ),
        file ? h(
          "div",
          { className: "image-studio-card" },
          h("strong", null, file.name),
          field("voiceName", name, setName),
          field("referenceWords", words, setWords),
          h(
            "label",
            null,
            h("input", { type: "checkbox", checked: consent, onChange: () => allow(!consent) }),
            t("voiceConsent")
          ),
          button(
            "voiceSave",
            () => run(async () => {
              await post("/audio", {
                action: "saveVoice",
                authorized: consent,
                name,
                transcript: words,
                wav: await encode(file)
              });
              setFile(null);
              filter("voice");
              search("");
              refresh(revision + 1);
            }),
            !name.trim() || !words.trim() || !consent
          ),
          button("clear", () => setFile(null))
        ) : h(
          "label",
          { className: "image-studio-cell" },
          t("voiceAdd"),
          h("input", {
            type: "file",
            accept: ".wav,audio/wav",
            style: { width: "100%" },
            onChange: (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              if (f.size > 8388608 || f.size < 44) return fail(t("wavError"));
              setFile(f);
              setWords("");
              setName("");
              allow(false);
            }
          })
        ),
        error && h("p", { role: "alert" }, error),
        !rows.length && h("small", null, t("libraryEmpty")),
        ...rows.map((row) => {
          const { kind: kind2, id, title, model, time } = row;
          const heading = h(
            "small",
            null,
            `${t(labels[kind2])} · ${new Date(time).toLocaleString()} · ${model}`
          );
          const card = (...children) => h(
            "article",
            { key: `${kind2}-${id}`, className: "image-studio-card" },
            heading,
            h("strong", null, title),
            ...children
          );
          if (row.kind === "image") {
            const link = imageUrl(row.r.taskId, row.i);
            return card(
              h(
                "a",
                { href: link, target: "_blank", rel: "noreferrer" },
                h("img", {
                  src: link,
                  alt: title,
                  loading: "lazy",
                  style: { width: "100%", maxHeight: 200, objectFit: "contain" }
                })
              ),
              h(
                "div",
                { className: "image-studio-line" },
                h("a", { href: link, download: row.img.path.split(/[\\/]/).pop() }, t("download")),
                !row.r.outsideWorkspace && button("useAsReference", () => edit(row.img.path))
              )
            );
          }
          const blob = () => blobFor({ action: kind2 === "voice" ? "voiceDownload" : "download", id, sessionId, kind: kind2 });
          const preview = playing === id && url ? h(
            "div",
            { className: "image-studio-row" },
            visible && h("audio", { controls: true, src: url, style: { width: "100%", minWidth: 0 } }),
            h("a", { href: url, download: `${kind2}-${id}.wav` }, t("audioDownload"))
          ) : button(
            "audioPlay",
            () => run(async () => {
              setUrl(URL.createObjectURL(await blob()));
              play(id);
            })
          );
          if (row.kind === "voice") {
            const voice = row.r;
            return card(
              preview,
              h(
                "div",
                { className: "image-studio-line" },
                button("voiceUse", () => reuse({ voice, sessionId, transcript: voice.transcript })),
                button(
                  "voiceRename",
                  () => run(async () => {
                    const name2 = window.prompt(t("voiceName"), voice.name);
                    if (!name2) return;
                    await post("/audio", { action: "renameVoice", id, name: name2 });
                    refresh(revision + 1);
                  })
                ),
                button(
                  "voiceDelete",
                  () => run(async () => {
                    if (!window.confirm(t("confirmVoice"))) return;
                    await post("/audio", { action: "deleteVoice", id });
                    if (playing === id) {
                      play("");
                      setUrl("");
                    }
                    refresh(revision + 1);
                  })
                )
              )
            );
          }
          const reference = async (save) => {
            const data = await blob();
            if (data.size > 8388608) throw Error(t("wavError"));
            const f = new File([data], `${id}.wav`, { type: "audio/wav" });
            if (save) {
              setFile(f);
              setName("");
              setWords(title);
              allow(false);
            } else reuse({ sessionId, file: f, transcript: title });
          };
          return card(
            preview,
            kind2 === "speech" && h(
              "div",
              { className: "image-studio-line" },
              button("voiceUse", () => run(() => reference(false))),
              button("voiceSave", () => run(() => reference(true)))
            )
          );
        })
      );
    };
  }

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
  function update(preset, field, value) {
    const group = { ...preset[field.scope] };
    if (value === void 0) delete group[field.name];
    else group[field.name] = value;
    return { ...preset, [field.scope]: group };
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

  // src/client/preview.ts
  var enPreview = {
    specTitle: "Model parameters · Offline preview",
    specHelp: "Paste audio.cpp v1 JSON. Editing stays in this tab. Reapply a spec to check your current preset.",
    specApply: "Apply specification",
    specPreset: "Preset JSON (load / session / request)",
    specRestore: "Import preset",
    specReset: "Reset",
    specOutput: "Validated overrides",
    specOld: "Retained but excluded",
    specInvalid: "Check the highlighted fields",
    specDefault: "Default",
    specLoad: "Load",
    specSession: "Session",
    specRequest: "Request"
  };
  var zhPreview = {
    specTitle: "模型参数 · 离线预览",
    specHelp: "粘贴 audio.cpp v1 规范 JSON。编辑仅在当前标签页生效，重新应用规范可检查现有预设。",
    specApply: "应用规范",
    specPreset: "预设 JSON（load / session / request）",
    specRestore: "导入预设",
    specReset: "重置",
    specOutput: "已校验的覆盖值",
    specOld: "已保留但不参与提交",
    specInvalid: "请检查标记的参数",
    specDefault: "默认",
    specLoad: "加载",
    specSession: "会话",
    specRequest: "请求"
  };
  function createPreview({ createElement: h, useState }) {
    return function Preview({
      t,
      compact,
      initialSpec,
      initialPreset = {},
      onEdit
    }) {
      const [source, setSource] = useState(""), [model, setModel] = useState(initialSpec ? parseSpec(initialSpec) : null), [draft, setDraft] = useState(initialPreset), [error, setError] = useState(""), [text, setText] = useState(JSON.stringify(initialPreset, null, 2));
      const button = (label, onClick, disabled = false) => h("button", { className: "image-studio-button", type: "button", onClick, disabled }, t(label));
      const area = (label, value, set) => h("textarea", {
        className: "image-studio-input",
        rows: 4,
        "aria-label": label,
        placeholder: label,
        value,
        onChange: (e) => set(e.currentTarget.value)
      });
      function apply(importPreset) {
        try {
          if (importPreset) {
            const raw = JSON.parse(text);
            if (!object(raw) || scopes.some((s) => Object.hasOwn(raw, s) && !object(raw[s])))
              throw new Error(t("specPreset"));
            setDraft(raw);
            onEdit?.(raw);
          } else setModel(parseSpec(JSON.parse(source)));
          setError("");
        } catch (e) {
          setError(String(e));
        }
      }
      const result = model ? evaluate(model, draft) : null;
      function render(field) {
        const key = `${field.scope}.${field.name}`;
        const group = draft[field.scope] ?? {}, explicit = Object.hasOwn(group, field.name), value = explicit ? group[field.name] : field.default;
        const issue2 = result?.errors.get(key), numeric = field.type === "int" || field.type === "float";
        const set = (v) => {
          const next = update(draft, field, v);
          setDraft(next);
          onEdit?.(next);
          setText(JSON.stringify(next, null, 2));
        };
        const props = {
          className: "image-studio-input",
          "aria-label": key,
          "aria-invalid": !!issue2,
          value: value === void 0 ? "" : String(value),
          onChange: (event) => {
            const v = event.currentTarget.value;
            set(numeric && v !== "" ? Number(v) : field.type === "bool" ? v === "true" : v);
          }
        };
        const choices = field.type === "bool" ? ["true", "false"] : field.values;
        const control = choices ? h(
          "select",
          { ...props, className: "image-studio-select" },
          !choices.includes(props.value) && h("option", { disabled: true, value: props.value }, props.value || "—"),
          ...choices.map((v) => h("option", { key: v, value: v }, v))
        ) : field.type === "string" && ["lyrics", "instruction", "transcript"].includes(field.semantic ?? "") ? h("textarea", { ...props, rows: 3 }) : h("input", {
          ...props,
          type: numeric ? "number" : "text",
          step: field.type === "int" ? 1 : "any",
          min: field.min,
          max: field.max
        });
        return h(
          "div",
          { key, className: "image-studio-cell" },
          h(
            "div",
            { className: "image-studio-line" },
            field.name,
            field.required ? " *" : "",
            button("specReset", () => set(void 0), !explicit)
          ),
          control,
          h(
            "small",
            { className: "image-studio-muted" },
            field.description,
            " ",
            field.default !== void 0 ? `${t("specDefault")}: ${String(field.default)}` : "",
            numeric ? ` [${field.min ?? "−∞"}, ${field.max ?? "∞"}]` : ""
          ),
          issue2 && h(
            "span",
            { role: "alert", className: "image-studio-notice", "data-tone": "error" },
            `${key}: ${issue2}`
          )
        );
      }
      if (compact && model)
        return h("div", { className: "image-studio-row" }, ...model.fields.map(render));
      return h(
        "details",
        { className: "image-studio-details image-studio-connection" },
        h("summary", null, t("specTitle")),
        h(
          "div",
          { className: "image-studio-row" },
          !initialSpec && h("small", null, t("specHelp")),
          !initialSpec && area("audio.cpp model_specs JSON", source, setSource),
          !initialSpec && button("specApply", () => apply(false)),
          error && h("p", { role: "alert" }, error),
          model && result && h(
            "div",
            { className: "image-studio-row" },
            h("strong", null, model.title),
            h(
              "small",
              null,
              [model.family, ...model.tasks, ...model.modes, ...model.capabilities].join(" · ")
            ),
            area(t("specPreset"), text, setText),
            button("specRestore", () => apply(true)),
            model.warnings.length > 0 && h("p", { role: "alert" }, model.warnings.join("; ")),
            result.unknown.length > 0 && h("p", { role: "alert" }, `${t("specOld")}: ${result.unknown.join(", ")}`),
            ...scopes.map((scope) => {
              const fields = model.fields.filter((f) => f.scope === scope);
              return fields.length > 0 && h(
                "details",
                { key: scope },
                h(
                  "summary",
                  null,
                  t({ load: "specLoad", session: "specSession", request: "specRequest" }[scope]),
                  ` (${fields.length})`
                ),
                h("div", { className: "image-studio-row" }, ...fields.map(render))
              );
            }),
            result.overrides ? area(t("specOutput"), JSON.stringify(result.overrides, null, 2), () => {
            }) : h("p", { role: "alert" }, t("specInvalid"))
          )
        )
      );
    };
  }

  // src/client/composer.ts
  var enCompose = {
    voiceDesign: "Voice design",
    voiceReference: "Reference WAV",
    voicePrompt: "Voice description",
    referenceWords: "Exact words in the recording",
    audioScript: "Text to speak",
    musicStyle: "Music description",
    musicLyrics: "Lyrics",
    musicOnly: "Instrumental",
    musicSeconds: "Duration (seconds)",
    generateMusic: "Generate music",
    generateSpeech: "Generate speech",
    audioOptions: "Advanced parameters",
    audioHistory: "Recent audio",
    wavHelp: "Select an authorized WAV recording (up to 8 MiB).",
    wavError: "Invalid WAV or larger than 8 MiB",
    audioModel: "Offline model",
    audioNone: "Add a supported offline profile in Local audio settings.",
    audioPending: "Generating locally…",
    audioPlay: "Load player",
    audioDownload: "Download WAV",
    emotionText: "Emotion description",
    emotionStrength: "Emotion strength (0–1)",
    dramaHelp: "Use [sighs] or [laughs] in the script. Set sentence splitting in advanced parameters.",
    audioManage: "Local audio settings",
    audioQueued: "Queued",
    audioDone: "Saved",
    audioFailed: "Failed",
    audioReset: "Use model default"
  };
  var zhCompose = {
    voiceDesign: "音色设计",
    voiceReference: "参考音频",
    voicePrompt: "音色描述",
    referenceWords: "参考音频原文",
    audioScript: "朗读文本",
    musicStyle: "音乐描述",
    musicLyrics: "歌词",
    musicOnly: "纯音乐",
    musicSeconds: "时长（秒）",
    generateMusic: "生成音乐",
    generateSpeech: "生成语音",
    audioOptions: "高级参数",
    audioHistory: "音频记录",
    wavHelp: "选择已获授权的 WAV 录音，最多 8 MiB。",
    wavError: "无效 WAV 或文件大于 8 MiB",
    audioModel: "离线模型",
    audioNone: "请在本地音频设置中添加支持的离线档案。",
    audioPending: "正在本地生成…",
    audioPlay: "加载播放器",
    audioDownload: "下载 WAV",
    emotionText: "情绪描述",
    emotionStrength: "情绪强度（0–1）",
    dramaHelp: "可在台词中加入 [sighs]、[laughs] 等表达标签。分段模式可在高级参数中设置。",
    audioManage: "本地音频设置",
    audioQueued: "排队中",
    audioDone: "已保存",
    audioFailed: "失败",
    audioReset: "使用模型默认值"
  };
  var active = (r) => r.status === "queued" || r.status === "running";
  function readWav(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
  }
  function createComposer(React) {
    const { createElement: h, useState, useEffect } = React, Editor = createPreview(React);
    function Player({
      record: r,
      t,
      visible
    }) {
      const [url, setUrl] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
      useEffect(
        () => () => {
          if (url) URL.revokeObjectURL(url);
        },
        [url]
      );
      async function load() {
        setBusy(true);
        try {
          const res = await fetch("/api/image-studio/audio", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "download",
              sessionId: r.sessionId,
              id: r.id,
              kind: r.kind
            })
          });
          if (!res.ok) throw Error(`HTTP ${res.status}`);
          setUrl(URL.createObjectURL(await res.blob()));
          setError("");
        } catch (e) {
          setError(String(e));
        } finally {
          setBusy(false);
        }
      }
      return h(
        "div",
        { className: "image-studio-row" },
        error && h("span", { role: "alert" }, error),
        url ? visible && h("audio", { controls: true, src: url, style: { width: "100%", minWidth: 0 } }) : h(
          "button",
          { className: "image-studio-button", disabled: busy, onClick: load },
          t(busy ? "audioBusy" : "audioPlay")
        ),
        url && h("a", { href: url, download: `${r.kind}-${r.id}.wav` }, t("audioDownload"))
      );
    }
    return function Composer({
      referencePick,
      post,
      t,
      workload,
      sessionId,
      visible,
      profiles,
      onStatus
    }) {
      const music = workload === "music";
      const eligible = profiles.filter(
        (p) => p.online && p.mode === "offline" && (music ? p.family === "ace_music" : ["breeze_tts", "index_tts2", "fish_drama3"].includes(p.family))
      );
      const [voices, setVoices] = useState([]), [voiceId, chooseVoice] = useState("");
      const [id, choose] = useState(""), [text, setText] = useState(""), [instruction, describe] = useState(""), [transcript, transcribe] = useState(""), [file, setFile] = useState(null), [design, setDesign] = useState(true), [lyrics, setLyrics] = useState(""), [instrumental, toggle] = useState(true), [seconds, duration] = useState(""), [emotion, setEmotion] = useState(""), [strength, setStrength] = useState(""), [options, setOptions] = useState({}), [spec, setSpec] = useState(null), [error, setError] = useState(""), [busy, setBusy] = useState(false), [items, list] = useState([]), [refresh, bump] = useState(0), [guard] = useState({ busy: false });
      const current = eligible.find((p) => p.id === id) ?? (!id ? eligible[0] : void 0), family = current?.family, index = family === "index_tts2", breeze = family === "breeze_tts", useDesign = breeze && (current?.task === "vdes" || current?.task === "tts" && design);
      useEffect(() => {
        if (!referencePick) return void 0;
        setDesign(false);
        chooseVoice(referencePick.voice?.id ?? "");
        setFile(referencePick.file ?? null);
        transcribe(referencePick.transcript);
        if (current?.task === "vdes") choose(eligible.find((p) => p.task !== "vdes")?.id ?? "");
        return void 0;
      }, [referencePick]);
      useEffect(() => {
        if (!visible || music) return;
        let live = true;
        void post("/audio", { action: "voices" }).then((result) => {
          if (live) setVoices(result.items);
        }).catch((e) => {
          if (live) setError(String(e));
        });
        return () => {
          live = false;
        };
      }, [visible, music, post]);
      const pending = items.some(active);
      useEffect(() => {
        if (!visible || !sessionId) return;
        let live = true;
        let timer;
        async function poll() {
          try {
            const result = await post("/audio", {
              action: "history",
              sessionId,
              kind: workload
            });
            if (live) {
              list(result.items);
              onStatus(result.status);
              if (result.items.some(active)) timer = setTimeout(poll, 1800);
            }
          } catch (e) {
            if (live) setError(String(e));
          }
        }
        void poll();
        return () => {
          live = false;
          clearTimeout(timer);
        };
      }, [visible, sessionId, workload, refresh, post]);
      useEffect(() => {
        if (!visible || !family) return;
        let live = true;
        void post("/audio", { action: "spec", family }).then((raw) => {
          if (!live) return;
          const { spec: spec2 } = raw;
          const request = spec2.options.request?.filter(
            (f) => ![
              "lyrics",
              "duration_sec",
              "instruct",
              "reference_text",
              "emotion_text",
              "emotion_alpha",
              "use_emotion_text"
            ].includes(f.name) && !/(path|file|lora|^stream_)/i.test(f.name)
          ) ?? [];
          setSpec({ ...spec2, options: { request } });
        }).catch((e) => {
          if (live) setError(String(e));
        });
        return () => {
          live = false;
        };
      }, [visible, family, post]);
      async function submit() {
        if (guard.busy || !visible || !current || pending) return;
        guard.busy = true;
        setBusy(true);
        setError("");
        try {
          const request = { ...options.request };
          if (index && emotion.trim()) request.emotion_text = emotion;
          if (index && strength !== "") request.emotion_alpha = Number(strength);
          const payload = music ? {
            lyrics: instrumental ? "" : lyrics,
            duration: seconds === "" ? void 0 : Number(seconds)
          } : useDesign ? { mode: "design", instruction } : {
            mode: "reference",
            voiceId: voiceId || void 0,
            wav: file ? await readWav(file) : "",
            transcript: index ? "" : transcript
          };
          await post("/audio", {
            action: "generate",
            sessionId,
            kind: workload,
            profileId: current.id,
            id: crypto.randomUUID(),
            text,
            options: request,
            ...payload
          });
        } catch (e) {
          setError(String(e));
        } finally {
          bump(refresh + 1);
          guard.busy = false;
          setBusy(false);
        }
      }
      const field = (key, value, set, numeric = false, hint = "") => h(
        "label",
        { className: "image-studio-cell" },
        t(key),
        h(numeric ? "input" : "textarea", {
          className: "image-studio-input",
          type: numeric ? "number" : void 0,
          step: "any",
          rows: key === "audioScript" || key === "musicLyrics" ? 5 : 3,
          value,
          placeholder: hint,
          onChange: (e) => set(e.currentTarget.value)
        })
      );
      const missing = !current || !text.trim() || !sessionId || (music ? !instrumental && !lyrics.trim() : useDesign ? !instruction.trim() : voiceId ? !voices.some((v) => v.id === voiceId) : !file || !index && !transcript.trim());
      return h(
        "div",
        { className: "image-studio-row" },
        h(
          "div",
          { className: "image-studio-card" },
          h(
            "label",
            { className: "image-studio-cell" },
            t("audioModel"),
            h(
              "select",
              {
                className: "image-studio-select",
                value: current?.id ?? "",
                onChange: (e) => {
                  choose(e.currentTarget.value);
                  setOptions({});
                  setError("");
                }
              },
              !current && h("option", { value: "" }, "—"),
              ...eligible.map((p) => h("option", { key: p.id, value: p.id }, p.name))
            )
          ),
          !current && h("small", null, t("audioNone")),
          breeze && current?.task === "tts" && h(
            "div",
            { className: "image-studio-tabs" },
            ...[false, true].map(
              (v) => h(
                "button",
                {
                  key: String(v),
                  className: "image-studio-button",
                  "aria-pressed": v === design,
                  onClick: () => setDesign(v)
                },
                t(v ? "voiceDesign" : "voiceReference")
              )
            )
          ),
          field(music ? "musicStyle" : "audioScript", text, setText),
          family === "fish_drama3" && h("small", null, t("dramaHelp")),
          music && h(
            "label",
            { className: "image-studio-line" },
            h("input", {
              type: "checkbox",
              checked: instrumental,
              onChange: () => toggle(!instrumental)
            }),
            t("musicOnly")
          ),
          music && !instrumental && field("musicLyrics", lyrics, setLyrics),
          music && field(
            "musicSeconds",
            seconds,
            duration,
            true,
            String(current?.options.request?.duration_sec ?? 30)
          ),
          !music && useDesign && field("voicePrompt", instruction, describe),
          !music && !useDesign && h(
            "label",
            { className: "image-studio-cell" },
            t("voiceStored"),
            h(
              "select",
              {
                className: "image-studio-select",
                value: voiceId,
                onChange: (e) => {
                  chooseVoice(e.currentTarget.value);
                  setFile(null);
                  transcribe("");
                }
              },
              h("option", { value: "" }, t("voiceReference")),
              ...voices.map((v) => h("option", { key: v.id, value: v.id }, v.name))
            )
          ),
          !music && !voiceId && !useDesign && h(
            "label",
            { className: "image-studio-cell" },
            t("voiceReference"),
            h("input", {
              type: "file",
              style: { width: "100%" },
              accept: ".wav,audio/wav",
              onChange: (e) => {
                const f = e.currentTarget.files?.[0];
                setError("");
                if (f && (f.size > 8388608 || f.size < 44)) {
                  setFile(null);
                  setError(t("wavError"));
                  e.currentTarget.value = "";
                  return;
                }
                setFile(f ?? null);
              }
            }),
            h("small", null, file?.name ?? t("wavHelp"))
          ),
          !music && !useDesign && !voiceId && !index && field("referenceWords", transcript, transcribe),
          index && field("emotionText", emotion, setEmotion),
          index && field("emotionStrength", strength, setStrength, true, t("audioReset")),
          spec && current && h(
            "details",
            { className: "image-studio-details" },
            h("summary", null, t("audioOptions")),
            h(Editor, {
              key: current.id,
              t,
              compact: true,
              initialSpec: spec,
              initialPreset: options,
              onEdit: setOptions
            })
          ),
          error && h("p", { role: "alert" }, error),
          h(
            "button",
            {
              className: "image-studio-button",
              "data-variant": "primary",
              disabled: missing || busy || pending,
              onClick: submit
            },
            t(busy || pending ? "audioPending" : music ? "generateMusic" : "generateSpeech")
          )
        ),
        items.length > 0 && h("strong", null, t("audioHistory")),
        ...items.map(
          (r) => h(
            "div",
            { className: "image-studio-card", key: r.id },
            h("strong", null, r.text),
            h(
              "small",
              null,
              `${r.name} · ${new Date(r.createdAt).toLocaleString()} · ${t({ running: "audioPending", queued: "audioQueued", failed: "audioFailed", succeeded: "audioDone" }[r.status])}`
            ),
            r.error && h("span", { role: "alert" }, r.error),
            r.path && h("small", null, r.path),
            r.status === "succeeded" && h(Player, { record: r, visible, t })
          )
        )
      );
    };
  }

  // src/client/audio.ts
  var empty = {
    id: "",
    name: "",
    path: "",
    family: "",
    task: "",
    mode: "offline",
    device: "",
    options: {}
  };
  var tasksByPage = { music: ["gen"], speech: ["tts", "clon", "vdes"] };
  var enAudio = {
    ...enCompose,
    audioShared: "Shared server",
    audioEmpty: "No profiles yet. Save and detect the server to add one.",
    audioDetectHint: "Save and detect to edit profiles.",
    audioTitle: "Local audio · audio.cpp",
    audioRefresh: "Refresh",
    audioDetect: "Save and detect",
    audioDevice: "Device",
    audioFamily: "Family",
    audioTask: "Task",
    audioMode: "Mode",
    audioName: "Profile name",
    audioPath: "GGUF file or package folder",
    audioIdle: "Stop after idle minutes (0 = keep running)",
    audioSave: "Save profile",
    audioRemove: "Remove profile",
    audioEdit: "Edit / relocate",
    audioNew: "New profile",
    audioStart: "Start",
    audioStop: "Stop server",
    audioOffline: "Offline",
    audioHelp: "Approve local paths in trust.json under this private folder (servers and roots arrays), then refresh.",
    audioReady: "Ready · weights load on first request",
    audioLoad: "Load parameter form",
    audioStopped: "Stopped",
    audioBusy: "Working…"
  };
  var zhAudio = {
    ...zhCompose,
    audioShared: "共享服务",
    audioEmpty: "暂无档案。请先保存并探测服务，再添加档案。",
    audioDetectHint: "编辑档案前请先保存并探测。",
    audioTitle: "本地音频 · audio.cpp",
    audioRefresh: "刷新",
    audioDetect: "保存并探测",
    audioDevice: "设备",
    audioFamily: "模型家族",
    audioTask: "任务",
    audioMode: "模式",
    audioName: "档案名称",
    audioPath: "GGUF 文件或模型包目录",
    audioIdle: "空闲停止分钟数（0 为常驻）",
    audioSave: "保存档案",
    audioRemove: "移除档案",
    audioEdit: "编辑 / 重新定位",
    audioNew: "新建档案",
    audioStart: "启动",
    audioStop: "停止服务",
    audioOffline: "离线",
    audioHelp: "请在以下私有目录的 trust.json 设置获准程序 servers 和模型根目录 roots 两个数组，再刷新。",
    audioReady: "服务就绪 · 首次请求时加载权重",
    audioLoad: "载入参数表单",
    audioStopped: "已停止",
    audioBusy: "处理中…"
  };
  function createAudioPanel(React) {
    const Composer = createComposer(React), Preview = createPreview(React), { createElement: h, useState, useEffect } = React;
    return function AudioPanel({
      post,
      t,
      referencePick,
      sessionId,
      workload,
      visible
    }) {
      const [data, setData] = useState(null), [status, setStatus] = useState(null), [changed, setChanged] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(""), [server, setServer] = useState(""), [minutes, setMinutes] = useState("10"), [draft, setDraft] = useState(empty), [spec, setSpec] = useState(null);
      async function run(action, extra = {}) {
        setBusy(true);
        setError("");
        try {
          const result = await post("/audio", { action, ...extra });
          if (action === "spec") {
            setSpec(result.spec);
            return;
          }
          setData(result);
          setStatus(result.status);
          if (!changed || action === "configure") {
            setServer(result.server || result.servers[0] || "");
            setMinutes(String(result.minutes));
            setChanged(false);
          }
          if (["configure", "save", "remove"].includes(action)) {
            setDraft(empty);
            setSpec(null);
          }
        } catch (e) {
          setError(String(e));
        } finally {
          setBusy(false);
        }
      }
      useEffect(() => {
        if (visible) void run("read");
        return void 0;
      }, [visible]);
      useEffect(() => {
        if (!visible || busy || !status?.activeId) return;
        let active2 = true;
        const timer = setInterval(() => {
          void post("/audio", { action: "status" }).then((x) => {
            if (active2) setStatus(x);
          }).catch((e) => {
            if (active2) setError(String(e));
          });
        }, 3e3);
        return () => {
          active2 = false;
          clearInterval(timer);
        };
      }, [visible, busy, post, status?.activeId]);
      const button = (key, click, disabled = false) => h(
        "button",
        {
          className: "image-studio-button",
          type: "button",
          disabled: busy || disabled,
          onClick: click
        },
        t(key)
      );
      const field = (label, value, change, list) => {
        const props = {
          className: list ? "image-studio-select" : "image-studio-input",
          value,
          disabled: busy,
          onChange: (e) => change(e.currentTarget.value)
        };
        return h(
          "label",
          { className: "image-studio-cell" },
          label,
          list ? h(
            "select",
            props,
            h("option", { value: "" }, "—"),
            ...list.map(([id, name]) => h("option", { key: id, value: id }, name ?? id))
          ) : h("input", props)
        );
      };
      const accepts = (task) => tasksByPage[workload].includes(task);
      const profiles = data?.profiles.filter((p) => accepts(p.task)) ?? [];
      const cat = data?.catalog, tasks = cat?.loaders[draft.family] ?? {}, modes = tasks[draft.task] ?? [];
      const line = (...items) => h("div", { className: "image-studio-line" }, ...items);
      return h(
        "div",
        { className: "image-studio-row" },
        error && h("p", { role: "alert" }, error),
        h(Composer, {
          referencePick,
          sessionId,
          profiles,
          workload,
          t,
          visible,
          post,
          onStatus: setStatus
        }),
        h(
          "details",
          { className: "image-studio-details" },
          h("summary", null, t("audioManage")),
          h(
            "div",
            { className: "image-studio-row" },
            h(
              "div",
              { className: "image-studio-card" },
              h("strong", null, t("audioTitle"), " · ", t("audioShared")),
              line(
                button("audioRefresh", () => run("read")),
                button("audioStop", () => run("stop"), !status?.activeId),
                busy ? t("audioBusy") : null
              ),
              status && h(
                "div",
                null,
                status.phase === "ready" ? t("audioReady") : status.phase === "stopped" ? t("audioStopped") : status.phase,
                " ",
                data?.profiles.find((x) => x.id === status.activeId)?.name
              ),
              status && status.logs.length > 0 && h(
                "pre",
                { style: { maxHeight: 180, overflow: "auto", whiteSpace: "pre-wrap" } },
                status.logs.join("\n")
              ),
              data && h(
                "div",
                { className: "image-studio-row" },
                h("small", { style: { overflowWrap: "anywhere" } }, t("audioHelp"), " ", data.dir),
                field(
                  "audiocpp_server",
                  server,
                  (v) => {
                    setChanged(true);
                    setServer(v);
                  },
                  data.servers.map((s) => [s])
                ),
                field(t("audioIdle"), minutes, (v) => {
                  setChanged(true);
                  setMinutes(v);
                }),
                button(
                  "audioDetect",
                  () => run("configure", { server, minutes: Number(minutes) }),
                  !server || !minutes.trim()
                ),
                !cat && profiles.length > 0 && h("small", null, t("audioDetectHint"))
              )
            ),
            data && profiles.length === 0 && h("p", { className: "image-studio-muted" }, t("audioEmpty")),
            ...profiles.map(
              (p) => h(
                "div",
                { className: "image-studio-card", key: p.id },
                h("strong", null, p.name, p.online ? "" : ` · ${t("audioOffline")}`),
                h(
                  "small",
                  { style: { overflowWrap: "anywhere" } },
                  p.family,
                  " · ",
                  p.task,
                  " · ",
                  p.path
                ),
                line(
                  button("audioStart", () => run("start", { id: p.id }), !p.online),
                  button(
                    "audioEdit",
                    () => {
                      setDraft(p);
                      setSpec(null);
                    },
                    !cat
                  ),
                  button("audioRemove", () => run("remove", { id: p.id }))
                )
              )
            ),
            cat && h(
              "div",
              { className: "image-studio-row" },
              button("audioNew", () => {
                setDraft(empty);
                setSpec(null);
              }),
              field(t("audioName"), draft.name, (name) => setDraft({ ...draft, name })),
              field(t("audioPath"), draft.path, (path) => setDraft({ ...draft, path })),
              h("small", { style: { overflowWrap: "anywhere" } }, data?.roots.join(" · ")),
              field(
                t("audioDevice"),
                draft.device,
                (device) => setDraft({ ...draft, device }),
                cat.devices.map((d) => [d.id, `${d.backend} ${d.index} · ${d.description}`])
              ),
              field(
                t("audioFamily"),
                draft.family,
                (family) => {
                  setDraft({ ...draft, family, task: "", options: {} });
                  setSpec(null);
                },
                Object.keys(cat.loaders).filter((f) => Object.keys(cat.loaders[f] ?? {}).some(accepts)).sort().map((s) => [s])
              ),
              field(
                t("audioTask"),
                draft.task,
                (task) => setDraft({ ...draft, task, mode: tasks[task]?.[0] ?? "" }),
                Object.keys(tasks).filter(accepts).map((s) => [s])
              ),
              field(
                t("audioMode"),
                draft.mode,
                (mode) => setDraft({ ...draft, mode }),
                modes.map((s) => [s])
              ),
              button("audioLoad", () => run("spec", { family: draft.family }), !draft.family),
              spec ? h(Preview, {
                t,
                initialSpec: spec,
                initialPreset: draft.options,
                onEdit: (options) => setDraft({ ...draft, options })
              }) : null,
              button(
                "audioSave",
                () => run("save", { profile: draft }),
                !draft.name.trim() || !draft.path || !draft.device || !modes.includes(draft.mode)
              )
            )
          )
        )
      );
    };
  }

  // src/client/form.ts
  var SETTLED = /* @__PURE__ */ new Set(["succeeded", "failed", "unconfirmed"]);
  var UNCERTAIN_CODES = /* @__PURE__ */ new Set(["SUBMIT_UNCERTAIN", "NO_TASK_ID"]);
  function isActive(status) {
    return !SETTLED.has(status);
  }
  function isUncertain(error) {
    return error.network === true || error.malformed === true || UNCERTAIN_CODES.has(error.code ?? "") || typeof error.status === "number" && error.status >= 500;
  }
  function profileToConfig(profile) {
    return {
      id: profile?.id ?? "",
      name: profile?.name ?? "",
      apiBase: profile?.apiBase ?? "",
      modelsUrl: profile?.modelsUrlCustom === true ? profile.modelsUrl : "",
      busy: false
    };
  }
  function submissionBody(form, sessionId, n, width, height, localFile) {
    const body = {
      sessionId,
      kind: form.mode,
      model: form.model,
      prompt: form.prompt,
      n
    };
    if (form.mode === "edit" && !localFile) body.images = [form.reference.trim()];
    if (width !== "") body.size = `${Number(width)}x${Number(height)}`;
    if (form.quality.trim() !== "") body.quality = form.quality.trim();
    return body;
  }

  // src/client/panel.js
  window.__ModuleLoader__.load({
    id: "dsh-multimedia-station",
    factory(require2) {
      const React = require2("react");
      const h = React.createElement;
      const Library = createLibrary(React, readWav);
      const AudioPanel = createAudioPanel(React);
      const Preview = createPreview(React);
      const { useCallback, useEffect, useId, useRef, useState } = React;
      const NS = "imageStudio";
      const TAB_ID = "dsh-multimedia-station";
      const TAB_KIND = "image-studio";
      const API = "/api/image-studio";
      const workloads = ["image", "music", "speech", "library"];
      const POLL_MS = 5e3;
      const en = {
        workload: "Task",
        tab_image: "Image",
        tab_music: "Music",
        tab_speech: "Speech",
        advancedTools: "Advanced tools",
        ...enLibrary,
        ...enPreview,
        ...enAudio,
        list: "List",
        gallery: "Gallery",
        upload: "Upload",
        pick: "Choose from results",
        clear: "Clear",
        download: "Download",
        badFile: "Choose a valid PNG, JPEG, WebP or GIF up to 16 MiB.",
        local: "Local image · uploaded on submission",
        modelCount: "{count} models",
        needPrompt: "Enter a prompt",
        needReference: "Add a reference image",
        autoTier: "Auto",
        title: "Multimedia Station",
        guideDescription: "Generate and edit images with an OpenAI-compatible API",
        loading: "Loading…",
        loadFailed: "Failed to load: {message}",
        retry: "Retry",
        backendMissing: "The panel backend is not registered on the Host. The agent tools still work; reload the page or restart DSH.",
        keyMissing: "API key not configured",
        keyConfigured: "API key configured",
        keyLabel: "API key (stored as {env})",
        keyPlaceholder: "Paste the API key",
        keyHint: "Saved in the DSH credential store as {env}; it is never written into workspace files. You can also set the environment variable {env} before starting DSH.",
        keyReadOnly: "The credential store is read-only here. Set the environment variable {env} before starting DSH.",
        connection: "API connection",
        apiBase: "API base",
        apiBasePlaceholder: "https://api.openai.com",
        apiBaseHint: "Origin only: scheme and host, with an optional port. The key is sent only to this origin and the model catalog origin. Changes take effect after Save connection.",
        modelsUrl: "Model catalog URL",
        modelsUrlPlaceholder: "Leave empty to use {apiBase}/v1/models",
        modelsUrlHint: "Optional; some providers expose the catalog at a different address.",
        configSave: "Save connection",
        configSaving: "Saving…",
        configSaved: "Connection settings saved.",
        configFailed: "Saving connection settings failed: {message}",
        apiBaseRequired: "API base is required.",
        profiles: "Profile",
        profileName: "Profile name",
        profileNamePlaceholder: "e.g. OpenAI or Local",
        newProfile: "New profile",
        newProfileName: "New connection",
        deleteProfile: "Delete profile",
        deleteConfirm: 'Delete connection profile "{name}"? The saved key stays in the credential store.',
        profileCreated: "Created profile {name}.",
        profileSwitched: "Switched to {name}.",
        profileDeleted: "Profile deleted.",
        profileSwitchFailed: "Switching profiles failed: {message}",
        profileDeleteFailed: "Deleting the profile failed: {message}",
        keyKeepPlaceholder: "Leave empty to keep the saved key",
        connectionHint: "Each profile keeps its own API base, model catalog URL, and key reference.",
        models: "Model",
        modelsChoose: "Choose a model",
        modelsRefresh: "Refresh models",
        modelsLoading: "Querying…",
        modelsFailed: "Model query failed: {message}",
        modelsSource: "{count} image models · {source}",
        modelsFallback: "the primary catalog URL was blocked, so the API origin answered",
        modelsEmpty: "This key has no usable image model. Check the key group and permissions.",
        modelsUnavailable: "{model} (not available now)",
        mode: "Mode",
        modeGenerate: "Text to image",
        modeEdit: "Edit image",
        prompt: "Prompt",
        promptPlaceholder: "Describe the image",
        reference: "Reference image path",
        referencePlaceholder: "path inside the working directory, e.g. image-studio/reference.png",
        referenceHint: "Edits need a model whose documentation confirms edit support. This panel sends one reference image; the agent tool accepts several.",
        advanced: "Optional parameters",
        optionalHint: "Leave a field empty unless the model documentation confirms it.",
        size: "Size",
        customSize: "Custom",
        autoSize: "Model default",
        ratio: "Aspect ratio",
        tier: "Resolution",
        width: "Width (px)",
        height: "Height (px)",
        landscape: "Landscape",
        portrait: "Portrait",
        sizeHint: "Suggested sizes only. Supported dimensions vary by model.",
        sizeInvalid: "Enter a positive whole number of pixels for each dimension.",
        quality: "Quality",
        count: "Images",
        countInvalid: "Images must be a whole number from 1 to 10.",
        submit: "Generate (billed)",
        submitEdit: "Edit (billed)",
        submitting: "Submitting…",
        submitted: "Submitted task {taskId}.",
        submitFailed: "Submission failed: {message}",
        submitUncertain: "Submission outcome is uncertain: {message}",
        uncertain: "The server may have accepted and billed this request. Check the usage log before submitting again.",
        outputDir: "Images are saved under {dir} in the working directory.",
        tasks: "Tasks",
        tasksEmpty: "No task yet.",
        statusSubmitting: "Submitting",
        statusQueued: "Queued",
        statusRunning: "Running",
        statusSucceeded: "Succeeded",
        statusFailed: "Failed",
        statusUnconfirmed: "Unconfirmed",
        statusUnknown: "Unknown",
        poll: "Refresh status",
        pollFailed: "Refreshing failed: {message}",
        reuse: "Reuse prompt",
        useAsReference: "Use as reference",
        forget: "Remove",
        copyPrompt: "Copy prompt",
        copied: "Copied",
        copyFailed: "Copy failed. Select the prompt below to copy it.",
        expandRecord: "Show details",
        collapseRecord: "Hide details",
        chooseImage: "Expand to choose an image",
        saveWarning: "Save failed",
        pollWarning: "Refresh failed",
        forgetHint: "Removes the local record only; the server task is not cancelled.",
        forgetBlocked: "The local record can be removed once the task has ended.",
        saveError: "Images were not saved: {message} Refresh the same task again while its result link is valid.",
        outsideWorkspace: "Saved in the plugin data directory outside the workspace.",
        imageAlt: "Result image {index}"
      };
      const zh = {
        workload: "任务类型",
        tab_image: "图像",
        tab_music: "音乐",
        tab_speech: "语音",
        advancedTools: "高级工具",
        ...zhLibrary,
        ...zhPreview,
        ...zhAudio,
        list: "列表",
        gallery: "画廊",
        upload: "上传图片",
        pick: "从生成记录选择",
        clear: "清除",
        download: "下载",
        badFile: "请选择 16 MiB 以内的 PNG、JPEG、WebP 或 GIF 图片。",
        local: "本地图片 · 提交时上传",
        title: "多媒体工作台",
        modelCount: "{count} 个模型",
        needPrompt: "请填写提示词",
        needReference: "请填写参考图路径",
        autoTier: "自动",
        guideDescription: "用 OpenAI 兼容接口文生图、改图并轮询任务",
        loading: "加载中…",
        loadFailed: "加载失败：{message}",
        retry: "重试",
        backendMissing: "面板后端未在 Host 上注册。Agent 工具仍可使用；请刷新页面或重启 DSH。",
        keyMissing: "尚未配置 API 密钥",
        keyConfigured: "API 密钥已配置",
        keyLabel: "API 密钥（保存为 {env}）",
        keyPlaceholder: "粘贴 API 密钥",
        keyHint: "保存到 DSH 凭据存储的 {env}，不会写入工作区文件。也可以在启动 DSH 前设置环境变量 {env}。",
        keyReadOnly: "当前凭据存储不可写。请在启动 DSH 前设置环境变量 {env}。",
        connection: "API 连接",
        apiBase: "API 地址",
        apiBasePlaceholder: "https://api.openai.com",
        apiBaseHint: "只填协议和域名（可含端口），不要带 /v1 或其他路径。密钥只会发往这个地址和模型列表地址；修改后请点「保存连接设置」生效。",
        modelsUrl: "模型列表地址",
        modelsUrlPlaceholder: "留空则使用 {apiBase}/v1/models",
        modelsUrlHint: "可选；部分服务商的模型列表地址与 API 地址不同。",
        configSave: "保存连接设置",
        configSaving: "保存中…",
        configSaved: "连接设置已保存。",
        configFailed: "保存连接设置失败：{message}",
        apiBaseRequired: "API 地址不能为空。",
        profiles: "连接配置",
        profileName: "配置名称",
        profileNamePlaceholder: "例如 OpenAI 或本地服务",
        newProfile: "新建配置",
        newProfileName: "新连接",
        deleteProfile: "删除配置",
        deleteConfirm: "删除连接配置「{name}」？已保存的密钥仍会保留在凭据存储中。",
        profileCreated: "已创建配置 {name}。",
        profileSwitched: "已切换到 {name}。",
        profileDeleted: "连接配置已删除。",
        profileSwitchFailed: "切换连接配置失败：{message}",
        profileDeleteFailed: "删除连接配置失败：{message}",
        keyKeepPlaceholder: "留空则保留已保存的密钥",
        connectionHint: "每个配置保存自己的 API 地址、模型列表地址和密钥引用。",
        models: "模型",
        modelsChoose: "选择模型",
        modelsRefresh: "刷新模型",
        modelsLoading: "查询中…",
        modelsFailed: "模型查询失败：{message}",
        modelsSource: "{count} 个生图模型 · {source}",
        modelsFallback: "首选模型地址被拦截，已改用 API 地址查询",
        modelsEmpty: "当前密钥下没有可用的图像模型，请检查分组和权限。",
        modelsUnavailable: "{model}（当前不可用）",
        mode: "模式",
        modeGenerate: "文生图",
        modeEdit: "改图",
        prompt: "提示词",
        promptPlaceholder: "描述你想生成的画面",
        reference: "参考图路径",
        referencePlaceholder: "工作目录内的路径，例如 image-studio/reference.png",
        referenceHint: "改图需要模型说明确认支持 edits。本面板只发送一张参考图；多张请让 Agent 调用工具。",
        advanced: "可选参数",
        optionalHint: "未在模型说明中确认的请留空。",
        size: "尺寸",
        customSize: "自定义",
        autoSize: "模型默认",
        ratio: "宽高比",
        tier: "分辨率",
        width: "宽度 (px)",
        height: "高度 (px)",
        landscape: "横向",
        portrait: "纵向",
        sizeHint: "预设为建议尺寸，实际支持的尺寸取决于模型。",
        sizeInvalid: "宽度和高度都必须是正整数。",
        quality: "质量",
        count: "张数",
        countInvalid: "张数必须是 1 到 10 的整数。",
        submit: "生成（计费）",
        submitEdit: "改图（计费）",
        submitting: "提交中…",
        submitted: "已提交任务 {taskId}。",
        submitFailed: "提交失败：{message}",
        submitUncertain: "提交结果不确定：{message}",
        uncertain: "服务器可能已受理并计费。请先核对使用日志，再决定是否重新提交。",
        outputDir: "图片保存在工作目录下的 {dir}。",
        tasks: "生成记录",
        tasksEmpty: "生成的图片和任务进度会显示在这里。",
        statusSubmitting: "提交中",
        statusQueued: "排队中",
        statusRunning: "生成中",
        statusSucceeded: "已完成",
        statusFailed: "失败",
        statusUnconfirmed: "提交结果不确定",
        statusUnknown: "未知",
        poll: "刷新状态",
        pollFailed: "刷新失败：{message}",
        reuse: "复用提示词",
        useAsReference: "用作参考图",
        forget: "移除",
        copyPrompt: "复制提示词",
        copied: "已复制",
        copyFailed: "复制失败，请选中下方提示词手动复制。",
        expandRecord: "展开详情",
        collapseRecord: "收起详情",
        chooseImage: "展开选择图片",
        saveWarning: "保存失败",
        pollWarning: "刷新失败",
        forgetHint: "只移除本地记录，不会取消服务器任务。",
        forgetBlocked: "任务结束后才能移除本地记录。",
        saveError: "图片保存失败：{message} 请在结果链接有效期内再次刷新该任务。",
        outsideWorkspace: "图片已保存在工作区外的插件数据目录。",
        imageAlt: "结果图片 {index}"
      };
      const STATUS_KEYS = {
        submitting: "statusSubmitting",
        queued: "statusQueued",
        running: "statusRunning",
        succeeded: "statusSucceeded",
        failed: "statusFailed",
        unconfirmed: "statusUnconfirmed",
        unknown: "statusUnknown"
      };
      const tiers = ["1K", "1.5K", "2K"];
      const landscape = [
        ["3:2", [1056, 704], [1536, 1024], [2016, 1344]],
        ["4:3", [1024, 768], [1536, 1152], [2048, 1536]],
        ["7:5", [1008, 720], [1568, 1120], [2016, 1440]],
        ["5:4", [1040, 832], [1520, 1216], [2e3, 1600]],
        ["16:9", [1024, 576], [1536, 864], [2048, 1152]]
      ];
      const portrait = landscape.map(([ratio, ...sizes]) => [
        ratio.split(":").reverse().join(":"),
        ...sizes.map(([w, h2]) => [h2, w])
      ]);
      const presets = [["1:1", [1024, 1024], [1536, 1536], [2048, 2048]], ...landscape, ...portrait];
      const validPixels = (value) => /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) && Number(value) > 0;
      const STYLE = `
.image-studio-root {
  --ink: var(--dsw-alias-label-primary); --soft: var(--dsw-alias-label-secondary);
  --base: var(--dsw-alias-bg-base); --surface: var(--dsw-alias-bg-layer-1, var(--base));
  --edge: var(--dsw-alias-border-l1); --accent: var(--dsw-alias-brand-primary, var(--ink));
  --wash: color-mix(in srgb, var(--accent) 8%, var(--surface));
  box-sizing: border-box; width: 100%; height: 100%; max-height: 100%; min-height: 0; min-width: 0; flex: 1 1 0%;
  overflow-y: auto; overflow-x: hidden; overscroll-behavior-y: contain; scrollbar-gutter: stable;
  container: studio / inline-size; color: var(--ink); background: var(--base); font: inherit; font-size: 14px;
  line-height: 1.55; overflow-wrap: anywhere; scroll-padding-block: 18px;
}
.image-studio-root * { box-sizing: border-box; min-width: 0; }
.image-studio-page { --pad: clamp(14px, 2.6cqi, 26px); max-width: 1120px; margin: auto; padding: var(--pad) var(--pad) 48px; display: grid; gap: 18px; }
.image-studio-line, .image-studio-actions, .image-studio-header, .image-studio-title, .image-studio-subtitle { display: flex; align-items: center; flex-wrap: wrap; gap: 9px; }
.image-studio-header, .image-studio-between { justify-content: space-between; }
.image-studio-title, .image-studio-subtitle { margin: 0; font-weight: 650; font-size: 19px; line-height: 1.4; }
.image-studio-subtitle { font-size: 15px; }
.image-studio-root svg { flex: none; }
.image-studio-mark { display: grid; place-items: center; background: var(--wash); border: 1px solid var(--edge); border-radius: 11px; width: 36px; height: 36px; color: var(--accent); }
.image-studio-muted, .image-studio-notice, .image-studio-cell { margin: 0; color: var(--soft); font-size: 12px; }
.image-studio-label { font-size: 13px; font-weight: 550; }
.image-studio-row, .image-studio-card, .image-studio-task, .image-studio-work, .image-studio-config, .image-studio-pair { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; align-content: start; }
.image-studio-work, .image-studio-card, .image-studio-config { gap: 16px; }
.image-studio-card, .image-studio-task, .image-studio-connection { padding: var(--pad); border: 1px solid var(--edge); border-radius: 16px; background: var(--surface); }
.image-studio-connection { padding-block: 0; }
.image-studio-config { padding-block: 16px var(--pad); border-top: 1px solid var(--edge); }
.image-studio-config > .image-studio-line { align-self: end; }
.image-studio-cell { display: grid; gap: 6px; align-content: start; }
.image-studio-pair { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.image-studio-root :is(input, select, textarea, button) { font: inherit; color: var(--ink); margin: 0; }
.image-studio-input, .image-studio-select, .image-studio-textarea, .image-studio-button {
  width: 100%; min-height: 40px; padding: 8px 11px; border: 1px solid var(--edge); border-radius: 10px; background: var(--base);
}
.image-studio-root .image-studio-input, .image-studio-root .image-studio-select { font-size: 14px; font-variant-numeric: tabular-nums; }
.image-studio-select { flex: 1 1 130px; cursor: pointer; text-overflow: ellipsis; }
.image-studio-root .image-studio-textarea { resize: vertical; min-height: 150px; padding: 14px; line-height: 1.75; flex: 1 0 auto; }
.image-studio-editor { display: flex; flex-direction: column; gap: 8px; flex: 1; }
.image-studio-composer { display: flex; flex-direction: column; }
.image-studio-input:read-only { background: transparent; border-style: dashed; }
.image-studio-root .image-studio-button { display: inline-flex; align-items: center; justify-content: center; gap: 7px; width: auto; max-width: 100%; font-size: 13px; font-weight: 550; cursor: pointer; }
.image-studio-root .image-studio-button:enabled:hover, .image-studio-root select:enabled:hover { border-color: var(--soft); }
.image-studio-root :is(input, select, button, textarea, summary):focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.image-studio-root .image-studio-help { font-size: 12px; color: var(--soft); cursor: pointer; background: transparent; border: none; padding: 3px; text-decoration: underline; text-underline-offset: 3px; }
.image-studio-root :disabled { opacity: .52; cursor: default; }
.image-studio-root .image-studio-button[data-variant=primary] { background: var(--ink); color: var(--base); border-color: transparent; min-height: 44px; font-size: 14px; font-weight: 650; }
.image-studio-root .image-studio-button[data-variant=primary]:enabled:hover { opacity: .88; }
.image-studio-tabs { display: flex; gap: 4px; padding: 4px; border-radius: 12px; background: var(--base); border: 1px solid var(--edge); }
.image-studio-tabs .image-studio-button { flex: 1; border: 1px solid transparent; background: transparent; min-height: 34px; padding: 6px; color: var(--soft); border-radius: 8px; }
.image-studio-root [role=tabpanel][hidden] { display: none; }
.image-studio-root [role=tabpanel]:not([hidden]) { display: grid; gap: 16px; overflow-wrap: anywhere; }
.image-studio-root [role=tablist] { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0,1fr); }
.image-studio-root [role=tablist] [role=tab] { padding: 6px 2px; min-height: 34px; }
.image-studio-tabs [role=tab][aria-selected=true], .image-studio-tabs .image-studio-button[aria-pressed=true] { color: var(--ink); border-color: var(--edge); background: var(--wash); font-weight: 650; }
.image-studio-details > summary { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; cursor: pointer; list-style: none; font-size: 13px; font-weight: 550; padding: 13px 0; }
.image-studio-details > summary::-webkit-details-marker { display: none; }
.image-studio-details > summary::after { content: ''; width: 7px; height: 7px; margin: 0 4px 3px auto; border: solid var(--soft); border-width: 0 1.5px 1.5px 0; transform: rotate(45deg); }
.image-studio-details[open] > summary::after { transform: rotate(225deg); margin-bottom: -3px; }
.image-studio-settings > details { border-block: 1px solid var(--edge); }
.image-studio-settings > details[open] { padding-bottom: 14px; }
.image-studio-switch { font-size: 13px; cursor: pointer; }
.image-studio-root input[role=switch] { appearance: none; width: 34px; height: 20px; padding: 3px; border: 0; border-radius: 20px; background: var(--soft); cursor: pointer; }
.image-studio-root input[role=switch]::before { content: ''; display: block; border-radius: 50%; background: var(--base); width: 14px; height: 14px; }
.image-studio-root input[role=switch]:checked { background: var(--accent); }
.image-studio-root input[role=switch]:checked::before { transform: translateX(14px); }
.image-studio-chip { display: inline-flex; align-items: center; gap: 6px; padding: 3px 9px; border-radius: 20px; font-size: 12px; background: var(--wash); }
.image-studio-chip::before { content: ''; width: 6px; height: 6px; flex: none; border-radius: 50%; background: currentColor; }
.image-studio-root :is([data-tone=ok], [data-status=succeeded]) { color: var(--dsw-alias-state-success-primary); }
.image-studio-root :is([data-tone=warn], [data-status=running], [data-status=queued], [data-status=unconfirmed]) { color: var(--dsw-alias-state-warn-primary); }
.image-studio-root :is([data-tone=error], [data-status=failed]) { color: var(--dsw-alias-state-error-primary); }
.image-studio-notice { background: color-mix(in srgb, currentColor 6%, transparent); padding: 10px 12px; border-radius: 9px; font-size: 13px; }
.image-studio-hint { display: block; color: var(--soft); }
.image-studio-gallery { display:grid; grid-template-columns:repeat(auto-fill,minmax(min(100%,210px),1fr)); gap:18px 14px; }
.image-studio-tile { display:grid; gap:8px; align-content:start; }
.image-studio-tile img { display:block; width:100%; aspect-ratio:1; object-fit:contain; background:var(--surface); border-radius:8px; }
.image-studio-tile .image-studio-muted { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.image-studio-tools { display:flex; gap:6px; flex-wrap:wrap; align-items:center; }
.image-studio-root .image-studio-tools .image-studio-button { min-height:32px; padding:5px 8px; border-radius:7px; text-decoration:none; font-size:12px; color:var(--ink); }
.image-studio-history .image-studio-tabs { min-width:152px; }
.image-studio-ref { display:flex; gap:10px; align-items:center; flex-wrap:wrap; }
.image-studio-ref img { width:80px; height:80px; object-fit:contain; border-radius:8px; background:var(--base); }
.image-studio-ref span { flex:1 1 100px; }
.image-studio-history { gap: 14px; margin-top: 6px; }
.image-studio-list { container: records / inline-size; border:1px solid var(--edge); border-radius:16px; padding:4px; }
.image-studio-list:empty { display:none; }
.image-studio-record { --inset:clamp(9px, 2cqi, 18px); border-radius:12px; position:relative; }
.image-studio-record[data-open=false] + .image-studio-record[data-open=false]::before { content:''; position:absolute; inset:0 var(--inset) auto; height:1px; background:var(--edge); }
.image-studio-summary { display:flex; align-items:center; gap:10px; padding:10px var(--inset); }
.image-studio-record:is(:hover,:focus-within,[data-open=true]) { background:var(--surface); }
.image-studio-record[data-open=true] { box-shadow:inset 0 0 0 1px var(--edge); }
.image-studio-record[data-open=true] + .image-studio-record, .image-studio-record + .image-studio-record[data-open=true] { margin-top:4px; }
.image-studio-root :is(.image-studio-toggle,.image-studio-quick) { display:flex; align-items:center; border:0; background:transparent; padding:0; cursor:pointer; border-radius:7px; }
.image-studio-root .image-studio-toggle { flex:1; gap:12px; text-align:left; }
.image-studio-thumb { display:grid; place-items:center; position:relative; flex:none; width:48px; height:48px; background:var(--wash); color:var(--soft); border-radius:7px; overflow:hidden; }
.image-studio-thumb img { position:absolute; inset:0; width:100%; height:100%; object-fit:contain; }
.image-studio-thumb b { position:absolute; bottom:2px; right:2px; border-radius:4px; padding:0 4px; background:#000b; color:white; font:600 11px/16px system-ui; }
.image-studio-summary-text { display:grid; flex:1; grid-template-columns:minmax(0,1fr); gap:4px; font-size:13px; line-height:19px; }
.image-studio-truncate { text-overflow:ellipsis; white-space:nowrap; overflow:hidden; }
.image-studio-meta { display:flex; align-items:center; gap:10px; color:var(--soft); font-size:12px; line-height:17px; }
.image-studio-meta .image-studio-chip { padding:0; background:none; flex:none; white-space:nowrap; }
.image-studio-meta time { flex:none; font-variant-numeric:tabular-nums; }
.image-studio-meta .image-studio-filename { margin-left:auto; max-width:38%; }
.image-studio-shortcuts { display:flex; flex:none; align-items:center; gap:2px; }
.image-studio-root .image-studio-quick { justify-content:center; width:32px; height:32px; color:var(--soft); }
.image-studio-root .image-studio-quick:hover { color:var(--ink); background:var(--wash); }
.image-studio-root .image-studio-quick[data-remove]:hover { color:var(--dsw-alias-state-error-primary); }
.image-studio-root .image-studio-quick:disabled { opacity:.35; cursor:default; }
.image-studio-quick[aria-expanded=true] svg { transform:rotate(180deg); }
.image-studio-record .image-studio-task { border:0; border-radius:0; border-top:1px solid var(--edge); margin-inline:var(--inset); padding:14px 0 18px; background:transparent; overflow-wrap:anywhere; gap:12px; }
.image-studio-record .image-studio-cell { display:grid; gap:6px; align-content:start; }
.image-studio-record .image-studio-cell a { display:block; }
@container records (max-width: 600px) {
  .image-studio-record[data-open=true] .image-studio-summary { flex-direction:column; align-items:stretch; gap:4px; }
  .image-studio-record[data-open=true] .image-studio-shortcuts { justify-content:flex-end; flex-wrap:wrap; }
}
@container records (max-width: 740px) { .image-studio-filename { display:none; } }
@container records (max-width: 540px) {
  .image-studio-record[data-open=false] .image-studio-quick[data-secondary] { display:none; }
  .image-studio-root .image-studio-toggle, .image-studio-meta, .image-studio-summary { gap:7px; }
  .image-studio-thumb { width:42px; height:42px; }
}
@container records (max-width: 400px) {
  .image-studio-record[data-open=false] .image-studio-quick:not([aria-expanded]), .image-studio-meta .image-studio-model { display:none; }
}
@container records (max-width: 250px) { .image-studio-meta time { display:none; } }
.image-studio-empty { display: grid; justify-items: center; padding: 26px; gap: 10px; text-align: center; border: 1px dashed var(--edge); border-radius: 14px; }
.image-studio-prompt { margin: 0; white-space: pre-wrap; font-size: 14px; }
.image-studio-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 144px), 1fr)); gap: 12px; }
.image-studio-cell img { display: block; width: 100%; max-height: 340px; object-fit: contain; border-radius: 10px; background: var(--base); }
.image-studio-actions .image-studio-button { min-height: 32px; padding: 5px 10px; font-size: 12px; }
.image-studio-actions .image-studio-button:last-child { margin-left: auto; }
@container studio (min-width: 620px) {
  .image-studio-config { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .image-studio-wide { grid-column: 1 / -1; }
}
@container studio (min-width: 780px) {
  .image-studio-work { grid-template-columns: minmax(0, 1.45fr) minmax(320px, 1fr); }
}
@container studio (max-width: 340px) {
  .image-studio-page { --pad: 10px; gap: 12px; }
  .image-studio-pair { gap: 6px; }
  .image-studio-root :is(.image-studio-input, .image-studio-select) { padding-inline: 5px; font-size: 13px; }
}
`;
      function icon(name, size = 17) {
        const paths = {
          image: "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM3 17l5-5 4 4 4-6 5 6M9 8a1 1 0 1 1-2 0 1 1 0 1 1 2 0",
          settings: "M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0m6 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
          history: "M3 11a9 9 0 1 1 2 7M3 5v6h6m3-4v6l3 2",
          reference: "M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7M3 17l5-5 4 4 3-3 6 6M18 2v8m-4-4h8M8 8h.01",
          download: "M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4",
          copy: "M10 8h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2ZM15 5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2",
          check: "M4 12l5 5L20 6",
          down: "M6 9l6 6 6-6",
          reuse: "M9 5l-6 6 6 6M3 11h11a7 7 0 0 1 7 7v1",
          refresh: "M21 4v6h-6M3 20v-6h6M21 10a9 9 0 0 0-17-2M3 14a9 9 0 0 0 17 2",
          remove: "M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7",
          spark: "M10 3Q10 12 2 13Q10 14 10 22Q11 14 19 13Q11 12 10 3ZM19 2v6m-3-3h6",
          frame: "M8 3H3v5m13-5h5v5M3 16v5h5m8 0h5v-5M7 8h10v8H7z"
        };
        return h("svg", { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.7, strokeLinejoin: "round", strokeLinecap: "round", "aria-hidden": true }, h("path", { d: paths[name] }));
      }
      function StudioArtwork({ size = 36, className }) {
        const sky = useId();
        return h(
          "svg",
          { width: size, height: size, viewBox: "0 0 36 36", className, style: { flex: "none" }, "aria-hidden": true },
          h("defs", null, h(
            "linearGradient",
            { id: sky, x2: "100%", y2: "100%" },
            h("stop", { offset: 0, stopColor: "#3f8fd8" }),
            h("stop", { offset: 1, stopColor: "#2466ad" })
          )),
          h("rect", { x: 4, y: 6, width: 28, height: 24, rx: 4, fill: `url(#${sky})` }),
          h("path", { d: "M5.5 26.5 13 18l5 5 4.5-6 8 9.5v1a2.5 2.5 0 0 1-2.5 2.5H8a2.5 2.5 0 0 1-2.5-2.5v-1Z", fill: "#e9f2fb" }),
          h("circle", { cx: 24.5, cy: 13, r: 2.75, fill: "#f6c453" })
        );
      }
      function StudioTitle({ useTabInfo }) {
        const { tab } = useTabInfo();
        return h(React.Fragment, null, h(StudioArtwork, { size: 16 }), tab.title);
      }
      function imageUrl(taskId, index) {
        return `${API}/image?task=${encodeURIComponent(taskId)}&index=${index}`;
      }
      const shortDate = new Intl.DateTimeFormat(void 0, { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
      const filename = (path) => path.split(/[\\/]/).pop();
      function HistoryRow({ task, t, chooseReference, reuse, poll, forget, failure, children }) {
        const [open, setOpen] = useState(false);
        const [feedback, setFeedback] = useState("");
        const detailsId = useId();
        useEffect(() => {
          if (feedback !== "copied") return;
          const timer = setTimeout(() => setFeedback(""), 1800);
          return () => clearTimeout(timer);
        }, [feedback]);
        async function copy() {
          try {
            await navigator.clipboard.writeText(task.prompt);
            setFeedback("copied");
          } catch {
            setFeedback("copyFailed");
            setOpen(true);
          }
        }
        const first = task.images[0];
        const multiple = task.images.length > 1;
        const url = imageUrl(task.taskId, 0);
        const running = isActive(task.status);
        const date = new Date(task.createdAt);
        const warning = task.saveError ? "saveWarning" : task.pollError ? "pollWarning" : null;
        const status = warning ? t(warning) : STATUS_KEYS[task.status] ? t(STATUS_KEYS[task.status]) : task.status;
        const toggle = { "aria-expanded": open, "aria-controls": detailsId, onClick: () => setOpen((value) => !value) };
        const quick = (glyph, label, props) => h(props.href ? "a" : "button", {
          type: props.href ? void 0 : "button",
          className: "image-studio-quick",
          title: label,
          "aria-label": label,
          ...props
        }, icon(glyph));
        const choose = { onClick: () => setOpen(true), "aria-controls": detailsId };
        const imageLabel = (key) => multiple ? `${t(key)} · ${t("chooseImage")}` : t(key);
        return h(
          "article",
          { className: "image-studio-record", "data-open": open },
          h(
            "div",
            { className: "image-studio-summary" },
            h(
              "button",
              { type: "button", className: "image-studio-toggle", ...toggle },
              h(
                "span",
                { className: "image-studio-thumb" },
                first ? h("img", { src: url, loading: "lazy", alt: "" }) : icon(running ? "history" : "image", 20),
                multiple && h("b", null, `×${task.images.length}`)
              ),
              h(
                "span",
                { className: "image-studio-summary-text" },
                h("span", { className: "image-studio-truncate", title: task.prompt || task.taskId }, task.prompt || task.taskId),
                h(
                  "span",
                  { className: "image-studio-meta" },
                  h("span", { className: "image-studio-chip", "data-status": warning ? "unconfirmed" : task.status }, status),
                  h("time", { title: date.toLocaleString() }, Number.isFinite(date.getTime()) ? shortDate.format(date) : "—"),
                  task.model && h("span", { className: "image-studio-truncate image-studio-model", title: task.model }, task.model),
                  first && h("span", { className: "image-studio-truncate image-studio-filename", title: first.path }, filename(first.path))
                )
              )
            ),
            h(
              "div",
              { className: "image-studio-shortcuts" },
              first && !(multiple && open) && !task.outsideWorkspace && quick("reference", imageLabel("useAsReference"), multiple ? choose : { onClick: () => chooseReference(first.path) }),
              first && !(multiple && open) && quick("download", imageLabel("download"), multiple ? choose : { href: url, download: filename(first.path) }),
              task.prompt && quick(feedback === "copied" ? "check" : "copy", t(feedback === "copied" ? "copied" : "copyPrompt"), { onClick: copy }),
              open && task.prompt && quick("reuse", t("reuse"), { onClick: reuse }),
              open && task.status !== "unconfirmed" && quick("refresh", t("poll"), { onClick: () => poll(task.taskId) }),
              quick("remove", t("forget"), { "data-secondary": true, "data-remove": true, title: t(running ? "forgetBlocked" : "forgetHint"), disabled: running, onClick: () => forget(task.taskId) }),
              quick("down", t(open ? "collapseRecord" : "expandRecord"), toggle)
            )
          ),
          failure,
          h("div", { id: detailsId, hidden: !open }, open && children(
            feedback === "copyFailed" && h("p", { className: "image-studio-notice", role: "alert", "data-tone": "warn" }, t("copyFailed"))
          ))
        );
      }
      function createPanel(ctx) {
        return function Panel(props) {
          const t = typeof props.t === "function" ? props.t : ctx.locale.bind(NS);
          const sessionId = typeof props.sessionId === "string" ? props.sessionId : "";
          const id = useId();
          const [state, setState] = useState({ loading: true, error: null, status: null, tasks: [] });
          const [catalog, setCatalog] = useState({ loading: false, error: null, data: null });
          const [form, setForm] = useState({ mode: "generate", model: "", prompt: "", reference: "", n: "1", ratio: "", tier: "1K", custom: false, width: "", height: "", quality: "" });
          const [busy, setBusy] = useState(false);
          const [message, setMessage] = useState(null);
          const [pollError, setPollError] = useState(null);
          const [forgetError, setForgetError] = useState(null);
          const [gallery, setGallery] = useState(false);
          const [localFile, setLocalFile] = useState(null);
          const [preview, setPreview] = useState("");
          const [fileError, setFileError] = useState(false);
          const fileRef = useRef(null);
          const historyRef = useRef(null);
          useEffect(() => {
            if (!localFile) {
              setPreview("");
              return;
            }
            const url = URL.createObjectURL(localFile);
            setPreview(url);
            return () => URL.revokeObjectURL(url);
          }, [localFile]);
          const modelRef = useRef(null);
          const keyRef = useRef(null);
          const [keyDraft, setKeyDraft] = useState("");
          const [config, setConfig] = useState({ id: "", name: "", apiBase: "", modelsUrl: "", busy: false });
          const [connectionOpen, setConnectionOpen] = useState(false);
          const [connectionMessage, setConnectionMessage] = useState(null);
          const configInitialized = useRef(false);
          const loadSequence = useRef(0);
          const catalogSequence = useRef(0);
          const pollBusy = useRef(false);
          const preselected = useRef(null);
          const promptRef = useRef(null);
          const referenceRef = useRef(null);
          const [referencePick, setPick] = useState(null);
          const [workload, select] = useState(workloads[0]);
          let visible = true;
          try {
            visible = typeof props.useTabInfo === "function" ? props.useTabInfo().tab.visible : true;
          } catch {
            visible = false;
          }
          const imageVisible = visible && workload === "image";
          const request = useCallback(async (path, options) => {
            let response;
            try {
              response = await fetch(API + path, { credentials: "same-origin", ...options });
            } catch (cause) {
              const error = new Error(cause instanceof Error ? cause.message : String(cause));
              error.network = true;
              throw error;
            }
            const data = await response.json().catch(() => null);
            if (!response.ok) {
              const detail = data && data.error ? data.error : null;
              const error = new Error(detail && detail.message ? detail.message : `HTTP ${response.status}`);
              error.code = detail ? detail.code : void 0;
              error.status = response.status;
              throw error;
            }
            if (data === null) {
              const error = new Error(`HTTP ${response.status}: unreadable response`);
              error.status = response.status;
              error.malformed = true;
              throw error;
            }
            return data;
          }, []);
          const post = useCallback((path, body) => request(path, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body ?? {})
          }), [request]);
          const load = useCallback(async () => {
            const sequence = ++loadSequence.current;
            try {
              const data = await request(`/state?sessionId=${encodeURIComponent(sessionId)}`);
              if (sequence !== loadSequence.current) return;
              setState({ loading: false, error: null, status: data.status, tasks: data.tasks });
            } catch (error) {
              if (sequence !== loadSequence.current) return;
              setState((previous) => ({ ...previous, loading: false, error: error.message }));
            }
          }, [request, sessionId]);
          const refreshModels = useCallback(async () => {
            const sequence = ++catalogSequence.current;
            setCatalog({ loading: true, error: null, data: null });
            try {
              const data = await post("/models");
              if (sequence !== catalogSequence.current) return;
              setCatalog({ loading: false, error: null, data: data.catalog });
            } catch (error) {
              if (sequence !== catalogSequence.current) return;
              setCatalog({ loading: false, error: error.message, data: null });
            }
          }, [post]);
          const poll = useCallback(async (taskId) => {
            try {
              await post("/tasks", taskId === void 0 ? {} : { taskId });
              setPollError(null);
            } catch (error) {
              setPollError(error.message);
            }
            await load();
          }, [load, post]);
          const forget = useCallback(async (taskId) => {
            try {
              await post("/forget", { taskId });
              setForgetError(null);
            } catch (error) {
              setForgetError({ taskId, tone: "error", text: error.message });
            }
            await load();
          }, [load, post]);
          const preset = presets.find(([ratio]) => ratio === form.ratio)?.[tiers.indexOf(form.tier) + 1];
          const [width, height] = form.custom ? [form.width, form.height] : preset ?? ["", ""];
          const toggleCustom = (event) => {
            const custom = event.target.checked;
            setForm((previous) => ({ ...previous, custom, width: String(width || 1024), height: String(height || 1024) }));
          };
          const submit = useCallback(async () => {
            if (form.custom && (!validPixels(width) || !validPixels(height))) {
              setMessage({ tone: "error", text: t("sizeInvalid") });
              return;
            }
            const n = Number(form.n);
            if (!Number.isInteger(n) || n < 1 || n > 10) {
              setMessage({ tone: "error", text: t("countInvalid") });
              return;
            }
            setBusy(true);
            setMessage(null);
            try {
              const body = submissionBody(form, sessionId, n, width, height, Boolean(localFile));
              let data;
              if (form.mode === "edit" && localFile) {
                const payload = new FormData();
                for (const [key2, value] of Object.entries(body)) if (value != null) payload.set(key2, String(value));
                payload.set("image", localFile, "reference");
                data = await request("/submit", { method: "POST", body: payload });
              } else data = await post("/submit", body);
              setMessage({ tone: "ok", text: t("submitted", { taskId: data.task.taskId }) });
            } catch (error) {
              const uncertain = isUncertain(error);
              setMessage({
                tone: "error",
                text: t(uncertain ? "submitUncertain" : "submitFailed", { message: error.message }),
                hint: uncertain ? t("uncertain") : null
              });
            } finally {
              await load();
              setBusy(false);
            }
          }, [form, width, height, load, post, sessionId, t, localFile, request]);
          const switchProfile = useCallback(async (id2) => {
            if (id2 === "" || id2 === state.status?.activeProfile) return;
            setConfig((previous) => ({ ...previous, busy: true }));
            try {
              const data = await post("/profiles", { action: "activate", id: id2 });
              setState((previous) => ({ ...previous, status: data.status }));
              setConfig(profileToConfig(data.status.profile));
              setKeyDraft("");
              catalogSequence.current++;
              setCatalog({ loading: false, error: null, data: null });
              setConnectionMessage({ tone: "ok", text: t("profileSwitched", { name: data.status.profile.name }) });
              await load();
            } catch (error) {
              setConfig((previous) => ({ ...previous, busy: false }));
              setConnectionMessage({ tone: "error", text: t("profileSwitchFailed", { message: error.message }) });
            }
          }, [load, post, state.status, t]);
          const createProfile = useCallback(async () => {
            const apiBase = state.status?.apiBase ?? "https://api.openai.com";
            setConfig((previous) => ({ ...previous, busy: true }));
            try {
              const data = await post("/profiles", {
                action: "save",
                profile: { name: t("newProfileName"), apiBase, modelsUrl: "" }
              });
              setState((previous) => ({ ...previous, status: data.status }));
              setConfig(profileToConfig(data.profile));
              setKeyDraft("");
              catalogSequence.current++;
              setCatalog({ loading: false, error: null, data: null });
              setConnectionMessage({ tone: "ok", text: t("profileCreated", { name: data.profile.name }) });
              await load();
            } catch (error) {
              setConfig((previous) => ({ ...previous, busy: false }));
              setConnectionMessage({ tone: "error", text: t("configFailed", { message: error.message }) });
            }
          }, [load, post, state.status, t]);
          const deleteProfile = useCallback(async () => {
            if (config.id === "" || state.status === null || (state.status.profiles?.length ?? 0) <= 1) return;
            if (typeof window !== "undefined" && typeof window.confirm === "function" && !window.confirm(t("deleteConfirm", { name: config.name }))) return;
            setConfig((previous) => ({ ...previous, busy: true }));
            try {
              const data = await post("/profiles", { action: "delete", id: config.id });
              setState((previous) => ({ ...previous, status: data.status }));
              setConfig(profileToConfig(data.status.profile));
              setKeyDraft("");
              catalogSequence.current++;
              setCatalog({ loading: false, error: null, data: null });
              setConnectionMessage({ tone: "ok", text: t("profileDeleted") });
              await load();
            } catch (error) {
              setConfig((previous) => ({ ...previous, busy: false }));
              setConnectionMessage({ tone: "error", text: t("profileDeleteFailed", { message: error.message }) });
            }
          }, [config.id, config.name, load, post, state.status, t]);
          const saveConnection = useCallback(async () => {
            const apiBase = config.apiBase.trim();
            if (apiBase === "") {
              setConnectionMessage({ tone: "error", text: t("apiBaseRequired") });
              return;
            }
            setConfig((previous) => ({ ...previous, busy: true }));
            try {
              const data = await post("/profiles", {
                action: "save",
                profile: {
                  id: config.id === "" ? void 0 : config.id,
                  name: config.name.trim() === "" ? void 0 : config.name.trim(),
                  apiBase,
                  modelsUrl: config.modelsUrl.trim()
                }
              });
              const saved = data.profile;
              if (keyDraft.trim() !== "") {
                const result = await ctx.remote.credentials.set(saved.keyEnv, keyDraft.trim());
                if (!result.ok) throw new Error(result.error.message);
              }
              setState((previous) => ({ ...previous, status: data.status }));
              setConfig(profileToConfig(saved));
              setKeyDraft("");
              catalogSequence.current++;
              setCatalog({ loading: false, error: null, data: null });
              setConnectionMessage({ tone: "ok", text: t("configSaved") });
              await load();
            } catch (error) {
              setConfig((previous) => ({ ...previous, busy: false }));
              setConnectionMessage({ tone: "error", text: t("configFailed", { message: error.message }) });
              await load();
            }
          }, [config, ctx, keyDraft, load, post, t]);
          useEffect(() => {
            if (imageVisible) void load();
          }, [load, imageVisible]);
          useEffect(() => {
            if (state.status === null || configInitialized.current) return;
            configInitialized.current = true;
            setConnectionOpen(!state.status.key?.configured);
            setConfig(profileToConfig(state.status.profile));
          }, [state.status]);
          const key = state.status ? state.status.key : null;
          const keyConfigured = Boolean(key && key.configured);
          const models = catalog.data ? catalog.data.models : [];
          useEffect(() => {
            if (imageVisible && keyConfigured && catalog.data === null && !catalog.loading && catalog.error === null) void refreshModels();
          }, [catalog, keyConfigured, refreshModels, imageVisible]);
          useEffect(() => {
            if (catalog.data === null || preselected.current === catalog.data) return;
            preselected.current = catalog.data;
            const preferred = state.status ? state.status.defaultModel : null;
            if (preferred === null || !catalog.data.models.some((model) => model.id === preferred)) return;
            setForm((previous) => previous.model === "" ? { ...previous, model: preferred } : previous);
          }, [catalog.data, state.status]);
          const active2 = state.tasks.some((task) => isActive(task.status));
          useEffect(() => {
            if (!active2 || !imageVisible) return void 0;
            const timer = setInterval(() => {
              if (pollBusy.current) return;
              pollBusy.current = true;
              void poll().finally(() => {
                pollBusy.current = false;
              });
            }, POLL_MS);
            return () => {
              clearInterval(timer);
            };
          }, [active2, poll, imageVisible]);
          const update2 = (name) => (event) => setForm((previous) => ({ ...previous, [name]: event.target.value }));
          const missing = !keyConfigured ? [t("keyMissing"), () => {
            setConnectionOpen(true);
            requestAnimationFrame(() => keyRef.current?.focus());
          }] : !models.some((model) => model.id === form.model) ? [t("modelsChoose"), () => modelRef.current?.focus()] : !form.prompt.trim() ? [t("needPrompt"), () => promptRef.current?.focus()] : form.mode === "edit" && !localFile && !form.reference.trim() ? [t("needReference"), () => referenceRef.current?.focus()] : null;
          const canSubmit = !missing && !config.busy && !busy;
          const results = state.tasks.flatMap((task) => task.images.map((image, index) => ({ task, image, index, url: imageUrl(task.taskId, index) })));
          const selected = results.find((item) => item.image.path === form.reference);
          const chooseReference = (path, file = null) => {
            setFileError(false);
            setLocalFile(file);
            setForm((previous) => ({ ...previous, mode: "edit", reference: path }));
            requestAnimationFrame(() => referenceRef.current?.focus());
          };
          const chooseFile = (event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (!file) return;
            if (!["image/png", "image/jpeg", "image/gif", "image/webp"].includes(file.type) || !file.size || file.size > 16 * 1024 * 1024) {
              chooseReference("");
              setFileError(true);
            } else chooseReference("", file);
          };
          const action = (label, onClick, disabled = false) => h("button", { type: "button", className: "image-studio-button", disabled, onClick }, t(label));
          const imageTools = (task, image, index, reuse) => h(
            "div",
            { className: "image-studio-tools" },
            !task.outsideWorkspace && action("useAsReference", () => chooseReference(image.path)),
            h("a", { className: "image-studio-button", href: imageUrl(task.taskId, index), download: filename(image.path) }, t("download")),
            reuse && task.prompt && action("reuse", () => {
              setForm((previous) => ({ ...previous, prompt: task.prompt }));
              promptRef.current?.focus();
            })
          );
          const field = (label, control, hint) => h("div", { className: "image-studio-cell" }, label, control, hint);
          const notice = (item) => item && h("p", {
            className: "image-studio-notice",
            "data-tone": item.tone,
            role: item.tone === "error" ? "alert" : "status"
          }, item.text, item.hint && h("span", { className: "image-studio-hint" }, item.hint));
          return h(
            "div",
            { className: "image-studio-root", role: "region", tabIndex: 0, "aria-label": t("title") },
            h("style", null, STYLE),
            h(
              "div",
              { className: "image-studio-page" },
              h(
                "header",
                { className: "image-studio-header" },
                h("h2", { className: "image-studio-title" }, h("span", { className: "image-studio-mark" }, icon("image", 21)), t("title")),
                workload === "image" && state.status ? h("span", { className: "image-studio-chip", "data-tone": keyConfigured ? "ok" : "warn" }, keyConfigured ? t("keyConfigured") : t("keyMissing")) : null
              ),
              h(
                "div",
                { className: "image-studio-tabs", role: "tablist", "aria-label": t("workload") },
                ...workloads.map((name, index) => h("button", {
                  key: name,
                  id: `${id}-tab-${name}`,
                  type: "button",
                  role: "tab",
                  className: "image-studio-button",
                  "aria-selected": workload === name,
                  tabIndex: workload === name ? 0 : -1,
                  "aria-controls": `${id}-panel-${name}`,
                  onClick: () => select(name),
                  onKeyDown: (event) => {
                    const count = workloads.length;
                    const next = { ArrowRight: (index + 1) % count, ArrowLeft: (index + count - 1) % count, Home: 0, End: count - 1 }[event.key];
                    if (!Number.isInteger(next)) return;
                    event.preventDefault();
                    select(workloads[next]);
                    event.currentTarget.parentElement.children[next].focus();
                  }
                }, t(`tab_${name}`)))
              ),
              ...workloads.map((name) => h("section", {
                key: name,
                role: "tabpanel",
                id: `${id}-panel-${name}`,
                hidden: workload !== name,
                "aria-labelledby": `${id}-tab-${name}`
              }, name === "library" ? h(Library, { key: sessionId, t, post, request, sessionId, imageUrl, visible: visible && workload === name, edit: (path) => {
                select("image");
                chooseReference(path);
              }, reuse: (ref) => {
                setPick(ref);
                select("speech");
              } }) : name !== "image" ? h(
                React.Fragment,
                null,
                h(AudioPanel, { t, post, referencePick: name === "speech" && referencePick?.sessionId === sessionId ? referencePick : null, key: sessionId, sessionId, workload: name, visible: visible && workload === name }),
                h("details", { className: "image-studio-details" }, h("summary", null, t("advancedTools")), h(Preview, { t }))
              ) : h(
                React.Fragment,
                null,
                state.status && state.status.routes && state.status.routes.registered === 0 ? h("p", { className: "image-studio-notice", "data-tone": "error" }, t("backendMissing")) : null,
                state.error ? h(
                  "p",
                  { className: "image-studio-notice", "data-tone": "error", role: "alert" },
                  t("loadFailed", { message: state.error }),
                  " ",
                  h("button", { type: "button", className: "image-studio-button", onClick: () => {
                    void load();
                  } }, t("retry"))
                ) : null,
                h(
                  "details",
                  {
                    className: "image-studio-details image-studio-connection",
                    open: connectionOpen,
                    onToggle: (event) => setConnectionOpen(event.currentTarget.open)
                  },
                  h(
                    "summary",
                    null,
                    icon("settings"),
                    t("connection"),
                    h("span", { className: "image-studio-label" }, state.status?.profile?.name ?? "—"),
                    h("span", { className: "image-studio-muted" }, state.status?.apiBase)
                  ),
                  h(
                    "div",
                    { className: "image-studio-config" },
                    h(
                      "div",
                      { className: "image-studio-row image-studio-wide" },
                      h("label", { className: "image-studio-label", htmlFor: `${id}-profile` }, t("profiles")),
                      h(
                        "div",
                        { className: "image-studio-line" },
                        h("select", {
                          id: `${id}-profile`,
                          className: "image-studio-select",
                          value: config.id,
                          disabled: config.busy,
                          onChange: (event) => {
                            void switchProfile(event.target.value);
                          }
                        }, ...(state.status?.profiles ?? []).map((profile) => h("option", { key: profile.id, value: profile.id }, profile.name))),
                        h("button", {
                          type: "button",
                          className: "image-studio-button",
                          disabled: config.busy,
                          onClick: () => {
                            void createProfile();
                          }
                        }, t("newProfile")),
                        h("button", {
                          type: "button",
                          className: "image-studio-button",
                          disabled: config.busy || !state.status || (state.status.profiles?.length ?? 0) <= 1,
                          onClick: () => {
                            void deleteProfile();
                          }
                        }, t("deleteProfile"))
                      )
                    ),
                    field(
                      h("label", { className: "image-studio-label", htmlFor: `${id}-profile-name` }, t("profileName")),
                      h("input", {
                        id: `${id}-profile-name`,
                        className: "image-studio-input",
                        value: config.name,
                        placeholder: t("profileNamePlaceholder"),
                        onChange: (event) => setConfig((previous) => ({ ...previous, name: event.target.value }))
                      })
                    ),
                    field(
                      h("label", { className: "image-studio-label", htmlFor: `${id}-api-base` }, t("apiBase")),
                      h("input", {
                        id: `${id}-api-base`,
                        className: "image-studio-input",
                        value: config.apiBase,
                        placeholder: t("apiBasePlaceholder"),
                        onChange: (event) => setConfig((previous) => ({ ...previous, apiBase: event.target.value }))
                      }),
                      h("p", { className: "image-studio-muted" }, t("apiBaseHint"))
                    ),
                    field(
                      h("label", { className: "image-studio-label", htmlFor: `${id}-models-url` }, t("modelsUrl")),
                      h("input", {
                        id: `${id}-models-url`,
                        className: "image-studio-input",
                        value: config.modelsUrl,
                        placeholder: t("modelsUrlPlaceholder", { apiBase: config.apiBase.trim() === "" ? "https://api.openai.com" : config.apiBase.trim() }),
                        onChange: (event) => setConfig((previous) => ({ ...previous, modelsUrl: event.target.value }))
                      }),
                      h("p", { className: "image-studio-muted" }, t("modelsUrlHint"))
                    ),
                    field(
                      h("label", { className: "image-studio-label", htmlFor: `${id}-key` }, t("keyLabel", { env: key?.env ?? "IMAGE_API_KEY" })),
                      h("input", {
                        ref: keyRef,
                        id: `${id}-key`,
                        className: "image-studio-input",
                        type: "password",
                        autoComplete: "off",
                        value: keyDraft,
                        placeholder: keyConfigured ? t("keyKeepPlaceholder") : t("keyPlaceholder"),
                        disabled: key?.writable === false,
                        onChange: (event) => setKeyDraft(event.target.value)
                      }),
                      h("p", { className: "image-studio-muted" }, t(key?.writable === false ? "keyReadOnly" : "keyHint", { env: key?.env ?? "IMAGE_API_KEY" }))
                    ),
                    h(
                      "div",
                      { className: "image-studio-line image-studio-wide" },
                      h("button", {
                        type: "button",
                        className: "image-studio-button",
                        "data-variant": "primary",
                        disabled: config.busy || config.apiBase.trim() === "",
                        onClick: () => {
                          void saveConnection();
                        }
                      }, config.busy ? t("configSaving") : t("configSave")),
                      notice(connectionMessage)
                    )
                  )
                ),
                h(
                  "div",
                  { className: "image-studio-work" },
                  h(
                    "section",
                    { className: "image-studio-card image-studio-composer" },
                    h(
                      "div",
                      { className: "image-studio-row" },
                      h(
                        "div",
                        { className: "image-studio-line image-studio-between" },
                        h("label", { className: "image-studio-subtitle", htmlFor: `${id}-model` }, t("models")),
                        catalog.data && h("span", { className: "image-studio-muted", title: catalog.data.source }, t("modelCount", { count: models.length }))
                      ),
                      h(
                        "div",
                        { className: "image-studio-line" },
                        h(
                          "select",
                          { ref: modelRef, id: `${id}-model`, className: "image-studio-select", value: form.model, disabled: !keyConfigured, onChange: update2("model") },
                          h("option", { value: "" }, t("modelsChoose")),
                          catalog.data !== null && form.model !== "" && !models.some((model) => model.id === form.model) ? h("option", { value: form.model }, t("modelsUnavailable", { model: form.model })) : null,
                          ...models.map((model) => h("option", { key: model.id, value: model.id }, model.id))
                        ),
                        h("button", {
                          type: "button",
                          className: "image-studio-button",
                          disabled: !keyConfigured || catalog.loading,
                          onClick: refreshModels
                        }, catalog.loading ? t("modelsLoading") : t("modelsRefresh"))
                      ),
                      catalog.error ? h("p", { className: "image-studio-notice", "data-tone": "error" }, t("modelsFailed", { message: catalog.error })) : null,
                      catalog.data?.fallbackUsed && h("p", { className: "image-studio-notice", "data-tone": "warn" }, t("modelsFallback")),
                      catalog.data && models.length === 0 ? h("p", { className: "image-studio-notice", "data-tone": "warn" }, t("modelsEmpty")) : null
                    ),
                    h(
                      "div",
                      { className: "image-studio-tabs", role: "group", "aria-label": t("mode") },
                      h("button", {
                        type: "button",
                        className: "image-studio-button",
                        "aria-pressed": form.mode === "generate",
                        onClick: () => setForm((previous) => ({ ...previous, mode: "generate" }))
                      }, t("modeGenerate")),
                      h("button", {
                        type: "button",
                        className: "image-studio-button",
                        "aria-pressed": form.mode === "edit",
                        onClick: () => setForm((previous) => ({ ...previous, mode: "edit" }))
                      }, t("modeEdit"))
                    ),
                    h(
                      "div",
                      { className: "image-studio-editor" },
                      h("label", { className: "image-studio-label", htmlFor: `${id}-prompt` }, t("prompt")),
                      h("textarea", {
                        id: `${id}-prompt`,
                        ref: promptRef,
                        className: "image-studio-textarea",
                        rows: 4,
                        value: form.prompt,
                        placeholder: t("promptPlaceholder"),
                        onChange: update2("prompt")
                      })
                    ),
                    form.mode === "edit" ? h(
                      "div",
                      { className: "image-studio-row" },
                      h("label", { className: "image-studio-label", htmlFor: `${id}-reference` }, t("reference")),
                      h(
                        "div",
                        { className: "image-studio-tools" },
                        h("input", { hidden: true, type: "file", ref: fileRef, accept: "image/png,image/jpeg,image/webp,image/gif", onChange: chooseFile }),
                        action("upload", () => fileRef.current?.click()),
                        action("pick", () => {
                          setGallery(true);
                          requestAnimationFrame(() => historyRef.current?.scrollIntoView({ block: "start" }));
                        }, !results.some((item) => !item.task.outsideWorkspace)),
                        (localFile || form.reference) && action("clear", () => chooseReference(""))
                      ),
                      fileError && notice({ tone: "error", text: t("badFile") }),
                      (localFile || selected) && h(
                        "div",
                        { className: "image-studio-ref" },
                        h("img", { src: localFile ? preview || void 0 : selected.url, alt: t("reference"), onError: localFile ? () => {
                          chooseReference("");
                          setFileError(true);
                        } : void 0 }),
                        h("span", { className: "image-studio-muted" }, localFile ? localFile.name + " · " + t("local") : selected.task.model)
                      ),
                      h("input", {
                        id: id + "-reference",
                        ref: referenceRef,
                        className: "image-studio-input",
                        value: localFile ? localFile.name : form.reference,
                        readOnly: !!localFile,
                        placeholder: t("referencePlaceholder"),
                        onChange: (event) => {
                          setFileError(false);
                          update2("reference")(event);
                        }
                      }),
                      h("p", { className: "image-studio-muted" }, t("referenceHint"))
                    ) : null
                  ),
                  h(
                    "section",
                    { className: "image-studio-card image-studio-settings" },
                    h(
                      "div",
                      { className: "image-studio-row", role: "group", "aria-label": t("size") },
                      h(
                        "div",
                        { className: "image-studio-line", style: { justifyContent: "space-between" } },
                        h("h3", { className: "image-studio-subtitle" }, icon("frame"), t("size")),
                        h(
                          "label",
                          { className: "image-studio-line image-studio-switch" },
                          h("input", { type: "checkbox", role: "switch", checked: form.custom, onChange: toggleCustom }),
                          t("customSize")
                        )
                      ),
                      !form.custom && h(
                        "div",
                        { className: "image-studio-pair" },
                        h(
                          "label",
                          { className: "image-studio-cell" },
                          t("ratio"),
                          h(
                            "select",
                            { className: "image-studio-select", "aria-label": t("ratio"), value: form.ratio, disabled: form.custom, onChange: update2("ratio") },
                            h("option", { value: "" }, t("autoSize")),
                            h("option", { value: "1:1" }, "1:1"),
                            ...[["landscape", landscape], ["portrait", portrait]].map(([label, options]) => h("optgroup", { key: label, label: t(label) }, ...options.map(([ratio]) => h("option", { key: ratio, value: ratio }, ratio))))
                          )
                        ),
                        h(
                          "label",
                          { className: "image-studio-cell" },
                          t("tier"),
                          h(
                            "select",
                            { className: "image-studio-select", "aria-label": t("tier"), value: preset ? form.tier : "", disabled: !preset, onChange: update2("tier") },
                            !preset && h("option", { value: "" }, t("autoTier")),
                            ...tiers.map((tier) => h("option", { key: tier, value: tier }, tier))
                          )
                        )
                      ),
                      h(
                        "div",
                        { className: "image-studio-pair" },
                        ...[["width", width], ["height", height]].map(([name2, value]) => h(
                          "label",
                          { key: name2, className: "image-studio-cell" },
                          t(name2),
                          h("input", {
                            className: "image-studio-input",
                            type: "number",
                            min: 1,
                            step: 1,
                            placeholder: "—",
                            value,
                            readOnly: !form.custom,
                            onChange: form.custom ? update2(name2) : void 0
                          })
                        ))
                      ),
                      h("p", { className: "image-studio-muted" }, t("sizeHint"))
                    ),
                    h(
                      "details",
                      { className: "image-studio-details" },
                      h("summary", null, t("advanced")),
                      h(
                        "div",
                        { className: "image-studio-row" },
                        h("p", { className: "image-studio-muted" }, t("optionalHint")),
                        h(
                          "div",
                          { className: "image-studio-pair" },
                          field(
                            h("label", { className: "image-studio-label", htmlFor: `${id}-n` }, t("count")),
                            h("input", { id: `${id}-n`, className: "image-studio-input", type: "number", min: 1, max: 10, value: form.n, onChange: update2("n") })
                          ),
                          field(
                            h("label", { className: "image-studio-label", htmlFor: `${id}-quality` }, t("quality")),
                            h("input", { id: `${id}-quality`, className: "image-studio-input", value: form.quality, onChange: update2("quality") })
                          )
                        )
                      )
                    ),
                    h("button", {
                      type: "button",
                      className: "image-studio-button",
                      "data-variant": "primary",
                      disabled: !canSubmit,
                      onClick: submit
                    }, icon("spark"), busy ? t("submitting") : form.mode === "edit" ? t("submitEdit") : t("submit")),
                    missing && !busy && !catalog.loading && !state.loading && h("button", {
                      type: "button",
                      className: "image-studio-help",
                      onClick: missing[1]
                    }, missing[0]),
                    notice(message)
                  )
                ),
                h(
                  "section",
                  { ref: historyRef, className: "image-studio-row image-studio-history" },
                  h(
                    "div",
                    { className: "image-studio-line image-studio-between" },
                    h("h3", { className: "image-studio-subtitle" }, icon("history"), `${t("tasks")} (${state.tasks.length})`),
                    h(
                      "div",
                      { className: "image-studio-tabs", role: "group", "aria-label": t("tasks") },
                      ...["list", "gallery"].map((view) => h("button", { key: view, type: "button", className: "image-studio-button", "aria-pressed": gallery === (view === "gallery"), onClick: () => setGallery(view === "gallery") }, t(view)))
                    )
                  ),
                  state.status && h("p", { className: "image-studio-muted" }, t("outputDir", { dir: state.status.outputDir })),
                  gallery && results.length > 0 && h(
                    "div",
                    { className: "image-studio-gallery" },
                    ...results.map(({ task, image, index, url }) => h(
                      "article",
                      { key: url, className: "image-studio-tile" },
                      h("a", { href: url, target: "_blank", rel: "noreferrer", title: image.path }, h("img", { src: url, loading: "lazy", alt: task.prompt || t("imageAlt", { index: index + 1 }) })),
                      h("p", { className: "image-studio-muted", title: task.prompt }, task.prompt || task.model),
                      imageTools(task, image, index, true)
                    ))
                  ),
                  state.loading ? h("p", { className: "image-studio-muted" }, t("loading")) : null,
                  pollError ? h("p", { className: "image-studio-notice", "data-tone": "warn" }, t("pollFailed", { message: pollError })) : null,
                  !state.loading && state.tasks.length === 0 ? h("p", { className: "image-studio-muted image-studio-empty" }, icon("image", 28), t("tasksEmpty")) : null,
                  h(
                    "div",
                    { className: gallery ? "image-studio-row" : "image-studio-list" },
                    ...state.tasks.filter((task) => !gallery || !task.images.length || task.status !== "succeeded" || task.saveError).map((task) => {
                      const running = isActive(task.status);
                      const failure = forgetError?.taskId === task.taskId ? notice(forgetError) : null;
                      const reuse = () => {
                        setForm((previous) => ({ ...previous, prompt: task.prompt }));
                        promptRef.current?.focus();
                      };
                      const details = (copyError) => h(
                        "article",
                        { key: task.taskId, className: "image-studio-task" },
                        h(
                          "div",
                          { className: "image-studio-line" },
                          h("span", { className: "image-studio-chip", "data-status": task.status }, STATUS_KEYS[task.status] === void 0 ? task.status : t(STATUS_KEYS[task.status])),
                          task.model ? h("span", { className: "image-studio-muted" }, task.model) : null,
                          h("span", { className: "image-studio-muted" }, new Date(task.createdAt).toLocaleString())
                        ),
                        copyError,
                        task.prompt ? h("p", { className: "image-studio-prompt" }, task.prompt) : null,
                        task.error ? h("p", { className: "image-studio-notice", "data-tone": "error" }, task.error) : null,
                        task.saveError ? h("p", { className: "image-studio-notice", "data-tone": "warn" }, t("saveError", { message: task.saveError })) : null,
                        task.pollError ? h("p", { className: "image-studio-notice", "data-tone": "warn" }, t("pollFailed", { message: task.pollError })) : null,
                        task.outsideWorkspace ? h("p", { className: "image-studio-muted" }, t("outsideWorkspace")) : null,
                        task.images.length === 0 ? null : h(
                          "div",
                          { className: "image-studio-grid" },
                          ...task.images.map((image, index) => h(
                            "div",
                            { key: image.path, className: "image-studio-cell" },
                            h(
                              "a",
                              { href: imageUrl(task.taskId, index), target: "_blank", rel: "noreferrer", title: image.path },
                              h("img", { src: imageUrl(task.taskId, index), alt: t("imageAlt", { index: index + 1 }), loading: "lazy" })
                            ),
                            !gallery && h("span", { className: "image-studio-muted" }, image.path),
                            (gallery || task.images.length > 1) && imageTools(task, image, index, false)
                          ))
                        ),
                        gallery && h(
                          "div",
                          { className: "image-studio-actions" },
                          task.status === "unconfirmed" ? null : h("button", {
                            type: "button",
                            className: "image-studio-button",
                            onClick: () => {
                              void poll(task.taskId);
                            }
                          }, t("poll")),
                          task.prompt ? action("reuse", reuse) : null,
                          h("button", {
                            type: "button",
                            className: "image-studio-button",
                            disabled: running,
                            title: t("forgetHint"),
                            onClick: () => {
                              void forget(task.taskId);
                            }
                          }, t("forget"))
                        ),
                        gallery && failure,
                        running ? h("p", { className: "image-studio-muted" }, t("forgetBlocked")) : null
                      );
                      return gallery ? details() : h(HistoryRow, { key: task.taskId, task, t, chooseReference, reuse, poll, forget, failure }, details);
                    })
                  )
                )
              )))
            )
          );
        };
      }
      return {
        inject: ["slots", "locale", "sidebarRightTabs", "remote", "remote.credentials"],
        apply(ctx) {
          const t = ctx.locale.bind(NS);
          ctx.effect(() => ctx.locale.register(NS, { zh, en }), "image-studio: dictionaries");
          ctx.effect(() => ctx.sidebarRightTabs.register({
            id: TAB_ID,
            kind: TAB_KIND,
            title: () => t("title"),
            guide: [{ id: "studio", order: 60, title: () => t("title"), description: () => t("guideDescription"), icon: StudioArtwork }]
          }), "image-studio: tab type");
          const Panel = createPanel(ctx);
          ctx.effect(() => ctx.slots.inject("sidebar.right.pane.tab", () => ctx.slots.register(
            { name: "sidebar.right.pane.tab", key: TAB_ID, locale: NS },
            Panel
          )), "image-studio: tab body");
          ctx.effect(() => ctx.slots.inject("sidebar.right.pane.tab.title", () => ctx.slots.register(
            { name: "sidebar.right.pane.tab.title", key: TAB_ID },
            StudioTitle
          )), "image-studio: tab title");
        }
      };
    }
  });
})();
