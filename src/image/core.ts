/**
 * Zero-dependency client for an OpenAI-compatible image-generation API.
 *
 * Rules encoded here:
 * - Generation and edits use `/v1/images/generations` and `/v1/images/edits`.
 *   A server that answers with image data is done; one that answers with a
 *   `task_id` is polled through `/v1/images/tasks/{task_id}` instead.
 * - The model list is never hard-coded. Every run queries `/v1/models` with the
 *   caller's key and keeps entries whose `supported_endpoint_types` contains
 *   `image-generation`. A catalog that declares no endpoint types at all (the
 *   plain OpenAI shape) yields every listed model id.
 * - A model the caller named is never replaced. An unavailable model is an error.
 * - Local waiting never cancels the server task, and an uncertain submission is
 *   never repeated automatically.
 * - The `Authorization` header is attached only to the configured API origins.
 *   Image downloads never carry the key.
 * - Optional request fields the caller did not confirm are omitted.
 *
 * The module performs no filesystem or environment access by itself: callers pass
 * the key, the settings, and (for saving) an output directory.
 *
 * @module dsh-multimedia-station/core
 */

export * from './assets.js'
export * from './provider.js'
export {
  DEFAULT_API_BASE,
  DEFAULT_KEY_ENV,
  DEFAULT_MODEL_ENV,
  IMAGE_ENDPOINT_TYPE,
  ImageStudioError,
  KNOWN_STATUSES,
  redact,
  resolveSettings,
  TERMINAL_STATUSES,
} from './transport.js'
