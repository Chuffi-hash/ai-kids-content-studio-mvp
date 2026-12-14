# YouTube API key (free, ~3 minutes)

1. Open https://console.cloud.google.com and create a project (any name).
2. APIs & Services -> Library -> search "YouTube Data API v3" -> Enable.
3. APIs & Services -> Credentials -> Create credentials -> API key.
4. (Recommended) Restrict the key to "YouTube Data API v3".
5. Add one line to `backend/.env` (gitignored, never commit it):

       YOUTUBE_API_KEY=your_key_here

Quota: 10,000 units/day free. One full run uses about 510 units
(5 niches x 100 for search + a few 1-unit calls). Same-day reruns use the cache.
