---
name: trending-videos
description: Find what is trending in India on YouTube (Shorts + most popular) and Google Trends, rank it, and turn it into 5 video ideas for our templates. Use when the user asks what's trending, viral ideas, or what to make next.
---

# trending-videos

## Steps
1. Run `node .claude/skills/trending-videos/trends.mjs` (optionally `--niche devotional,facts` `--hours 72`). If it reports a missing key, point the user to `SETUP.md` in this folder.
2. Read the generated `content/trends/<date>.md`.
3. Give 5 ideas in a table: topic, why it is hot (use the real numbers: views/hr, age), suggested `templateId` (see `.claude/skills/video-script/reference.md`), format (Short 9:16 or long 16:9), and a Hindi hook of 12 words or fewer.
4. Remind the user that Instagram Reels and Facebook have no public trending API: check Reels trending audio and Facebook Inspiration Hub by hand. Never scrape them.
5. When the user picks an idea, continue with the `video-script` skill using that topic, template and format.

## Rules
- Take only the topic and angle from a trending video. Never copy its script, title wording or visuals.
- Prefer videos under 48 hours old with high views/hr over big old numbers.
- Facts and mythology must stay accurate; follow the devotional rules in `video-script`.
- Never print or commit the API key.
