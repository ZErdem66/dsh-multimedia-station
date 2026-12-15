---
name: image-studio
description: Generate images from text, edit images when the model supports it, and poll asynchronous image tasks through an OpenAI-compatible image API. Use when the user asks to create, generate, draw, render, or edit an image or picture, to check an image task by task_id, or to list which image models the configured key can use.
whenToUse: The user asks for a picture to be made or changed, or asks about an image task that was already submitted. Do not load it for ordinary file reading or for images that were not requested.
---

# OpenAI-compatible image workflow

This skill drives four agent tools of the **Multimedia Station** plugin. They share one
implementation, so the rules below are what the tools enforce and what you must
follow when choosing parameters.

## Before every run

1. The key is read from the credential reference `IMAGE_API_KEY` (DSH
   credential store or the launch environment). Never write, print, echo, or log
   the key, and never put it in a file in the workspace.
2. Call `image_models` first. It queries the live catalog with that key.
   - When entries declare `supported_endpoint_types`, only models that declare
     `image-generation` are returned.
   - A plain OpenAI catalog declares no endpoint types, so every listed model id
     is returned. Treat that list as candidates, not proof that a model draws.
3. Choose the model:
   - If the user named a model, use that exact id. If the catalog does not list
     it, say so and stop. Do not substitute another model.
   - If the user named none, ask which model to use, or use the one the user
     configured as their default and say which one you used.
   - Never pick a model by its name or by guessing its abilities.

## What the catalog does not tell you

The model list says nothing about sizes, quality, image edits, multiple outputs,
or transparent backgrounds. Confirm those in the model's own documentation.

- Send only `model`, `prompt`, and `n: 1` unless the documentation confirms more.
- Add `size`, `quality`, `response_format`, or `extra_params` only when the
  documentation confirms the value for that model.
- Use `image_edit` only when the documentation confirms the model supports
  edits. If you cannot confirm it, say so and ask the user; do not guess.

## Billed calls

`image_generate` and `image_edit` submit a billed request. Call them
only after the user asked for an image. Do not call them to test whether a model
works.

## Synchronous and asynchronous responses

The API decides the shape of a successful submission:

- **Image data returned immediately.** The request is finished; the tool saves
  the images and returns a local record whose status is `succeeded`.
- **A `task_id` returned.** The server accepted an asynchronous job. By default
  the tool waits for it and saves the images; a local timeout leaves it running.

Rules for asynchronous jobs:

- If the result says `timed_out: true`, the task is still running on the server.
  Call `image_task` with the same `task_id` later. Never submit again.
- If a submission failed with an uncertain outcome (timeout, 5xx, 524), the server
  may have accepted and billed it. Tell the user to check the usage log. Do not
  resubmit on your own.
- `image_task` with no `task_id` lists the tracked tasks. A task that already
  produced images locally returns immediately.
- A `failed` task reports the provider's error message; report it and stop.

## Results

- Successful images are saved under `image-studio/` in the session working
  directory (or the `output_dir` you pass) and the tool returns their paths.
- Show the user the saved files: report each path and the model used. Use the
  `present` tool when a separate file card helps.
- The tool result embeds the images in the conversation only when the current
  model accepts image input; otherwise the note says where to view them.
- Image downloads are made without the API key. Never send the key to an image
  storage domain.

## Errors

| Situation | What to do |
|---|---|
| Key not configured | Ask the user to save it in the **Multimedia Station** panel (key field) or set `IMAGE_API_KEY` before starting DSH. |
| Empty model list | Check the key's group and permissions, or whether the provider lists models at all; do not send a billed request. |
| 400 | Check the model's documentation and correct the parameters; do not retry unchanged. |
| 401 / 403 | Key validity, group permission, or model restriction. |
| 413 | Compress the reference image. |
| 429 | Wait for existing tasks and back off. |
| Save error | The task succeeded but the files were not written; for a server task, poll the same `task_id` again while the result link is valid. |
