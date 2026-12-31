# Photoreal Epic Mode — Changes README

Date: 2026-12-31 (updated same day)
Branch: `ai_media_studio`
Base commit: `463b162`

## Changelog

- `2895615` — **Photoreal epic mode** (`epic-photoreal` template) +
  Kishkindha sample script + guide + this README (18 files).
- `d2f6307` — **Editor multi-clip import**: import multiple external
  video clips at once, assign them to scenes in filename order, and
  **Keep clip sound** option so clip audio (drums, conch, ambience) can
  mix under the song in export (17 files).
- This update — README refreshed to match the pushed state, the
  partnership workflow, and monetisation notes below.

Both commits are **pushed to GitHub** on `ai_media_studio`. On your laptop:

```bash
git checkout ai_media_studio
git pull origin ai_media_studio
```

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
  9:16, Hindi narration + subtitles over our own epic theme (see series
  rules below), title overlay, export up to 1080×1920.
- **Epic negative prompt** — bans painting/illustration/cartoon/anime,
  CGI game look, plastic skin, extra limbs/fingers, deformed hands,
  merged bodies, duplicate heads, blood/gore.
- **Script-writer hint** — world-building montage structure, physical
  action written into every shot, reusable group reference for
  crowds/armies. Original shot lists only — do not copy another
  creator's reel, shots or frames.

## Series rules — auto-applied when you choose Photoreal Epic

Choosing the **Photoreal Epic / Mythology** template/topic automatically
applies our Ramayana series rules. They live in code as
`EPIC_SERIES_RULES` (`EPIC_SONG_RULES` + `EPIC_VIDEO_RULES`, helper
`seriesRulesFor()`) in
`backend/src/services/story-generation/genres/cinematic-devotional.ts` —
the single source of truth. Script generation follows them, the
validator warns if an epic shot has no Hindi narration, and the editor
shows the checklist in the song/title settings when this template is
selected. The painting `devotional` mode is unchanged (song-only).

**Song rules — our own epic theme**

- Our own original epic theme only: war drums, conch blast on the hook,
  deep male chorus chanting our original "जय श्री राम / वीर हनुमान" lines.
- Same loopable motif every episode and teaser, so our audio becomes
  the recognisable series sound others can reuse.
- Big drop on the army roar / hero landing; Hindi narration clear
  above the music.
- Traditional public-domain words (Hanuman Chalisa chaupai, Mangal
  Bhavan) only in our own tune/arrangement, recorded by us.
- Never label recordings, film songs, DJ remixes or another
  creator's audio.

**Video rules**

- Character consistency: same locked look (face, fur, costume,
  ornaments, tail) in every shot and episode via `referenceCharacters`.
- Every Vanara fully Vanara: fur-covered face/body, muzzle, long
  tail — never human-like.
- Hindi narration (deep, calm voice) + Hindi subtitles + episode title.
- Hook shot in the first 2 seconds: leap, hero landing or army roar.
- Trending epic patterns in our own shots: misty mountains/waterfalls,
  gold jewellery, red/saffron dhoti, army scale, teal-amber grade.
- Original shot lists only; never copy another creator's reel.
- Frame-check start/middle/end of every clip before delivery.
- AI label on upload; episode title/caption/hashtag pattern and a
  next-episode teaser mention.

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

## Episode workflow (how we make videos together)

1. **Script** — original episode shot list (e.g. Kishkindha 10 shots,
   Setu Bandhan next). Never copy another creator's reel, shots or frames.
2. **Clips** — each shot generated as a numbered clip with sound
   (`01-….mp4` … `10-….mp4`), consistent characters across shots.
   Clips can come from Google Flow in the app, or be generated outside
   and imported (see "Importing ready-made clips" above).
3. **Assemble** — import clips into the editor, add song + title +
   subtitles, turn on **Keep clip sound** if the clip audio should mix in.
4. **Export** one 1080×1920 video and upload with the platform's
   **AI label** turned on.
5. **Iterate** — check viewer response, improve the next episode.

## Monetisation notes

- AI content can monetise if it is **original**; mass-produced,
  repetitive template-like content cannot.
- Turn on the **AI label** (YouTube "AI use" / Instagram AI label) for
  realistic AI video — the label itself does not hurt earnings, hiding
  it can.
- **Music is the biggest risk**: use your own, AI-generated, or properly
  licensed music. A copyrighted song can get the video claimed/blocked.
- Ramayana stories are public domain; our shot lists and visuals are
  original. No platform guarantees views or approval.

## Verification done

- Photoreal epic: 59 related backend tests pass; backend, frontend and
  Remotion TypeScript checks pass; frontend production build passes.
- Clip import: 10 new tests pass (format detection, assignment order,
  scene creation, manifest clip sound); related suites pass; a real
  FFmpeg render with clip sound was verified (audio present).
- Not yet proven end-to-end: database-backed import and a live
  browser session on your laptop, and real Google Flow image/video
  quality on your Flow account. First run on your laptop is the real
  test — report anything that misbehaves.

## How to get these changes on your laptop

Everything above is pushed to GitHub on `ai_media_studio`:

```bash
git checkout ai_media_studio
git pull origin ai_media_studio
```
