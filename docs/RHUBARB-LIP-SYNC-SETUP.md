# Rhubarb Lip Sync setup

AI Kids Content Studio uses Rhubarb Lip Sync for speech-recognition-based, time-coded mouth-shape cues. These cues are **not phoneme/word forced-alignment timestamps**. Hindi and other non-English recordings must use Rhubarb's language-independent `phonetic` recognizer.

## Install on a developer machine

From the repository root:

```powershell
cd backend
npm run setup:rhubarb
npm run check:rhubarb
```

The setup command downloads the pinned official Rhubarb Lip Sync v1.14.0 release for the current supported platform and extracts it under `backend/tools/rhubarb/1.14.0`. That directory is ignored by Git. The backend discovers the executable there automatically; no global PATH modification is required.

Supported installer assets:
- Windows x64
- macOS x64
- Linux x64

The setup command requires Node.js with built-in `fetch`, plus PowerShell on Windows or `unzip` on macOS/Linux.

## Existing system installation

You can install Rhubarb yourself from the [official releases page](https://github.com/DanielSWolf/rhubarb-lip-sync/releases) and set `RHUBARB_BIN` to the full executable path.

Windows PowerShell example:

```powershell
$env:RHUBARB_BIN = "D:\tools\rhubarb\rhubarb.exe"
npm run check:rhubarb
```

For a persistent environment setting, configure `RHUBARB_BIN` in the backend service/container environment rather than relying on a terminal-only variable.

## Production deployment

Install Rhubarb during the backend image/build stage or mount the extracted release into the backend runtime. Set `RHUBARB_BIN` explicitly in containers when the executable is not under `backend/tools/rhubarb`.

Do not commit the downloaded binary or the extracted archive to the repository. The runtime checks for the executable. When Rhubarb is unavailable, the application currently falls back to WAV energy-envelope approximation and emits a warning; the result is marked `audio_envelope_approx`, not phoneme-aligned. Monitor the `lipSyncMeta` fields and do not label approximate cues as phoneme alignment.

## Recognizer selection

- English language codes (`en`, `en-US`, etc.) use `pocketSphinx`.
- Hindi and all other non-English/unspecified language codes use `phonetic`.

Rhubarb's `--dialogFile` supplies the expected dialogue text to improve recognition, but Rhubarb still performs speech recognition internally. Its JSON output is a list of timestamped mouth shapes, not word/phoneme boundary data.

Official documentation: [Rhubarb Lip Sync README — command-line options and recognizers](https://github.com/DanielSWolf/rhubarb-lip-sync/blob/master/README.adoc).


---

## Optional production word-level subtitles (WhisperX)

Rhubarb and the WAV energy fallback create mouth-shape cues. They do **not** provide word boundaries. AI Media Studio can optionally use a separate WhisperX forced-alignment worker for Hindi and English subtitle word timings. The worker receives the exact text sent to TTS and aligns that transcript against the generated audio.

### Install the optional aligner

Use a dedicated Python environment. Linux or WSL2 is recommended for a production worker; CPU mode is supported but slower. The normal Node backend does not require WhisperX unless it is enabled.

```bash
python3 -m venv .venv-whisperx
source .venv-whisperx/bin/activate
python -m pip install --upgrade pip
python -m pip install whisperx
```

Windows PowerShell (CPU mode) example:

```powershell
py -3 -m venv .venv-whisperx
.\.venv-whisperx\Scripts\Activate.ps1
python -m pip install --upgrade pip
python -m pip install whisperx
$env:WHISPERX_ENABLED = "true"
$env:WHISPERX_PYTHON = (Resolve-Path .\.venv-whisperx\Scripts\python.exe).Path
$env:WHISPERX_DEVICE = "cpu"
```

Configure these variables in the backend process environment:

- `WHISPERX_ENABLED=true` — explicit opt-in; without this, the feature stays disabled.
- `WHISPERX_PYTHON` — Python executable in the environment that has WhisperX installed.
- `WHISPERX_DEVICE=auto` — automatically uses CUDA where supported, otherwise CPU. Set `cpu` to force CPU.
- `WHISPERX_ALIGN_WORKER` — optional absolute path to `backend/scripts/whisperx-align-worker.py` when the backend working directory is unusual.
- `WHISPERX_ALIGN_TIMEOUT_MS=180000` — maximum wait for an alignment request.
- `WHISPERX_PROBE_TIMEOUT_MS=8000` — import probe timeout.

The first alignment for each language loads its wav2vec2 alignment model and may download model weights from Hugging Face. Subsequent requests reuse the long-running Python worker and its cached language model. Hindi forced alignment uses WhisperX's configured Hindi model; the transcript should be in Devanagari for that model. Romanized Hindi is not silently treated as Devanagari Hindi and remains on estimated timing unless a suitable transliteration model is configured.

### Timing semantics

- `wordTimingSource=forced_aligner`: word timestamps came from WhisperX forced alignment.
- `wordTimingSource=estimated`: no supported/available aligner or alignment failed; the editor must show an estimated-timing warning.
- `wordTimingSource=none`: no usable spoken text/audio was available.

Rhubarb viseme metadata remains separate. A word-aligned subtitle does not mean mouth phonemes are aligned. Never label an audio-envelope/Rhubarb mouth cue as word- or phoneme-forced alignment.

Official implementation references:
- [WhisperX README and alignment usage](https://github.com/m-bain/whisperX)
- [WhisperX default language alignment models](https://github.com/m-bain/whisperX/blob/main/whisperx/alignment.py)
