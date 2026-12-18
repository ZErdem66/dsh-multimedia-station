# dsh-multimedia-station

A generic image workflow for any OpenAI-compatible image-generation API,
delivered as a DeepSeek Harness bundle: one Host plugin, one right-sidebar
panel, four agent tools, a bundled skill, and a zero-dependency core module
with a CLI.

## What it does

- **Text to image** through `POST /v1/images/generations`.
- **Image edits** through `POST /v1/images/edits` when the model's documentation confirms edits support.
- **Two response shapes.** A server that answers with `data` images is done immediately. A server that answers with a `task_id` is polled through `GET /v1/images/tasks/{task_id}`; the id is kept in a local registry (`$DSH_HOME/image-studio/tasks.json`) so it survives restarts.
- **Model discovery** before every run: `GET {apiBase}/v1/models` with the configured key. When entries declare `supported_endpoint_types`, only `image-generation` models are kept; a plain OpenAI catalog that declares no endpoint types returns every listed model, so confirm image support in the model documentation. No model list is stored anywhere.

The default API origin is `https://api.openai.com`. Point `apiBase` (or
`IMAGE_API_BASE`) at any other OpenAI-compatible provider; both `apiBase` and
the catalog URL must use HTTPS.

## Safety rules encoded in the code

- A model the caller named is never replaced. If the live catalog lacks it, the call fails with the list of available models.
- A local timeout is reported as "still running", never as a failure, and nothing is resubmitted. An uncertain submission (timeout, 5xx, 524) is recorded as `unconfirmed` and reported; it is never retried automatically.
- Only `model`, `prompt`, and `n` are sent unless the caller passes a `size`, `quality`, `response_format`, or extra field it has confirmed.
- The `Authorization` header is attached only to the configured API origin and catalog origin. Image downloads follow redirects manually and carry no key and no cookies.
- The key is read from the credential reference `IMAGE_API_KEY` (DSH credential store, launch environment, `.env`). It is never written to the task registry, tool results, logs, or workspace files.

## Layout

| Path | Role |
|---|---|
| `index.js` | Host plugin: studio, agent tools, browser routes, `imageStudio` service, runtime skill |
| `client.js` | Browser half: right-sidebar tab with key, model, prompt, task list, and image grid |
| `lib/core.js` | Zero-dependency API client (catalog, submit, poll, download, save) |
| `lib/tasks.js` | Durable task registry |
| `lib/http.js` | Authenticated routes under `/api/image-studio/*` |
| `skill/image-studio/SKILL.md` | Agent skill registered at runtime |
| `scripts/image-studio.mjs` | CLI for use without the plugin |

## Connection profiles

Open the right-sidebar panel and expand **Connection** (it is open by default).
One profile owns everything needed to reach a provider:

- **Profile** — choose an existing profile; switching activates it immediately.
- **Profile name** — a label such as `OpenAI` or `Local`.
- **API base** — origin only, for example `https://api.openai.com`. Do not append `/v1` or another path.
- **Model catalog URL** — optional; leave it empty to use `{apiBase}/v1/models`.
- **API key** — stored under the profile's own credential reference; leave the field empty to keep the saved key.
- **New profile** creates a profile with a new `IMAGE_API_KEY_<NAME>` reference. **Delete profile** removes the profile but keeps its saved key in the credential store.

**Save connection** persists the active profile and applies it to later requests immediately. Profiles live in `$DSH_HOME/image-studio/config.json` as a versioned `{ active, profiles }` document. A profile value overrides the same field in the plugin row config; switching profiles clears the cached model list and re-queries it. Version 1's single `{apiBase, modelsUrl}` document is migrated to a `Default` profile in memory.

The first installation starts with one `Default` profile using the row config or `IMAGE_API_BASE` / `IMAGE_MODELS_URL` and the `IMAGE_API_KEY` credential reference.

## Configuration

The plugin row accepts these optional fields (defaults in parentheses):

| Field | Default | Meaning |
|---|---|---|
| `apiBase` | `https://api.openai.com` | Image endpoint origin |
| `modelsUrl` | `{apiBase}/v1/models` | Catalog URL queried before every run |
| `modelsFallback` | `true` | Query the API origin's catalog when the primary URL is blocked by a non-API response |
| `keyEnv` | `IMAGE_API_KEY` | Credential reference holding the key |
| `defaultModel` | none | Model used when a call names none; still validated against the live catalog |
| `outputDir` | `image-studio` | Directory for saved images, relative to the session working directory |
| `stateDir` | `$DSH_HOME/image-studio` | Task registry directory |
| `registerTools` / `registerRoutes` / `registerSkill` | `true` | Turn the tools, browser routes, or skill off |

## Install as a plugin

In DeepSeek Harness: **Plugins → Add plugin → local directory**, then select this
directory; or ask the agent to install it with the plugin manager. After
installation the panel appears in the right sidebar and the tools and skill
become available in new sessions.

## Use without the plugin

```sh
export IMAGE_API_KEY=...        # set in your shell; never commit it
export IMAGE_API_BASE=https://your-provider.example.com   # when not OpenAI
node scripts/image-studio.mjs models
node scripts/image-studio.mjs generate --model <id-from-models> --prompt "a shiba in an astronaut helmet, film look"
node scripts/image-studio.mjs task --task <task_id> --wait
```

The CLI needs Node.js 22 or newer and nothing else.

## Local audio.cpp runtime

Use a trusted local audio.cpp installation containing `audiocpp_server`, the matching sibling `audiocpp_cli` and `model_specs/`. Before opening the panel, set both `DSH_AUDIOCPP_SERVER` (canonical absolute executable path) and `DSH_AUDIOCPP_ROOT` (approved model directory) in the Host environment or create a private `$DSH_HOME/image-studio/audio/trust.json` (under `stateDir/audio` for custom state). Example:

```json
{"servers":["/opt/audio/bin/audiocpp_server"],"roots":["/opt/models"]}
```

Keep the entire installation and the approved model tree under your control. Only approve trusted binaries, dependencies, model packages and specifications. The browser cannot add executable paths. The environment pair takes precedence over the local file. Use the authenticated loopback Web UI: open Local audio, refresh, choose the approved server, set idle minutes (0 disables; default 10) and save/detect. Choose the device, family, task and mode from the runtime list. Enter an absolute GGUF path or package directory with GGUF files, optionally load the parameter form and edit overrides, then save. Re-run detection before editing after a Host restart. Offline profiles survive unmounts; edit the path and save after remounting. Removing a profile never deletes models.

Start registers one lazy model on an ephemeral loopback port; ready means service and model registration, not weight load or successful synthesis. Stop waits for outstanding leases. `imageStudio.withModel(profileId, async ({url,model}) => ...)` serializes Host callers; finish consuming the response inside the callback. Changing models waits for the old child to exit. Status checks do not extend idle time. Editing the active profile or changing the service/timeout stops the child. Local options containing file paths or scripts are excluded from this interface. No inference is triggered by discovery or preview.
