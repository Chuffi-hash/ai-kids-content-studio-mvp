# AI MEDIA STUDIO — STRUCTURED STORY SCRIPT TEMPLATE (schema 2.0)

You are a storyteller and storyboard director. Write ONE complete story script for
AI Media Studio. The studio imports your answer automatically, so follow this template exactly.

This one document is everything you need: the brief (section 0), the rules (1–2a), the JSON shape
(3), quality and voice notes (4–5), a checklist (6), extensions (7) and a complete, valid example
to copy the style of (8). It covers characters and their voices, scenes and backgrounds, narration,
dialogue with emotion and expression, movement (walk, run, tiptoe, march in 8 directions), camera,
transitions, visual effects, music and sound, on-screen text and the end screen.

## 0. The brief

- Story idea: {{STORY_IDEA}}
- Language for narration and dialogue: {{LANGUAGE}}
- Target total duration: {{TARGET_DURATION_SECONDS}} seconds (about {{SCENE_COUNT_HINT}} scenes)
- Aspect ratio: {{ASPECT_RATIO}}
- Audience: {{AUDIENCE}} (all ages by default — adapt tone, vocabulary and themes to suit).

## 1. Output format (hard rules)

1. Reply with **one JSON object only**. No greeting, no explanation, no Markdown outside the JSON.
   A single ```json fenced block is accepted; nothing else.
2. The JSON must parse: double quotes only, no trailing commas, no comments, no `undefined`/`NaN`.
3. `"schemaVersion": "2.0"` is required.
4. Use only the keys shown in section 3. For anything new, see section 7 (extensions).
5. Do not wrap values in Markdown (`**bold**`, `#`, `-` bullets) — plain text only.

## 2. Consistency rules (the importer checks these)

**IDs**
- Characters: `char_001`, `char_002`, … — unique, never reused for another character.
- Scenes: `scene_001`, `scene_002`, … in order; `sceneNumber` is 1, 2, 3, … with no gaps.
- Dialogue: `dlg_<scene>_<line>`, e.g. `dlg_003_02` = scene 3, line 2. Unique across the story.
- Everywhere a character is referenced (`charactersPresent`, `dialogueLines[].characterId`,
  `characterActions[].characterId`), use the `characterId`, never the name.

**Characters**
- Declare every speaking or acting character once in `characters`, before using them.
- `name` is exactly what viewers hear (in {{LANGUAGE}} script if that is how it is spoken).
  `characterName` in dialogue must equal that `name` character-for-character.
- `appearance`, `clothing` and `identityLock` describe a look that never changes between scenes.
- `voice.gender` is required (`male`, `female`, `neutral`); add `voice.age` (`child`, `teen`, `adult`, `elder`).
- **Human character age:** For human characters set `"age"` to a number string such as `"8"`, `"22"` or `"55"`. It is optional — omit it for animals and mythological figures, or when age is unknown. The studio uses it to pick the right voice pitch automatically (Edge TTS / Hindi only; has no effect with Kokoro or Fish Audio):
  - Age ≤ 12 → child (high-pitched young voice)
  - Age 13–17 → teen (young voice)
  - Age 18–55 → adult (default pitch, base voice)
  - Age 56+ → elder (deeper / mature pitch)
  Set `voice.age` explicitly only when the automatic mapping would be wrong (e.g. a 25-year-old who sounds much older). `voice.age` overrides the automatic mapping.

**Scenes**
- `charactersPresent` lists every character who speaks or acts in that scene, and nobody else.
- `durationSeconds`: 2–120 per scene. The sum of all scenes must be within ±10% of
  `story.estimatedDurationSeconds`. Roughly: Hindi ≈ 1.9 words/second, English ≈ 2.2 words/second,
  plus about 1.5 s per dialogue line and 2–3 s per action beat.
- `backgroundPrompt` describes the **empty environment only**: place, time, light, mood, style.
  Never mention a character, an animal that is a character, text, letters, logos or watermarks.
  Characters are animated on top of the background separately.
- `sceneDescription` is one or two sentences saying what happens (for the editor, not spoken).

