"""
Benchmark: AI4Bharat Indic Parler-TTS on CPU
Generates two Hindi sentences (female narrator + male dialogue) and reports timings.
Run from the backend directory:
  .venv-parler/Scripts/python scripts/parler-benchmark.py
"""
import time, sys, os, pathlib
sys.stdout.reconfigure(encoding="utf-8")
sys.stderr.reconfigure(encoding="utf-8")

SCRATCHPAD = pathlib.Path(os.environ.get("SCRATCHPAD", "."))
OUT_DIR = SCRATCHPAD

def measure(label, fn):
    t0 = time.time()
    result = fn()
    elapsed = time.time() - t0
    print(f"[{label}] {elapsed:.2f}s", flush=True)
    return result, elapsed

print("=== Indic Parler-TTS CPU Benchmark ===", flush=True)
print(f"Python: {sys.version}", flush=True)

# --- Load model ---
print("\n[1/4] Importing torch + transformers...", flush=True)
import torch
import soundfile as sf
print(f"  torch: {torch.__version__}, cuda: {torch.cuda.is_available()}", flush=True)

print("\n[2/4] Loading model (ai4bharat/indic-parler-tts) — first run downloads ~2 GB...", flush=True)
(model, model_time), _ = measure("model_load", lambda: (None, None))

try:
    from parler_tts import ParlerTTSForConditionalGeneration
    from transformers import AutoTokenizer
except ImportError as e:
    print(f"ERROR: {e}", flush=True)
    sys.exit(1)

t0 = time.time()
MODEL_ID = "ai4bharat/indic-parler-tts"
try:
    tokenizer = AutoTokenizer.from_pretrained(MODEL_ID)
    model = ParlerTTSForConditionalGeneration.from_pretrained(MODEL_ID, low_cpu_mem_usage=True)
except Exception as e:
    print(f"ERROR loading model: {e}", flush=True)
    sys.exit(1)
model_load_time = time.time() - t0
print(f"  Model loaded in {model_load_time:.1f}s", flush=True)

# --- Generate sample 1: female narrator ---
TEXT1 = "रात तीन बजे अचानक फोन की घंटी बजी। कबीर हड़बड़ाकर उठा और स्क्रीन देखी।"
DESC1 = "Divya speaks clearly and calmly as a storyteller. The recording is very clear with no background noise."

print(f"\n[3/4] Narration (female, neutral):", flush=True)
print(f"  Text: {TEXT1[:50]}...", flush=True)
t0 = time.time()
try:
    input_ids = tokenizer(DESC1, return_tensors="pt").input_ids
    prompt_ids = tokenizer(TEXT1, return_tensors="pt").input_ids
    with torch.no_grad():
        generation = model.generate(input_ids=input_ids, prompt_input_ids=prompt_ids)
    audio = generation.cpu().numpy().squeeze()
    gen1_time = time.time() - t0
    out1 = str(OUT_DIR / "parler_bench_narration.wav")
    sf.write(out1, audio, model.config.sampling_rate)
    dur = len(audio) / model.config.sampling_rate
    rtf = gen1_time / dur
    print(f"  Generated {dur:.2f}s audio in {gen1_time:.1f}s (RTF: {rtf:.2f}x)", flush=True)
    print(f"  Output: {out1}", flush=True)
except Exception as e:
    print(f"  ERROR: {e}", flush=True)
    gen1_time = None

# --- Generate sample 2: male dialogue ---
TEXT2 = "कबीर... दरवाज़ा मत खोलना। मैं बाहर नहीं हूँ।"
DESC2 = "Rohit speaks in a fearful, hushed tone. The recording is very clear with no background noise."

print(f"\n[4/4] Dialogue (male, fearful):", flush=True)
print(f"  Text: {TEXT2[:50]}", flush=True)
t0 = time.time()
try:
    input_ids = tokenizer(DESC2, return_tensors="pt").input_ids
    prompt_ids = tokenizer(TEXT2, return_tensors="pt").input_ids
    with torch.no_grad():
        generation = model.generate(input_ids=input_ids, prompt_input_ids=prompt_ids)
    audio = generation.cpu().numpy().squeeze()
    gen2_time = time.time() - t0
    out2 = str(OUT_DIR / "parler_bench_dialogue.wav")
    sf.write(out2, audio, model.config.sampling_rate)
    dur = len(audio) / model.config.sampling_rate
    rtf = gen2_time / dur
    print(f"  Generated {dur:.2f}s audio in {gen2_time:.1f}s (RTF: {rtf:.2f}x)", flush=True)
    print(f"  Output: {out2}", flush=True)
except Exception as e:
    print(f"  ERROR: {e}", flush=True)
    gen2_time = None

print("\n=== SUMMARY ===", flush=True)
print(f"  Model load:   {model_load_time:.1f}s", flush=True)
if gen1_time: print(f"  Narration:    {gen1_time:.1f}s", flush=True)
if gen2_time: print(f"  Dialogue:     {gen2_time:.1f}s", flush=True)
if gen1_time and gen2_time:
    total_gen = gen1_time + gen2_time
    print(f"  5-scene estimate: {5 * (total_gen / 2):.0f}s just for 2 lines/scene", flush=True)
print("WAVs written — listen to judge quality.", flush=True)
