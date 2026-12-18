#!/usr/bin/env python3
"""Persistent JSON-lines worker for transcript-guided WhisperX forced alignment.

Input per line:
  {"id": "...", "audioPath": "...", "text": "...", "lang": "hi"}

Output per line:
  {"id": "...", "ok": true, "words": [{"text": "...", "start": 0.1, "end": 0.3}]}

WhisperX alignment models are cached per language for the lifetime of this process.
The transcript is supplied by the application (from the exact TTS text), so this
worker aligns the intended words rather than replacing them with ASR transcription.
"""

from __future__ import annotations

import contextlib
import json
import os
import sys
import threading
import time
import traceback
from typing import Any

_ALIGN_MODELS: dict[str, tuple[Any, Any, str]] = {}


def normalize_language(value: str) -> str:
    raw = (value or "").strip().lower().replace("_", "-")
    aliases = {
        "hindi": "hi",
        "english": "en",
        "en-us": "en",
        "en-gb": "en",
        "hi-in": "hi",
    }
    return aliases.get(raw, raw.split("-", 1)[0] or "en")


def get_alignment_model(language: str):
    if language in _ALIGN_MODELS:
        return _ALIGN_MODELS[language]

    import whisperx

    device = resolve_device()

    model, metadata = whisperx.load_align_model(
        language_code=language,
        device=device,
    )
    _ALIGN_MODELS[language] = (model, metadata, device)
    return _ALIGN_MODELS[language]


def resolve_device() -> str:
    import torch

    requested_device = (os.environ.get("WHISPERX_DEVICE") or "auto").strip().lower()
    if requested_device == "auto":
        return "cuda" if torch.cuda.is_available() else "cpu"
    return requested_device


def ping_request(payload: dict[str, Any]) -> dict[str, Any]:
    """Health check: reports versions and, with warmupLanguages, loads those models."""
    import shutil

    import torch
    import whisperx

    try:
        from importlib.metadata import version as package_version
        whisperx_version = package_version("whisperx")
    except Exception:
        whisperx_version = getattr(whisperx, "__version__", "unknown")

    warmed: list[str] = []
    for language in payload.get("warmupLanguages") or []:
        code = normalize_language(str(language))
        get_alignment_model(code)
        warmed.append(code)

    return {
        "whisperxVersion": whisperx_version,
        "torchVersion": torch.__version__,
        "device": resolve_device(),
        "ffmpeg": shutil.which("ffmpeg") is not None,
        "loadedLanguages": sorted(_ALIGN_MODELS.keys()),
        "warmedLanguages": warmed,
    }


def align_request(payload: dict[str, Any]) -> dict[str, Any]:
    import whisperx

    audio_path = str(payload.get("audioPath") or "").strip()
    transcript = str(payload.get("text") or "").strip()
    language = normalize_language(str(payload.get("lang") or "en"))

    if not audio_path or not os.path.isfile(audio_path):
        raise ValueError("Audio file does not exist or is not accessible to WhisperX.")
    if not transcript:
        raise ValueError("Transcript text is empty.")

    model, metadata, device = get_alignment_model(language)
    audio = whisperx.load_audio(audio_path)
    duration_seconds = float(len(audio)) / 16000.0
    if duration_seconds <= 0:
        raise ValueError("Audio file has no decodable samples.")

    segments = [{
        "start": 0.0,
        "end": duration_seconds,
        "text": transcript,
    }]
    aligned = whisperx.align(
        segments,
        model,
        metadata,
        audio,
        device,
        return_char_alignments=False,
    )

    output: list[dict[str, Any]] = []
    for segment in aligned.get("segments", []):
        for word in segment.get("words", []) or []:
            word_text = str(word.get("word") or word.get("text") or "").strip()
            start = word.get("start")
            end = word.get("end")
            if not word_text or start is None or end is None:
                continue
            try:
                start_seconds = max(0.0, float(start))
                end_seconds = min(duration_seconds, float(end))
            except (TypeError, ValueError):
                continue
            if end_seconds <= start_seconds:
                continue
            output.append({
                "text": word_text,
                "start": start_seconds,
                "end": end_seconds,
            })

    if not output:
        raise RuntimeError(
            "WhisperX returned no word timings for this transcript. "
            "Check that the language alignment model supports the text."
        )
    return {
        "words": output,
        "durationMs": int(round(duration_seconds * 1000)),
    }


def _parent_alive(pid: int) -> bool:
    if os.name == "nt":
        import ctypes

        PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
        STILL_ACTIVE = 259
        handle = ctypes.windll.kernel32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, False, pid)
        if not handle:
            return False
        try:
            code = ctypes.c_ulong()
            if not ctypes.windll.kernel32.GetExitCodeProcess(handle, ctypes.byref(code)):
                return True
            return code.value == STILL_ACTIVE
        finally:
            ctypes.windll.kernel32.CloseHandle(handle)
    try:
        os.kill(pid, 0)
        return True
    except OSError:
        return False


def _start_parent_watchdog() -> None:
    """Exit when the Node server that spawned us is gone, so restarts never leave a loaded model behind."""
    raw = os.environ.get("WHISPERX_PARENT_PID", "").strip()
    if not raw.isdigit():
        return
    parent_pid = int(raw)

    def watch() -> None:
        while True:
            time.sleep(3)
            if not _parent_alive(parent_pid):
                os._exit(0)

    threading.Thread(target=watch, daemon=True).start()


def main() -> None:
    _start_parent_watchdog()
    # Hindi transcripts must survive the pipe: never fall back to the Windows ANSI code page.
    for stream in (sys.stdin, sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8")
        except Exception:
            pass
    # stdout is reserved for machine-readable responses. Diagnostics go to stderr.
    for raw_line in sys.stdin:
        line = raw_line.strip()
        if not line:
            continue
        request_id = None
        try:
            payload = json.loads(line)
            request_id = payload.get("id")
            # Libraries print progress to stdout; keep stdout for JSON responses only.
            with contextlib.redirect_stdout(sys.stderr):
                if payload.get("op") == "ping":
                    aligned = ping_request(payload)
                else:
                    aligned = align_request(payload)
            response = {"id": request_id, "ok": True, **aligned}
        except Exception as error:  # keep the persistent process alive for later requests
            response = {
                "id": request_id,
                "ok": False,
                "error": str(error),
            }
        try:
            sys.stdout.write(json.dumps(response, ensure_ascii=False))
            sys.stdout.write(chr(10))
            sys.stdout.flush()
        except Exception:
            traceback.print_exc(file=sys.stderr)


if __name__ == "__main__":
    main()
