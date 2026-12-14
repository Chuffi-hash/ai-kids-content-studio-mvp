---
trigger:
  - "write a video script"
  - "make a script for"
  - "new Short about"
  - "new video about"
  - "story with our characters"
  - "script for"
---

# video-script skill

Turn one sentence into a ready-to-import Hindi JSON script for the AI Kids Content Studio.

## Steps

1. **Gather missing info** (ask only what's not given):
   - Topic / story idea
   - Format: **Short 9:16** (45–55 s, Shorts) or **Long 16:9** (2–4 min)
   - Template — if unsure, suggest from the topic (see reference.md)
   - Characters: narration-only, or Flow characters? If Flow, ask name + look for each

2. **Choose format**:
   - No characters → **simple format** (see `frontend/public/script-templates/devotional-ganesha-moon.short.hi.example.json`)
   - Flow characters → **v2.0 format** (see `frontend/public/script-templates/raat-3-baje.hi.example.json`)

3. **Write the script** following the rules below.

4. **Save** to `content/scripts/<slug>.<templateId>.hi.json`
   - slug: kebab-case of the topic, e.g. `hanuman-surya` for "Hanuman and the sun"

5. **Run the checker**:
   ```
   node .claude/skills/video-script/check-script.mjs content/scripts/<file>.json
   ```
   Fix any ERRORs before showing the user.

6. **Dry-run** (if dev server is running on port 5001):
   ```
   node .claude/skills/video-script/check-script.mjs content/scripts/<file>.json --server http://localhost:5001
   ```

7. **Tell the user** to import: open the Import Script modal → paste the JSON → templateId, voice and format auto-fill → Import.

---

## Writing rules

### Hook (scene 1 narration)
- **≤ 12 Hindi words**
- No greeting ("Namaste dosto", "Hello friends", etc.)
- Pose a question or surprise: "क्या आप जानते हैं..." / "एक ऐसी रात जो..."
- The ending must answer the hook

### Scene length
- **9:16 Shorts**: ≤ 70 Hindi letters per scene, 1–3 sentences; total ≤ 60 s
- **16:9 Long**: ≤ 140 Hindi letters per scene, 2–4 sentences
- One idea per scene, no filler words

### Language
- Hindi narration, `"language": "hi"`
- Voice engine: `"voiceEngine": "edge"` by default
- Edge has only 2 Hindi voices (Swara F, Madhur M). Warn user if 3+ speakers — suggest `"kokoro"` instead

### Background prompts
- Use the template's style suffix from reference.md
- Always end with the aspect-ratio line and `"no text"`
- Example for 9:16 devotional:
  `"reverent classical Indian devotional painting, luminous golden light, saffron and deep blue palette, divine and graceful, high detail, vertical 9:16 composition, no text"`

### Facts and mythology
- Use the well-known, accurate version
- No invented numbers or dates

### v2.0 character scripts
- Every character needs: `characterId`, `name`, `species`, `appearance` (2–3 sentences of visual description), `voice` (gender+age+tone), `identityLock: true`
- Every `charactersPresent` and dialogue `speaker` must reference a defined `characterId`
- Use `dialogueLines` for spoken words, `characterActions` for movement/animation
- Camera `shotType`: wide | medium | close-up | extreme-close-up | over-shoulder | two-shot