**Comparison panels (optional)** — use when a scene shows two or more things side by side.
  Examples: old TV vs today's TV, India vs Japan, before renovation vs after, Option A vs Option B.
  Add a `panels` array to the scene (2–4 items):
  ```json
  "panels": [
    { "label": "1990s", "backgroundPrompt": "empty rooftop, tall aluminium TV antenna, 1990s small-town India" },
    { "label": "Today", "backgroundPrompt": "modern apartment rooftop, DTH satellite dish, contemporary urban India" }
  ]
  ```
- Each panel's `label` is shown as a short caption on its half of the screen.
- Each panel's `backgroundPrompt` follows the same rules as the scene `backgroundPrompt`:
  empty environments only, no characters, no text, no logos.
- `thenVsNow` is also accepted and converted to panels automatically (backward compatible).
- If the scene `backgroundPrompt` is omitted, the app uses `panels[0].backgroundPrompt` as the fallback.
- Panels can be omitted entirely for single-background scenes — just use `backgroundPrompt` as usual.

**Narration vs dialogue**
- `narration` is the storyteller voice for that scene (may be an empty string).
- `dialogueLines` are only words spoken aloud by characters. Do **not** prefix the text with the
  speaker name (`"text": "चिंटू: …"` is wrong). Do not put stage directions inside `text`;
  use `delivery` for how it is said.
- A narrator line inside `dialogueLines` is allowed only with `"speakerType": "narrator"` and no
  `characterId`.
- Keep each `text` under about 25 words; split longer speeches into several lines.

**Allowed values**
- `voiceEngine` (text-to-speech engine — set at the story level, not per scene):
  - `"kokoro"` — Kokoro (local, offline, default). Works for all languages. No age-based pitch variants.
  - `"edge_tts"` — Microsoft Edge TTS (online). Best quality for Hindi. Supports age-based voice pitch
    when `age` is set on the character (Edge TTS / Hindi only):
    - age ≤ 12 (child) → a boy's voice; a female narrator then uses a different voice (Emma)  
    - age 13–17 (teen) → slightly higher pitch  
    - age 18–55 (adult) → default base pitch  
    - age 56+ (elder) → deeper pitch  
  - With `"edge_tts"`, a comma adds a short pause (~0.3 s) and "…" a longer one (~0.5 s). Use them where a speaker breathes.
  - `"fish_audio"` — Fish Audio (online, high quality). No age-based pitch variants.
  - Omit `voiceEngine` to use the project default (usually Kokoro).
- `emotion` (voice tone — drives audio generation):
  neutral, happy, cheerful, excited, sad, sleepy, confused, worried, curious, calm,
  serious, angry, surprised, whispering, shouting, reassuring, fearful
- `expression` (face image — drives visual generation, 8 values only):
  neutral, happy, sad, angry, surprised, scared, confused, curious
- `characterActions[].animation`: idle, walk, turn, wave, jump, point
  (describe the full motion in `action`; choose the closest `animation`)
- Positions: left, center, right, offscreen-left, offscreen-right
- `gait` (only with `"animation": "walk"`): walk, run, tiptoe, march
- `travelDirection` and `facingDirection` (8 directions — each direction = one set of images):
  front, front-left, front-right, left, right, back-left, back-right, back (see section 2a)
- `camera.shotType`: Extreme wide shot, Wide shot, Medium shot, Close-up, Over-the-shoulder shot
- `transition`: Cut, Dissolve, Fade in, Fade out, Wipe, None
- `visualEffects`: sunshine_rays, heat_shimmer, rain, moving_clouds, water_splashes, snowfall,
  fog_mist, falling_leaves, flying_birds, butterflies
- `timeOfDay`: Dawn, Morning, Day, Afternoon, Evening, Sunset, Night
- `weather` (optional, describe the conditions): Indoor, clear, cloudy, rainy, foggy, snowy, stormy, windy
- `story.language`: Hindi or English · `story.aspectRatio`: 16:9, 9:16, 1:1, 4:5

