# Local synthesis

Use a trusted audio.cpp installation and model root as described in the README. In Music or Speech, expand Local audio settings, save and detect, then create an **offline** profile. Start is optional. A request starts the selected model on demand. Switch workspaces while it runs; return to view the result. The two pages share one serialized server.

- Breeze-TTS-2: use a `tts` profile for both modes. Describe a voice or upload a WAV and supply the exact transcript. Dedicated `clon` and `vdes` profiles limit the choice.
- Drama-3: upload a WAV and transcript, then use expression tags in the script and choose a chunking strategy in advanced parameters.
- Index-TTS-2: upload a WAV. Choose an emotion description and optional intensity (0–1), or provide an eight-number vector in advanced parameters instead of the description.
- ACE Music V1 Flash: use a `gen` profile, enter a musical description and duration budget. Uncheck Instrumental to provide lyrics. Actual duration can differ.

Reference WAVs (maximum 8 MiB) are sent inline to the local engine, not retained in history. Generation returns validated WAV audio (maximum 128 MiB). Completed files are saved under `audio-studio` in the session workspace or private plugin storage if writing there is unavailable. Open the player in history to listen and download. The plugin retains up to 200 completed job records across sessions and shows only the current session and task type. Old files remain on disk. Restarted jobs are marked interrupted and never resubmitted automatically.
