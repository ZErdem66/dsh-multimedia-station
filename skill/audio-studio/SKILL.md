---
name: audio-studio
description: Generate local music and speech with configured audio.cpp profiles and saved voices; inspect local audio jobs.
whenToUse: The user asks to synthesize speech, design a voice, make music or check a local audio job.
---
Call audio_models to select a matching online profile, never guess an ID or substitute another model. Only submit audio when requested. For audio_tts use a user-authorized saved voice_id from audio_voices (tts or clon), or instruction for Breeze voice design (tts or vdes). Ask the user to save recordings from the Library first. For audio_music use a gen profile, text for style and optional lyrics and duration in seconds. Do not pass files or URLs. Each submission returns a local task id. Use media_task with task_id to check the original job. Never resubmit on uncertainty: list recent jobs instead. A repeated request_id (UUID v4) identifies the same retained submission. Share the path only after succeeded. Failed jobs are not automatically retried. For images use image-studio.
