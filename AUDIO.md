# Local synthesis

Use a trusted audio.cpp installation and model root as described in the README. In Music or Speech, expand Local audio settings, save and detect, then create an **offline** profile. Start is optional. A request starts the selected model on demand. Switch workspaces while it runs; return to view the result. The two pages share one serialized server.

- Breeze-TTS-2: use a `tts` profile for both modes. Describe a voice or upload a WAV and supply the exact transcript. Dedicated `clon` and `vdes` profiles limit the choice.
- Drama-3: upload a WAV and transcript, then use expression tags in the script and choose a chunking strategy in advanced parameters.
- Index-TTS-2: upload a WAV. Choose an emotion description and optional intensity (0–1), or provide an eight-number vector in advanced parameters instead of the description.
- ACE Music V1 Flash: use a `gen` profile, enter a musical description and duration budget. Uncheck Instrumental to provide lyrics. Actual duration can differ.

Reference WAVs (maximum 8 MiB) are sent inline to the local engine, not retained in history. Generation returns validated WAV audio (maximum 128 MiB). Completed files are saved under `audio-studio` in the session workspace or private plugin storage if writing there is unavailable. Open the player in history to listen and download. The plugin retains up to 200 completed job records across sessions and shows only the current session and task type. Old files remain on disk. Restarted jobs are marked interrupted and never resubmitted automatically.

## Library and local tools / 媒体库和本地工具

Open **Library** to filter and search works in this session. Use a workspace image for editing or a speech result as a reference. Save a speech result or authorized WAV (up to 8 MiB) with a name and verified transcript. For long speech, check and complete the abbreviated history text first. Voice copies are private to this Harness profile and available across sessions. Renaming or deleting a voice leaves the original intact. Select a saved voice under Speech → Reference WAV.

在「媒体库」搜索当前会话作品，选择图片用于改图，或用语音作品作参考。保存音色时确认录音授权并核对完整原文（长文本记录只保留摘要），也可上传不超过 8 MiB 的 WAV。音色独立存储，在当前配置的各会话间共享，改名和删除不影响原作品。在「语音 → 参考音频」中选取已存音色。

Agent: `audio_models` lists local offline profiles, `audio_voices` lists saved names and IDs. Use `audio_tts` with a saved voice ID or a Breeze design instruction, or `audio_music` with a description, optional lyrics and duration. These enqueue local jobs. `media_task` lists this session's audio jobs or gets a specific `task_id`. Use `image_task` for images. Reuse the same UUID v4 `request_id` for the same retained request; check the queue before retrying.
