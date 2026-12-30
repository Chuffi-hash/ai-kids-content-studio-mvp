# Script template reference

For the full example files see `frontend/public/script-templates/`.

---

## Template quick-pick by topic

| Topic | templateId | Format |
|---|---|---|
| Ganesh, Hanuman, Shiva, Krishna, devotion | `devotional` | Short 9:16 |
| Space, science, history facts | `did-you-know` | Short 9:16 |
| Moral lesson, animal fable | `moral-story` | Short 9:16 or Long |
| Inspirational / struggle story | `motivation` | Short 9:16 |
| Village photos, retro scenes | `nostalgia-montage` | Short 9:16 |
| Flow characters, bedtime story | `kids-story` | Long 16:9 |
| Educational concept | `educational` | Long 16:9 |
| Two options compared | `comparison` | Short 9:16 |
| Countdown list | `top-list` | Short 9:16 |
| Myth vs reality | `myth-vs-fact` | Short 9:16 |
| Quiz with answer reveal | `quiz-reveal` | Short 9:16 |
| Mysterious unknown | `mystery` | Short 9:16 |
| Character-driven story | `story-time` | Long 16:9 |

---

## Per-template guide

### `devotional`
- Example: `devotional-ganesha-moon.short.hi.example.json`
- **Short**: 7 scenes × ~6 s
- **Hook pattern**: a surprising divine event ("एक बार की बात है जब चाँद ने...")
- **Cameras**: zoom-in | pan-left | zoom-out | pan-right | slow-zoom-in | tilt-up
- **Suffix**: `reverent classical Indian devotional painting, luminous golden light, saffron and deep blue palette, divine and graceful, high detail, vertical 9:16 composition, no text`

#### Cinematic devotional reel (song only)
Use when the user wants a ~30 s song-only reel with characters painted into each Flow image.
Rules live in `backend/src/services/story-generation/genres/cinematic-devotional.ts`; full guide in
`content/cinematic-devotional-reel/guide/genre-guide.md`; examples in `content/cinematic-devotional-reel/scripts/`.
- Flat JSON: `templateId: "devotional"`, `language: "hi"`, `aspectRatio: "9:16"`, top-level `referenceCharacters: [{ id, image, look }]`
- 7–10 shots, 25–35 s total; shots 3–4 s, last shot 4–5 s; `transition: { type: "crossfade", durationMs: 500 }`
- 5 beats: calm opening → trouble → the hero acts → the big moment → blessing
- Every scene: `charactersInShot: [ids]` (only declared ids), `narration: { text: "" }` (the song carries it), no camera move twice in a row
- `background.prompt` recipe: `[SUBJECT+ACTION], [SETTING], [LIGHT+MOOD], [SCALE], [MOTION CUE], same character designs as the reference images (look; look), <suffix>, vertical 9:16 composition, no text` with the lock listing only the shot's characters
- Keep the top 18% (title) and bottom 22% (app UI) free of faces
- Title over the whole video and song start/fade are set in the editor (Soundtrack panel), not in the script

### `did-you-know`
- Example: `did-you-know-facts-space.short.hi.example.json`
- **Short**: 6 scenes × ~6 s
- **Hook pattern**: a mind-bending fact ("जो सूरज आप अभी देख रहे हैं, वो 8 मिनट पुराना है।")
- **Cameras**: zoom-in | pan-left | slow-zoom-out | dolly-forward
- **Suffix**: `cinematic digital painting, deep space colors, awe-inspiring scale, high detail, vertical 9:16 composition, no text`

### `moral-story`
- Example: `moral-story-panchatantra.short.hi.example.json`
- **Short**: 6 scenes × ~6 s
- **Hook pattern**: a character facing a problem ("एक बार एक चतुर लोमड़ी...")
- **Cameras**: medium-shot | zoom-in | pan-right | wide-shot
- **Suffix**: `warm Indian storybook painting, Panchatantra illustration style, soft watercolor textures, gentle colors, vertical 9:16 composition, no text`

### `motivation`
- Example: `motivation.short.hi.example.json`
- **Short**: 6 scenes × ~6 s
- **Hook pattern**: a setback or challenge ("जब सब कह रहे थे 'नहीं हो सकता'...")
- **Cameras**: slow-zoom-in | pan-left | zoom-out | tilt-up
- **Suffix**: `cinematic painterly illustration, dramatic light, deep contrast, emotional, high detail, vertical 9:16 composition, no text`

### `nostalgia-montage`
- Example (Short): `nostalgia-montage.short.hi.example.json`
- Example (Long): `nostalgia-montage.long.hi.example.json`
- **Short**: 6 scenes × ~6 s; **Long**: 12 scenes × ~8 s
- **Hook pattern**: a vivid sensory memory ("वो सुबह की चाय की खुशबू...")
- **Cameras**: slow-zoom-in | pan-left | fade-in | dissolve
- **Suffix (Short)**: `vertical 9:16 composition, no text`
- **Suffix (Long)**: `no text` (style varies per scene)

### `kids-story`
- Example: use v2.0 format with Flow characters
- **Long 16:9**: 8–12 scenes × 8–15 s
- **Hook pattern**: a character starting an adventure
- **Cameras**: wide | medium | close-up | two-shot
- No specific style suffix — describe each scene's look individually

### `comparison`
- Example: `comparison-village-vs-city.hi.example.json`
- **Short 9:16 or Long 16:9**: 6–10 scenes
- **Structure**: intro → 3–4 pros/cons per side → verdict
- **Suffix**: match the subject's visual feel, end with aspect ratio and `no text`

### `educational`
- **Long 16:9**: 8–10 scenes × 10–15 s
- Concept → example → why it matters → summary

### `top-list`
- 1 intro scene + N items (3–7) + 1 outro scene
- Each item: one fact, one sentence

### `myth-vs-fact`
- Intro → myth → fact → why the myth persists → takeaway

### `quiz-reveal`
- Question → hint 1 → hint 2 → reveal → explanation

### `mystery`
- Setup → clue 1 → clue 2 → twist → resolution

### `story-time`
- **Long 16:9**: 8–12 scenes
- Character intro → inciting event → rising action × 2 → climax → resolution

---

## Camera move vocabulary

`zoom-in` `zoom-out` `slow-zoom-in` `slow-zoom-out` `pan-left` `pan-right` `tilt-up` `tilt-down` `dolly-forward` `dolly-back` `fade-in` `dissolve` `static` `wide-shot` `medium-shot` `close-up` `extreme-close-up` `over-shoulder` `two-shot`

---

## Edge Hindi voices

| Voice | Gender | Tone |
|---|---|---|
| `hi-IN-SwaraNeural` | Female | Warm, clear |
| `hi-IN-MadhurNeural` | Male | Deep, steady |

If 3+ speaking characters → use `"voiceEngine": "kokoro"` (more voices available).