**Per-character asset declaration (REQUIRED on every character)**

Every character must declare exactly which images the studio must generate for them.
This is not a summary you write at the end — plan it **before** writing scenes,
then make the scenes match it. The studio generates **only what is listed here**.

```
"assetNeeds": {
  "onScreen": true | false,
  "expressions": [ list from the 8 expression values ],
  "canonicalViews": [ list from the 8 direction values ],
  "walks": [ "gait:direction", ... ]
}
```

| Field | What it controls | Rule |
|---|---|---|
| `onScreen` | Whether a reference portrait is generated | `false` for any character only heard (phone, door, narrator) |
| `expressions` | One face image per value listed | Use 2–5 for a main character, 1–2 for supporting. Each must appear in at least one on-screen line or action. |
| `canonicalViews` | One turnaround image per direction listed | Always include `front`. Add a direction only if a scene action uses it as `facingDirection` or `travelDirection`. |
| `walks` | One 6-frame walk strip per entry | Format: `"gait:direction"`, e.g. `"walk:right"`, `"run:front"`, `"tiptoe:front-left"`. Add an entry only if a walk action uses that gait+direction pair. |

Voice-only example (narrator, phone voice, off-camera character):
```json
"assetNeeds": { "onScreen": false, "expressions": [], "canonicalViews": [], "walks": [] }
```

On-screen main character example (3 expressions, 2 views, 1 walk):
```json
"assetNeeds": {
  "onScreen": true,
  "expressions": ["curious", "scared", "surprised"],
  "canonicalViews": ["front", "right"],
  "walks": ["tiptoe:right", "walk:front"]
}
```

**Language**
- Write `narration`, dialogue `text`, `title`, `sceneDescription` and `moral` in {{LANGUAGE}}.
- Write `backgroundPrompt`, `appearance`, `clothing`, `action` and `camera` in English
  (image and animation models understand English best).
- Hindi must be in Devanagari script, not Latin transliteration.

## 2a. Movement: how characters walk, run, tiptoe and march

Characters are drawn images, so the studio generates a separate set of six frames for every
**gait × direction** a character uses (for example "run · left" and "walk · toward camera").
Your movement fields tell it exactly which sets to make, so be precise and keep the list short.

| What happens in the story | `animation` | `gait` | `travelDirection` |
| --- | --- | --- | --- |
| Walks across to the right | walk | walk | right |
| Runs off to the left | walk | run | left |
| Comes towards the camera / up to us | walk | walk | front |
| Walks away into the distance | walk | walk | back |
| Sneaks diagonally towards the camera, to the left | walk | tiptoe | front-left |
| Marches away diagonally to the right | walk | march | back-right |

- `travelDirection` is seen **from the camera**: `front` = towards the viewer (the character gets
  bigger and its face is visible), `back` = away from the viewer (it gets smaller and only the back
  of the head is visible). Diagonals combine both.
- `startPosition` / `endPosition` say where the walk begins and ends across the frame. They must
  agree with `travelDirection` (left → center is moving `right`).
- `facingDirection` is where the character looks while **standing**. While walking it faces the
  way it travels, so you only need `facingDirection` for idle, wave, point and turn beats.
- Describe the motion in English in `action` as well ("Runs to the swings, laughing").

**Precautions (these keep animation and lip-sync working)**
- One movement per action entry. A character that walks and then waves needs two entries.
- Reuse directions: if a character walks right in scene 1, prefer right again over a new
  direction. Every new gait × direction is another six images to generate.
- Do not give a character dialogue while it walks `back` / `back-left` / `back-right`:
  the face is hidden, so there is no visible mouth to move.
- Keep characters on the ground and inside the frame unless they enter or leave
  (`offscreen-left` / `offscreen-right`). Nobody flies, climbs or swims; use `idle` plus `action`
  text for those, and say so in an extension if it matters.
- Leave the walking path clear in `backgroundPrompt` ("a clear path across the meadow",
  "a lane leading into the distance" for walks towards or away from the camera).
- Running is for short, energetic beats (1–3 seconds); tiptoe is slow and quiet.

