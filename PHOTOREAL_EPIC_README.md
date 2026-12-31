# Photoreal Epic Mode — Changes README

Date: 2026-12-31
Branch: `ai_media_studio`
Main commit: `f2909c1` — "Add photoreal epic mode for cinematic devotional reels"
Base commit (already on GitHub): `463b162`

## Why this was added

The existing Cinematic Devotional Reel mode (`devotional`) is locked to a
classical Indian devotional **painting** style, and its negative prompt
explicitly bans photorealistic renders. Kishkindha-style reels (like Epic
Sanatan Tales' "KISHKINDHA | The Kingdom of the Vanaras") are the opposite:
photoreal live-action VFX — real fur, skin, wet stone, rain, cinematic grade,
with strong body action and tracking/aerial camera moves.

So a second mode was added **alongside** the old one. Nothing you already
made changes: painting-style stories keep working exactly as before.

## What is new

New template id: **`epic-photoreal`**
Frontend label: **"Photoreal Epic / Mythology"**

- **Photoreal look** — live-action epic film style prompts: real skin/fur
  texture, wet stone, volumetric light, mist and rain, deep teal / warm
  amber cinematic grade, high-end VFX feature-film detail.
- **Photoreal character masters** — full-body front view on neutral grey,
  anatomically correct limbs, hands, feet and tail; no extra limbs,
  characters, text or grids. Generate and approve these first — character
  consistency depends on them.
- **Action motion prompts** — natural body mechanics and weight (climbing,
  leaping, marching, roaring), face/fur/anatomy/outfit preserved, no
  morphing, no extra limbs, no new characters.
- **Epic cameras** — tracking, tracking-left/right, push-in, pull-back,
  aerial, drone-rise, orbit, low-angle-push, crane-up, handheld, chosen by
  shot feeling (army, kingdom, hero, confrontation, climbing, ...).
- **Longer format** — 7–14 shots, 25–60 seconds total, 3–6s per shot
  (4–7s for the last shot), 400ms crossfade, 1500ms song fade-out.
  Still 9:16, song-only, title overlay, export up to 1080×1920.
- **Epic negative prompt** — bans painting/illustration/cartoon/anime,
  CGI game look, plastic skin, extra limbs/fingers, deformed hands,
  merged bodies, duplicate heads, blood/gore.
- **Script-writer hint** — world-building montage structure, physical
  action written into every shot, reusable group reference for
  crowds/armies. Original shot lists only — do not copy another
  creator's reel, shots or frames.

## Files changed (17 files, +535 / −46)

Core logic:
- `backend/src/services/story-generation/genres/cinematic-devotional.ts`
  — the big one: style resolution (`painting` | `photoreal-epic`),
  photoreal style/character/motion prompts, epic shot rules, cameras,
  motion cues, validator, script hint, negative prompts. Style suffixes
  are stripped and rebuilt so painting and photoreal never leak into
  each other.

Pipeline wiring:
- `backend/src/services/google-flow/generation-prompt.service.ts`
  — recognises both devotional variants, style-specific prompts/negatives,
  characters painted into epic shots.
- `backend/src/services/google-flow/flow-scene-video.service.ts`
  — passes template id into motion-prompt generation.
- `backend/src/routes/content.ts`
  — Flow scene-video defaults to 9:16 for `epic-photoreal` too.
- `backend/src/services/story-generation/story-generation.service.ts`
  — photoreal epic story-generation hint, style-aware song-only hint.
- `backend/src/services/story-generation/parser/intelligent-script-parser.ts`
  — template-aware shot prompts and validation on import.
- `backend/src/services/video-assembly/remotion-manifest.adapter.ts`
  — song fade / title defaults for both variants.
- `backend/src/services/production-config/video-production-config.types.ts`
  — `epic-photoreal` added to valid video template ids.
- `backend/package.json` — new test file added to `test:unit`.

Frontend:
- `frontend/src/components/editor/productionOptions.ts`
  — new template option "Photoreal Epic / Mythology", 9:16,
  `cinematic-serif` subtitles, `isDevotionalTemplate()` helper.
- `frontend/src/components/editor/PropertiesInspector.tsx`
- `frontend/src/components/editor/ReelSongTitleSettings.tsx`
- `frontend/src/pages/GoogleFlowPage.tsx`
  — epic mode gets the same devotional behaviour in editor/Flow pages.

Remotion:
- `remotion/src/templates.ts` — `epic-photoreal` template, cinematic
  decor, cinematic-serif subtitles, no cut-out characters, no
  intro/outro cards, tag label `महाकाव्य`.

New files:
- `backend/tests/cinematic-epic-photoreal.test.ts` — tests for style
  resolution, prompts, negatives, motion, validator, pipeline wiring.
- `content/cinematic-devotional-reel/scripts/kishkindha.epic-photoreal.hi.json`
  — ready-to-import original sample: किष्किंधा, Hindi, 9:16, 10 shots,
  ~46.5s, song-only. Reference characters: hanuman, sugriva, angad,
  elder-vanara, vanara-army.
- `content/cinematic-devotional-reel/guide/photoreal-epic.md`
  — step-by-step guide for using the mode.
- `PHOTOREAL_EPIC_README.md` — this file.

## How to use it

1. Start backend + frontend as usual.
2. Create/import a story with template **Photoreal Epic / Mythology**
   (`epic-photoreal`), or import the Kishkindha sample script above.
3. Generate the reference character masters first and approve the good
   ones (this decides consistency across shots).
4. Generate shot images in Google Flow (characters are painted into
   scenes using the references).
5. Animate each scene with Flow image-to-video (scene still = start
   frame, motion prompt is generated for you). Currently scene-by-scene.
6. Add song + title, export 1080×1920.

## Importing ready-made clips and joining them into one video

Use this when clips are generated outside the app (for example, episode
clips made for you with sound) and you want to assemble them in the editor:

1. Name the clip files in episode order: `01-….mp4`, `02-….mp4`, `03-….mp4`
   (MP4, MOV or WebM, up to 200 MB each, up to 50 clips at a time).
2. Open the story in the editor. In the **Scenes** or **Clips** panel, click
   **Import clips (multiple)** and select all the clip files at once.
3. Clips are sorted by file name and assigned in order: clip 1 → scene 1,
   clip 2 → scene 2, and so on. Existing scenes keep their title/text and
   take the clip's duration; if there are more clips than scenes, new
   scenes are created for the extra clips. Upload progress is shown per clip.
4. Preview in the timeline/preview — each scene now plays its clip.
   To replace a clip, import again (it overwrites scene clips in order);
   to remove one, use **Remove** on the clip card in the Clips panel.
5. Sound: in the **Audio & Music** panel, add your song as usual. Clip
   sound is **off by default** (song-only, like devotional reels). Turn on
   **Keep clip sound** there (with its volume slider) to mix the clips' own
   audio — drums, conch, ambience — with the song in preview and export.
6. Export as usual (Remotion or FFmpeg): scenes join in order into one
   video with title, subtitles and song.

## Verification done

- 59 related backend tests pass (new epic tests + existing devotional,
  song-video and production-config tests).
- Backend, frontend and Remotion TypeScript checks pass.
- Frontend production build passes.
- Not yet proven: database-backed import tests (no Postgres in the
  workspace where this was built) and real Google Flow image/video
  quality — that depends on your Flow account, credits and the approved
  character references.

## How to get these changes on your laptop

These commits were made in Muse's workspace, not on GitHub yet
(GitHub was not connected, so the push could not authenticate).

### Option A — GitHub (recommended, once connected)

1. Connect GitHub in Muse (link shared in chat) and select this repo.
2. Ask Muse to push. Then on your laptop:

```bash
git checkout ai_media_studio
git pull origin ai_media_studio
```

### Option B — Git bundle file (works right now, no GitHub needed)

Muse can give you a `.bundle` file containing these commits.
Download it to your laptop, then inside your existing clone:

```bash
git checkout ai_media_studio
git fetch /path/to/ai_media_studio-photoreal-epic.bundle ai_media_studio
git merge FETCH_HEAD
```

If your local branch has no extra commits of your own, this fast-forwards
cleanly. Afterwards you can `git push origin ai_media_studio` yourself
from your laptop, since your laptop is already signed in to GitHub.

### Option C — Patch file

```bash
git checkout ai_media_studio
git am photoreal-epic.patch
```
