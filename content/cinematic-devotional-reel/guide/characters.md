# Characters: Google Flow master references

Make these **before** the shot images. Each one is a single master reference image. Save it in Google Flow as a character, and also save it in `sample-images/characters/` with the file name shown.

The project already supports this flow (`GenerationPromptService.buildGoogleFlowCharacterPrompt`, asset type `master_reference`, saved through `FlowCharacterMapping`). These prompts follow the same rules: one character, one front view, full body, plain background, and no sheets or grids.

Settings in Google Flow: square 1:1, 1024x1024.

Every prompt ends with this style block:

> reverent classical Indian devotional painting, luminous golden rim light, saffron and deep blue palette, divine and graceful, high detail, single character, full body, front view, standing on plain soft cream background, no text, no character sheet, no grid, no multiple views, no extra characters

---

## 1. Hanuman: `hanuman.png`

**Look:** orange-red vanara body, ornate golden crown, red-and-white tilak, gold armbands and necklace, red dhoti, golden gada

**Prompt:**
Lord Hanuman, strong and calm divine vanara, orange-red body, kind wise eyes, ornate golden crown with a red gem, red-and-white U-shaped tilak on the forehead, gold armbands and a gold necklace, red silk dhoti with a gold border, holding a large golden gada on his right shoulder, long tail curving behind him, gentle confident smile, [style block]

## 2. Ram: `ram.png`

**Look:** blue skin, tall golden crown, yellow silk dhoti, pearl necklace, bow and quiver of arrows

**Prompt:**
Lord Ram, young divine prince, calm blue skin, peaceful lotus-shaped eyes, tall ornate golden crown, red-and-white tilak, yellow silk dhoti and a thin yellow scarf, pearl necklace and gold armbands, a large wooden bow in his left hand, a quiver of arrows on his back, serene and kind expression, [style block]

## 3. Lakshman: `lakshman.png`

**Look:** fair skin, smaller golden crown, saffron dhoti, bow and quiver of arrows

**Prompt:**
Lakshman, Lord Ram's younger brother, young warrior prince, fair skin, determined loyal eyes, smaller golden crown than Ram's, red tilak, saffron dhoti with a gold border, simple gold necklace, a bow in his right hand, a quiver of arrows on his back, steady brave expression, [style block]

## 4. Vaidya Sushena: `sushena.png`

**Look:** elderly vaidya, long white beard, white dhoti and shawl, rudraksha beads

**Prompt:**
Sushena, elderly royal vaidya (healer), long white beard and hair tied in a top knot, wise gentle eyes, white dhoti and a cream shawl, rudraksha bead necklace, a small cloth pouch of herbs at his waist, calm caring expression, [style block]

## 5. Vanara soldier: `vanara.png`

**Look:** brown fur, red dhotis, gold armbands, spears and saffron flags

**Prompt:**
One vanara soldier from Lord Ram's army, strong ape-like warrior, brown fur, red dhoti, gold armbands, holding a tall spear with a small saffron flag, proud loyal expression, [style block]

Use this one image as the reference for the whole army. In shot prompts, write "a vast vanara army" and add this image as an ingredient.

---

## How the shots use these

In `guide/shot-prompts-sanjeevani.md`, each shot lists its **Ingredients**. Add only those character images in Google Flow for that shot. This keeps faces the same across shots and stops characters appearing in shots they aren't part of.

| Shot | Characters |
|---|---|
| 1 | Lakshman |
| 2 | Lakshman, Ram, vanaras |
| 3 | Sushena, Hanuman |
| 4–8 | Hanuman |
| 9 | Lakshman, Ram, Hanuman, vanaras |
