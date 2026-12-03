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
- macOS x64 / arm64 (official macOS release asset)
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