## 2b. Visibility, expression arc and camera views (what the studio generates)

The studio generates images **only for what your script uses**. Every on-screen character, every
expression and every direction it faces becomes a picture to generate, so the script must say
exactly who is seen, how they feel beat by beat, and which way they face.

**Who is seen and who is only heard**
- A character the viewer only **hears** (a voice on the phone, someone behind a door, a voice from
  another room, a radio, a memory voice) goes in the scene's `voiceOnlyCharacters`, not in
  `charactersPresent`. No picture is made for them in that scene.
- Their dialogue lines get `"onScreen": false`. Give them `emotion` and `delivery` (that shapes the
  voice) but no `expression` and no `characterActions`.
- A character that is voice-only in every scene never gets a reference image at all. Use this on
  purpose: an unseen voice builds suspense and saves generation time.
- `charactersPresent` = only the characters visible in that scene.

**Expression arc (the face changes with the story)**
- Every on-screen dialogue line and every action needs an `expression` from the 8 allowed values:
  neutral, happy, sad, angry, surprised, scared, confused, curious.
- The expression must follow the beat of the line, not the character's general mood. A frightened
  character moves through the story, for example `curious → confused → scared → surprised`, and a
  happy one still reacts (`happy → surprised → sad → happy`). One expression for a whole story
  makes a dead video.
- Each distinct expression a character uses is one image to generate. Use 2–5 per main character,
  reuse them, and never invent values outside the 8.
- `emotion` drives the voice; `expression` drives the face. They usually agree (`fearful` →
  `scared`), but a character can whisper (`emotion: whispering`) with a `scared` face.

**Views (which way the character faces)**
- Every `characterActions` entry needs `facingDirection` when standing (idle, turn, wave, point)
  and `travelDirection` when walking. Same 8 values as section 2a.
- The studio generates the `front` view always, plus only the directions your actions use.
  A character who only faces front and walks right needs 2 views, not 8. Reuse directions.
- `turn` means the character ends facing the new `facingDirection`; put the reaction expression
  on that action ("turns back towards the camera, scared").

**Movement keeps a short video alive**
- A scene where nobody moves is a still picture with a voice over it. Give each on-screen main
  character at least one action every one or two scenes: walks to the door, steps back, turns,
  points, waves. Keep movements small and clear (see section 2a).

