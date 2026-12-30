# Task: make AI Media Studio expert at Cinematic Devotional Reels

Work on branch `ai_media_studio`. Read this whole bundle before changing any code.

## What's in this bundle

| File | What it is |
|---|---|
| `guide/genre-guide.md` | The rules of this genre: story shape, shot rules, image and motion prompt recipes, 9:16 composition, content rules. **This is the main spec.** |
| `guide/shot-prompts-sanjeevani.md` | A worked example: the image prompt and motion prompt for every shot. |
| `scripts/sanjeevani-ki-raat.devotional.hi.json` | Example script 1 (9 shots, 30.5 s). Passes `check-script.mjs`. |
| `scripts/bal-hanuman-surya.devotional.hi.json` | Example script 2 (8 shots, 30 s). Shows the same rules on a different story. |
| `reference/sanjeevani-storyboard.png` | Shot layout for example 1: timing, camera moves and what happens. Colour blocks only, not final art. |
| `reference/cast-sheet.png` | Each character's key look and colours, and which shots they appear in. |
| `reference/style-guide.png` | Palette, light across the story, image rules, 9:16 safe zones, camera move by feeling. |
| `guide/characters.md` | Google Flow master reference prompts for Hanuman, Ram, Lakshman, Sushena and a vanara soldier (one image stands in for the whole army). |
| `sample-images/characters/` and `sample-images/shots/` | Real images I made in Google Flow. Use them as the target look and as character references. If a file is missing, I haven't made it yet. |

## Goal

When a user picks the `devotional` template and asks for a song-only reel, the project should:

1. Write a script like the two examples: 7–10 shots, 25–35 s, the 5-beat story shape, empty narration, and a camera move that fits each shot.
2. Build every background prompt with the recipe in `genre-guide.md`. Add the character lock only to shots where that character appears.
3. Use **Google Flow** for all images (not Gemini). Characters are painted into the scene image, not rigged as animated cutouts. For each shot, pass only that shot's character reference images to Flow, using the existing Flow character flow (`FlowCharacterMapping`, `master_reference`).
4. Build a motion prompt for every shot and send it to Google Flow image-to-video.
5. Let the user add one song and one title overlay, then export a 1080x1920 MP4.

## Where to work (check these first)

- `backend/src/services/story-generation/story-generation.service.ts`: `templateHints['devotional']` (around line 409). Extend it for the song-only cinematic mode.
- `backend/src/services/google-flow/generation-prompt.service.ts`: `buildSceneBackgroundPrompt`. Apply the prompt recipe and the 9:16 safe zones.
- `backend/src/services/story-generation/scene-prompt-v2.service.ts`: `composePrompt` and `validatePrompt`.
- `backend/src/services/story-generation/visual-bible.service.ts`: the character lock and style suffix.
- `backend/src/services/story-generation/story-importer.service.ts`: confirm that scenes with empty narration keep their `durationMs`.
- `backend/src/services/google-flow/generation-prompt.service.ts`: `buildGoogleFlowCharacterPrompt` and `allowsPeopleInScene`. Characters must be allowed in `devotional` scene images.
- `.claude/skills/video-script/reference.md`: add this genre to the `devotional` section.

## New script fields

The example scripts add two fields that the importer ignores today. Support them:

- `referenceCharacters`: a list of `{ id, image, look }`. Create one Flow character per entry from its image (or from the prompt in `guide/characters.md` if the image is missing).
- `scenes[].charactersInShot`: the ids of characters in that shot. Only those characters' references and looks go into that shot's Flow request.

## Steps

1. **Check and report first.** With file names, tell me what already works and what is missing for:
   - importing scenes with empty narration
   - a song as background audio, with trim and fade out
   - one title overlay across all scenes
   - video clips as scene backgrounds
   - character reference images per shot in Google Flow scene generation
   - motion prompts and image-to-video through the Google Flow integration
   - MP4 export with all of the above
2. **Plan.** Give me a short plan covering only the missing parts. **Wait for my OK.**
3. **Build** the plan.

## Rules

- Extend the existing editor and services. No second editor and no full rewrite.
- Hindi stays the default language.
- Put the genre rules in one place (a config or prompt module), not scattered through the code.
- Add tests for every change. Include a test that the prompt builder output for each example shot contains: the subject, the style suffix, `vertical 9:16 composition` and `no text`, and contains the character lock only when that character is in the shot.
- Never copy another creator's video, shots or frames.

## Done when

- Both example scripts import with no errors, the scene durations stay as written, and `referenceCharacters` and `charactersInShot` are saved.
- Shot 2's Flow request includes only the Ram, Lakshman and vanara references, and shot 4's includes only Hanuman's. Add a test for this.
- The prompt builder makes prompts for a **new** devotional story that follow `genre-guide.md`. Show me one example.
- I can add a song and the title "संजीवनी की रात 🙏".
- The exported MP4 is 1080x1920, about 30 s, with audio and moving shots. Verify with `ffprobe`.
