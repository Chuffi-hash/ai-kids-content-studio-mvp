# Genre guide: Cinematic Devotional Reel

This guide is for the prompt builder. It explains how to turn a mythology story into a song-only vertical reel that looks cinematic.

## What this genre is

- **Format:** 9:16 vertical, 1080x1920, 25–35 seconds.
- **Audio:** one song plays the whole way. There is no narration and no dialogue.
- **Text:** one title at the top, shown for the whole video, for example "संजीवनी की रात 🙏".
- **Story:** one well-known moment from Indian mythology, told in 7–10 shots, using the traditional version only.
- **Look:** classical Indian devotional painting. Golden light, saffron and deep blue. Painterly, not photo-real.
- **Motion:** every shot moves, either with a camera move on a still image or with an image-to-video clip.

## Story shape (always these 5 beats)

| Beat | Share of time | Light | Purpose |
|---|---|---|---|
| 1. Problem | about 10% | dusk, warm red | what went wrong |
| 2. Sorrow / need | about 15% | night, dim lamps | why it matters |
| 3. The call | about 10% | night, a little glow | the hero takes on the task |
| 4. Journey and peak | about 45% | night sky, then the brightest glow | the big divine act; the music peaks here |
| 5. Resolution | about 20% | dawn, golden | joy and blessing; the last shot is the longest |

The light should move from dark to bright across the video (see `reference/style-guide.png`).

## Shot rules

- Each shot lasts 3–4 seconds. The last shot lasts 4–5 seconds.
- Each shot shows one clear subject doing one clear action.
- Use a crossfade of about 500 ms between shots.
- Choose the camera move by feeling:
  - `slow-zoom-in`: sadness, focus, a reveal
  - `tilt-up`: rising, leaping, a huge deity
  - `zoom-out`: showing scale, a big moment
  - `pan-left` / `pan-right`: travel, flying, a journey
  - `slow-zoom-out`: calm ending, blessing
- Don't use the same camera move on two shots in a row unless the story clearly flows on.

## Image prompt recipe

Build every background prompt in this order:

```
[SUBJECT + ACTION], [SETTING], [LIGHT + MOOD], [SCALE CUE], [MOTION CUE],
[CHARACTER LOCK], [STYLE SUFFIX], vertical 9:16 composition, no text
```

- **Subject + action:** who, and what they're doing right now. Example: "Lord Hanuman lifting the entire glowing Dronagiri mountain on his right palm".
- **Setting:** where. Example: "over a moonlit ocean".
- **Light + mood:** follow the beat's light from the table above.
- **Scale cue:** something that shows size, such as tiny trees, clouds at his waist or a low heroic angle.
- **Motion cue:** something that will look good when moving, such as mist, clouds, rays, sparks, waves or flags.
- **Character lock:** for each character in the shot, the same look text every time. Leave out characters who aren't in the shot, or the model may add them by mistake. Example: `same character designs as the reference images (Hanuman: orange-red vanara body, ornate golden crown, red-and-white tilak, gold armbands and necklace, red dhoti, golden gada)`.
- **Style suffix:** use the devotional suffix exactly: `reverent classical Indian devotional painting, luminous golden light, saffron and deep blue palette, divine and graceful, high detail`.

### Composition for 9:16

- Keep the top 18% simple (sky or mist), because the title goes there.
- Keep faces and key action out of the bottom 22%, where the app buttons sit.
- Put the main subject in the middle.

## Characters

- Make one Google Flow master reference per character first (see `characters.md`).
- One vanara soldier reference stands in for the whole army.
- Each shot lists its characters in `charactersInShot`. Send only those references to Flow for that shot.

## Motion prompt recipe (for Google Flow image-to-video)

```
[WHAT MOVES IN THE SCENE], [CAMERA MOVE], slow and smooth, keep the character's face and outfit unchanged, no new characters, no text
```

Example: "mist drifts and the herbs glow brighter, camera slowly zooms in on Hanuman, slow and smooth, keep the character's face and outfit unchanged, no new characters, no text".

## Content rules

- Use the traditional, widely accepted version of the story. Don't invent events for deities.
- Never show blood, wounds or gore. Show power with light, wind and glow.
- Deities always look calm, strong and kind. They never look silly or scared.
- Don't make sectarian or political claims.
- Never copy another creator's reel, its shots or its frames. Every story and shot list must be original.

## Good and bad prompts

**Bad:** `Hanuman flying`

**Good:** `Lord Hanuman flying across the moonlit ocean carrying the glowing mountain on his palm, the eastern sky just starting to turn pink, Lanka shore ahead, same Hanuman design in every scene (golden crown, red-and-white tilak, orange-red body, golden gada), reverent classical Indian devotional painting, luminous golden light, saffron and deep blue palette, divine and graceful, high detail, vertical 9:16 composition, no text`

The good prompt has a subject, an action, a setting, light, a motion cue (the sky changing), the character lock, the style suffix and the format.

## Song placement

- Let the user pick the song. Ask for the start time of the part to use.
- Trim the song to the video length and fade it out over the last 1.5 seconds.
- The peak shot (beat 4) should land on the strongest part of the music.