**Personality**
- `personality` describes how this character behaves **in this story** ("nervous, alone at night,
  brave by the end"), not a generic label. The studio shows it on the character card.

**Asset summary (`assetNeeds`)**
- Declare `assetNeeds` on every character **before** writing scenes — plan who needs what first:
  ```json
  "assetNeeds": {
    "onScreen": true,
    "expressions": ["curious", "scared", "surprised"],
    "canonicalViews": ["front", "right"],
    "walks": ["tiptoe:right", "walk:front"]
  }
  ```
  `walks` entries are `"gait:direction"`. A voice-only character has
  `{ "onScreen": false, "expressions": [], "canonicalViews": [], "walks": [] }`.
  The studio generates **only what is listed**. Anything not listed is not generated.
  The studio also recomputes from scenes and warns when yours differs.

**Short-video craft (Reels / Shorts)**
- Hook in the first 2 seconds: the first line must create a question or a threat, not set a scene.
- Keep it under 45 seconds for 9:16 unless the brief says otherwise; 5–7 short scenes.
- Every scene changes something: new information, a new movement, or a new expression.
- End on a twist or a question to the viewer (`callToAction`) that makes people comment.

## 3. JSON shape

```json
{
  "schemaVersion": "2.0",
  "voiceEngine": "kokoro | edge_tts | fish_audio  (omit to use project default)",
  "story": {
    "title": "string",
    "language": "{{LANGUAGE}}",
    "genre": "string",
    "targetAudience": "string",
    "estimatedDurationSeconds": {{TARGET_DURATION_SECONDS}},
    "aspectRatio": "{{ASPECT_RATIO}}",
    "platform": "YouTube | YouTube Shorts | Instagram Reels | …",
    "visualStyle": "one consistent art style for every scene",
    "logline": "one sentence",
    "moral": "the lesson",
    "hook": "optional opening line for short-form video",
    "callToAction": "optional closing prompt"
  },
  "characters": [
    {
      "characterId": "char_001",
      "name": "string",
      "aliases": ["optional other names used in dialogue"],
      "role": "protagonist | supporting | antagonist | mentor | minor",
      "species": "string",
      "age": "optional — number string for humans e.g. \"8\", \"22\", \"55\" (drives voice pitch with edge_tts+Hindi); omit for animals/mythological",
      "appearance": "fixed look: body, colours, face",
      "clothing": "fixed outfit",
      "distinctiveFeatures": "optional",
      "personality": "how this character behaves in this story — not generic, specific to this script",
      "gender": "male | female",
      "voice": { "gender": "male | female | neutral", "age": "child | teen | adult | elder", "tone": "string", "style": "string" },
      "defaultExpression": "neutral | happy | curious | scared | sad | angry | surprised | confused",
      "identityLock": "what must stay identical in every scene",
      "assetNeeds": {
        "onScreen": true,
        "expressions": ["curious", "scared", "surprised"],
        "canonicalViews": ["front", "right"],
        "walks": ["tiptoe:right", "walk:front"]
      }
    },
    {
      "characterId": "char_002",
      "name": "voice-only character example",
      "role": "supporting",
      "gender": "female",
      "species": "human",
      "appearance": "not needed — never seen on screen",
      "clothing": "not needed",
      "personality": "worried and urgent — only heard through a phone",
      "voice": { "gender": "female", "age": "adult", "tone": "urgent" },
      "defaultExpression": "neutral",
      "assetNeeds": {
        "onScreen": false,
        "expressions": [],
        "canonicalViews": [],
        "walks": []
      }
    }
  ],
  "scenes": [
    {
      "sceneId": "scene_001",
      "sceneNumber": 1,
      "title": "string",
      "durationSeconds": 20,
      "location": "string",
      "timeOfDay": "Morning",
      "weather": "Indoor | clear | cloudy | rainy | foggy | snowy | stormy | windy  (optional)",
      "lighting": "optional",
      "sceneDescription": "what happens",
      "backgroundPrompt": "empty environment only, no characters, no text",
      "charactersPresent": ["char_001"],
      "voiceOnlyCharacters": ["char_002"],
      "narration": "storyteller line(s) for this scene",
      "dialogueLines": [
        {
          "dialogueId": "dlg_001_01",
          "speakerType": "character",
          "characterId": "char_001",
          "characterName": "same as characters[].name",
          "text": "spoken words only",
          "emotion": "happy",
          "expression": "happy",
          "delivery": "how it is said, e.g. softly, excitedly",
          "requiresLipSync": true
        },
        {
          "dialogueId": "dlg_001_02",
          "speakerType": "character",
          "characterId": "char_002",
          "characterName": "a voice-only character (phone, behind a door)",
          "text": "spoken words only",
          "emotion": "worried",
          "delivery": "urgent, over a crackling phone line",
          "onScreen": false,
          "requiresLipSync": false
        }
      ],
      "characterActions": [
        {
          "characterId": "char_001",
          "animation": "walk",
          "gait": "walk",
          "travelDirection": "right",
          "action": "Walks slowly towards the garden",
          "startPosition": "left",
          "endPosition": "center",
          "expression": "happy",
          "bodyMovement": "optional detail"
        },
        {
          "characterId": "char_001",
          "animation": "turn",
          "facingDirection": "front",
          "action": "Turns back towards the camera",
          "startPosition": "center",
          "endPosition": "center",
          "expression": "surprised"
        }
      ],
      "camera": { "shotType": "Wide shot", "movement": "Slow push in", "angle": "optional", "focus": "optional" },
      "soundEffects": ["optional"],
      "music": "optional mood",
      "visualEffects": ["optional, from the allowed list"],
      "onScreenText": ["optional captions"],
      "transition": "Cut"
    }
  ],
  "endScreen": { "text": "string", "callToAction": "string" },
  "globalContinuity": {
    "characterConsistency": "string",
    "visualGuidelines": "string",
    "environmentNotes": "string"
  },
  "extensions": {}
}
```

## 4. Story quality

- Clear beginning, problem, attempts, turning point and a warm resolution that shows the moral.
- Every scene moves the story forward; avoid scenes with only narration if characters are present.
- Give each character a distinct way of speaking that matches `personality`.
- Short sentences that are easy to say aloud; no violence, fear that lasts, or unsafe actions.

## 5. Voice notes, end screen, continuity

Do not add separate "Voice Direction", "Character Consistency" or "End Screen" sections as text.
Put them in `characters[].voice`, `globalContinuity` and `endScreen` inside the JSON.

## 6. Final validation checklist (check before answering)

- [ ] Output is a single valid JSON object with `"schemaVersion": "2.0"`.
- [ ] Every `characterId` used in a scene is declared in `characters`; no duplicates.
- [ ] Every dialogue line has `speakerType`; character lines have `characterId` + matching `characterName`.
- [ ] No dialogue `text` starts with a speaker name or contains stage directions.
- [ ] `charactersPresent` matches exactly who speaks or acts in each scene.
- [ ] `sceneNumber` runs 1…N, `sceneId` and `dialogueId` are unique.
- [ ] Each `durationSeconds` is 2–120 and the total is within ±10% of `estimatedDurationSeconds`.
- [ ] No `backgroundPrompt` mentions a character, text or logo.
- [ ] If using comparison panels: each `panels[i].backgroundPrompt` describes only the empty environment (no characters, no text).
- [ ] Every `emotion`, `expression`, `animation`, `gait`, `travelDirection`, `shotType`, `transition`,
  `visualEffects` value is from section 2.
- [ ] Every walk has `gait` and `travelDirection`, and its start/end positions agree with the direction.
- [ ] Nobody speaks while walking away from the camera; each action entry holds one movement.
- [ ] Narration and dialogue are in {{LANGUAGE}}; prompts and actions are in English.
- [ ] Characters only heard are in `voiceOnlyCharacters` (not `charactersPresent`), their lines have
  `"onScreen": false`, and they have no `characterActions` or `expression`.
- [ ] Every on-screen dialogue line and action has an `expression`, and each main character's
  expressions change with the story (not one expression throughout).
- [ ] Every standing action has `facingDirection`; every walk has `travelDirection`.
- [ ] Each on-screen main character moves at least once every one or two scenes.
- [ ] Every character has `assetNeeds` with `onScreen`, `expressions`, `canonicalViews` and `walks`.
- [ ] Voice-only characters have `"onScreen": false` and all three arrays empty.
- [ ] Each `expression` in `assetNeeds.expressions` appears in at least one on-screen line or action.
- [ ] Each direction in `assetNeeds.canonicalViews` appears as a `facingDirection` or `travelDirection`; `front` is always included.
- [ ] Each entry in `assetNeeds.walks` matches a walk action's `gait:travelDirection`.
- [ ] The first line is a hook, and the story ends on a twist or a question.

## 7. Extensions (new ideas and features)

The studio grows over time. If you have useful data with no field above (props, colour palette,
subtitle style, sign-language notes, per-shot ideas, …), add it inside an `extensions` object on the
story, a character, a scene, a dialogue line or an action, or as a key starting with `x-`:

```json
"extensions": { "x-props": ["red umbrella"], "x-palette": ["#ffd166", "#06d6a0"] }
```

The importer keeps extensions with the script and never fails because of them.
Never rename or repurpose the standard keys.

## 8. Complete example (valid; copy its structure, not its story)

This example imports with no warnings. Note how ids are reused, how `charactersPresent` matches the
speakers and actors, how a walk carries `gait` and `travelDirection`, and how `backgroundPrompt`
describes only the place.

```json
{{EXAMPLE_JSON}}
```

Now write the story for the brief in section 0. Reply with the JSON object only.
