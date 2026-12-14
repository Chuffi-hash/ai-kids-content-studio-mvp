# content/scripts/

Generated Hindi video scripts for AI Kids Content Studio.

## How to generate a script

In Claude Code, type a request like:
- `write a video script about Hanuman and the sun, devotional Short`
- `new Short about why the sky is blue, did-you-know`
- `story with our characters Raju and Dadi, nostalgia Short`

Claude follows the `video-script` skill and saves the file here.

## How to validate a script

```
node .claude/skills/video-script/check-script.mjs content/scripts/<file>.json
```

Add `--server http://localhost:5001` to also dry-run against the running app parser.

## How to import a script

1. Open the app → New Story or an existing story → Import Script
2. Paste the JSON content
3. The templateId, voice engine and aspect ratio auto-fill from the JSON
4. Adjust if needed → Import

## File naming

`<topic-slug>.<templateId>.hi.json`

Examples:
- `hanuman-surya.devotional.hi.json`
- `sky-neela-kyun.did-you-know.hi.json`
- `raju-dadi-chai.nostalgia-montage.hi.json`

## Note

These files are **not** listed in `frontend/public/script-templates/index.json`.
That list is for the built-in shipped examples only.
