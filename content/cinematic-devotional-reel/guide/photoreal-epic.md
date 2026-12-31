# Photoreal Epic mode (`epic-photoreal`)

The live-action VFX sibling of the Cinematic Devotional Reel. Same pipeline
(reference characters → Google Flow images → Flow image-to-video → song +
title export at 1080×1920), different look and motion.

| | `devotional` | `epic-photoreal` |
|---|---|---|
| Look | Classical Indian devotional painting, saffron/deep blue | Photoreal live-action epic, real fur/skin/stone, teal-amber grade |
| Format | 7–10 shots, 25–35 s | 7–14 shots, 25–60 s |
| Shot length | 3–4 s (last 4–5 s) | 3–6 s (last 4–7 s) |
| Motion | Slow, gentle (mist, glow, zoom) | Physical action (climb, leap, march, roar) + tracking/aerial cameras |
| Negative prompt | Bans photo-realistic renders | Bans painting/cartoon/CGI looks and anatomy failures |

## How to use it

1. Pick **Photoreal Epic / Mythology** as the video type, or import a script
   with `"templateId": "epic-photoreal"` — see
   `../scripts/kishkindha.epic-photoreal.hi.json` for a complete example.
2. Declare each character once in `referenceCharacters` with a precise
   photoreal `look` (species anatomy, face, fur/skin, costume, tail).
   Generate and approve the master reference before making shots — every
   shot locks to it.
3. Write each shot's background prompt as **[subject + physical action],
   [setting], [light + weather], [scale], [motion cue]**. The studio adds
   the character lock, photoreal style suffix, 9:16 format and safe zones.
4. Generate the shot images in Google Flow, then use **Generate video
   (Flow)** on each scene: the still becomes the start frame and the motion
   prompt is built from the action in the prompt plus the shot's camera.
5. Add the song and title in the reel settings and export 1080×1920.

## Cameras

`aerial`, `drone-rise`, `tracking`, `low-angle-push`, `push-in`, `orbit`,
`pull-back`, `crane-up`, `handheld` — plus the painting mode's zoom/pan/tilt
moves. Vary the camera between consecutive shots.

## Rules

Same content rules as the devotional genre: traditional version of the
story, no blood/gore, deities calm and dignified, no sectarian or political
claims, and every shot list original — never copy another creator's reel,
shots or frames.
