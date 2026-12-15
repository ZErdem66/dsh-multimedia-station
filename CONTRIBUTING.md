# Developing Multimedia Station

Use Node.js 22.18+ or 24 LTS and npm. From the repository root:

```sh
npm ci --ignore-scripts
npm run check
npm run pack:bundle
```

`check` runs strict TypeScript, Biome, the offline core/Host tests, an esbuild build and Vitest contracts. `npm run format` applies Biome fixes to TypeScript. Existing JavaScript is deliberately outside this migration boundary: keep the root Host and client entries installable directly from Git. Write new build tooling and tests in strict TypeScript. Commit lockfile updates with dependency changes.

`npm run build` replaces only the generated `dist/` tree. The standalone bundle includes Node ESM entries, the browser loader script, the CLI and explicit runtime resources. `npm run pack:bundle` packages **that directory** into a local tarball. Neither step installs a plugin or modifies a DSH profile. Keep local settings, credentials, models and generated media outside the checkout.

Tests use temporary directories and simulated services; no installed DSH, model, key, GPU or paid call is required. Vitest copies the built bundle outside the checkout, runs the Host contract against it and exercises client registrations in a VM. This checks the loader contract, not browser rendering. For optional schema validation, set `DSH_INSTALL_DIR` to a compatible Harness package directory with sibling `@deepseek-ai/dsh-tools`, then run `node scripts/host-selftest.mjs --with-harness`.

## Source and Git-installable entries

Edit `src/image/` for the OpenAI-compatible provider, transport and image files, `src/shared/tasks.ts` for the version-1 JSON task registry, and `src/client/form.ts` for form submission and polling decisions. `src/client/panel.js` contains the React shell; `index.js` remains the Host adapter. The legacy image endpoints, credential names, saved profiles and task IDs are public compatibility boundaries.

After editing sources, run `npm run format` and `npm run generate`. Include the three generated entries (`client.js`, `lib/core.js`, `lib/tasks.js`) with source changes so Git installs work without npm lifecycle scripts. `npm run check:generated` compares an in-memory rebuild against those files without updating them; both CI and the distribution build enforce it. Use `npm run check` before committing. Recovery tests use synthetic records and isolated session directories.

## Offline parameter contracts

Open **Model parameters · Offline preview** in the sidebar, paste a v1 audio.cpp model specification, and apply. Example:

```json
{"schema_version":1,"family":"demo","tasks":["music"],"options":{"request":[{"name":"lyrics","type":"string"},{"name":"seed","type":"int","min":0,"default":42}]}}
```

Import a scoped preset such as `{"request":{"seed":7,"retired":true}}`. The editor retains stale fields in the draft and marks them as excluded. Reapply a revised specification to compare defaults. Reset removes an explicit value. Copy the validated overrides for known options. The preview is local to the mounted panel and does not load models, submit requests or persist data.

`src/audiocpp/spec.ts` maps specification data to the provider-neutral contract in `src/shared/parameters.ts`. Pass a scoped semantic map to `parseSpec` for special controls. Capability tags describe the static family, not runtime endpoint guarantees. `evaluate` returns effective values, excluded keys, validation errors, and only known explicit overrides (null on validation errors). Never forward the draft. Inspect schema warnings before integrating a provider: unsupported field types are skipped; model-specific conditional rules and request envelopes require separate adapters.

Unversioned family specifications with the same options structure are accepted alongside v1. Explicit unknown schema versions fail. Multiple packages may share family-level options; package variants are not merged into a fabricated per-checkpoint contract. Inline enum values take precedence over the named framework presets `weight_type_full`, `weight_type_conv`, `text_chunk_mode_full` (checked against audio.cpp 0.9.8 CLI help). Unknown presets without choices are flagged and excluded. Recheck named choices against the installed runtime before inference.
