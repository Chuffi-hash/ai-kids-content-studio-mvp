#!/usr/bin/env node
// Usage: node .claude/skills/trending-videos/trends.mjs [--niche a,b] [--hours 72] [--region IN] [--no-cache]
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../../..');
const args = process.argv.slice(2);
const flag = (n, d) => { const i = args.indexOf(`--${n}`); return i === -1 ? d : args[i + 1]; };
const NO_CACHE = args.includes('--no-cache');
const REGION = flag('region', 'IN');
const HOURS = Number(flag('hours', '72'));

const NICHES = {
  devotional: 'bhakti katha mythology #shorts',
  facts: 'amazing facts hindi #shorts',
  motivation: 'motivation hindi #shorts',
  story: 'moral story hindi kahani #shorts',
  nostalgia: '90s nostalgia india yaadein #shorts',
};
const INCLUDE_POPULAR = args.includes('--popular');

// Only keep videos our editor can actually recreate (animated / illustrated / photo-essay).
// Live-action comedy, pranks, vlogs, hauls, gameplay etc. are dropped.
const BLOCK = /comedy|prank|funny|vlog|haul|challenge|gameplay|asmr|tiktok|reaction|mukbang|roast|unboxing|review|\bvs\b|couple|dance|reels?\b|मज़ाक|मजेदार|कॉमेडी/i;
const MUST = {
  devotional: /katha|कथा|ramayan|रामायण|mahabharat|महाभारत|krishna|कृष्ण|hanuman|हनुमान|shiv|शिव|ram\b|राम|ganesh|गणेश|durga|दुर्गा|vishnu|विष्णु|ravan|रावण|bhakti|भक्ति|mandir|मंदिर|garud|गरुड़|puran|पुराण|mythology|sanatan|सनातन|draupadi|द्रौपदी/i,
  facts: /fact|facts|gk\b|did you know|तथ्य|जानकारी|क्या आप जानते|रोचक|mystery|history|इतिहास|science|विज्ञान/i,
  motivation: /motivat|प्रेरणा|सफलता|success|mindset|inspir|सुविचार|quote/i,
  story: /story|kahani|कहानी|moral|सीख|panchatantra|पंचतंत्र|akbar|birbal|बीरबल|jataka/i,
  nostalgia: /90s|nostalg|yaad|याद|बचपन|bachpan|childhood|पुराने|zamana|ज़माना/i,
};
const relevant = (n, v) => !BLOCK.test(v.title) && (!MUST[n] || MUST[n].test(v.title + ' ' + (v.channel || '')));
const niches = flag('niche', Object.keys(NICHES).join(',')).split(',').map((s) => s.trim()).filter(Boolean);
const CATEGORIES = { 24: 'Entertainment', 27: 'Education', 22: 'People & Blogs', 1: 'Film & Animation', 26: 'Howto & Style' };

function loadKey() {
  if (process.env.YOUTUBE_API_KEY) return process.env.YOUTUBE_API_KEY.trim();
  try {
    const env = fs.readFileSync(path.join(ROOT, 'backend/.env'), 'utf8');
    const m = env.match(/^YOUTUBE_API_KEY=(.*)$/m);
    if (m) return m[1].trim().replace(/^["']|["']$/g, '');
  } catch { /* no env file */ }
  return null;
}

const key = loadKey();
if (!key) {
  console.error('No YOUTUBE_API_KEY found. See .claude/skills/trending-videos/SETUP.md');
  process.exit(1);
}

const today = new Date().toISOString().slice(0, 10);
const outDir = path.join(ROOT, 'content/trends');
fs.mkdirSync(outDir, { recursive: true });
const jsonPath = path.join(outDir, `${today}.json`);
const mdPath = path.join(outDir, `${today}.md`);
const cacheKey = JSON.stringify({ niches, HOURS, REGION, popular: INCLUDE_POPULAR, filter: 2 });

if (!NO_CACHE && fs.existsSync(jsonPath)) {
  try {
    const cached = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
    if (cached.cacheKey === cacheKey) {
      console.log(`cached: reusing ${path.relative(ROOT, jsonPath)} (0 quota used)`);
      console.log(`report: ${path.relative(ROOT, mdPath)}`);
      process.exit(0);
    }
  } catch { /* ignore bad cache */ }
}

let quota = 0;
const warnings = [];
async function yt(endpoint, params, cost) {
  const url = new URL(`https://www.googleapis.com/youtube/v3/${endpoint}`);
  for (const [k, v] of Object.entries({ ...params, key })) url.searchParams.set(k, v);
  quota += cost;
  const res = await fetch(url);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body?.error?.message || `HTTP ${res.status}`);
  return body;
}

const dec = (t) => t.replace(/&apos;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
function isoDurationToSec(iso = '') {
  const m = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  return m ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : 0;
}

function shape(v) {
  const hrs = Math.max((Date.now() - new Date(v.snippet.publishedAt).getTime()) / 3.6e6, 1);
  const views = Number(v.statistics?.viewCount || 0);
  const likes = Number(v.statistics?.likeCount || 0);
  const comments = Number(v.statistics?.commentCount || 0);
  return {
    id: v.id,
    title: v.snippet.title,
    channel: v.snippet.channelTitle,
    views,
    viewsPerHour: Math.round(views / hrs),
    engagement: views ? +(((likes + comments) / views) * 100).toFixed(2) : 0,
    ageHours: Math.round(hrs),
    durationSec: isoDurationToSec(v.contentDetails?.duration),
    url: `https://www.youtube.com/watch?v=${v.id}`,
  };
}

async function details(ids) {
  const out = [];
  for (let i = 0; i < ids.length; i += 50) {
    const r = await yt('videos', { part: 'snippet,statistics,contentDetails', id: ids.slice(i, i + 50).join(',') }, 1);
    out.push(...r.items.map(shape));
  }
  return out;
}

const result = { cacheKey, date: today, region: REGION, popular: {}, niches: {}, googleTrends: [], warnings };

for (const [cat, name] of INCLUDE_POPULAR ? Object.entries(CATEGORIES) : []) {
  try {
    const r = await yt('videos', { part: 'snippet,statistics,contentDetails', chart: 'mostPopular', regionCode: REGION, videoCategoryId: cat, maxResults: 10 }, 1);
    result.popular[name] = r.items.map(shape);
  } catch (e) { warnings.push(`mostPopular ${name}: ${e.message}`); }
}

const publishedAfter = new Date(Date.now() - HOURS * 3.6e6).toISOString();
for (const n of niches) {
  const q = NICHES[n] || `${n} #shorts`;
  try {
    const s = await yt('search', { part: 'snippet', type: 'video', videoDuration: 'short', order: 'viewCount', regionCode: REGION, relevanceLanguage: 'hi', publishedAfter, maxResults: 15, q }, 100);
    const ids = s.items.map((i) => i.id.videoId).filter(Boolean);
    const list = ids.length ? await details(ids) : [];
    const short = list.filter((v) => v.durationSec <= 90);
    const kept = short.filter((v) => relevant(n, v));
    if (short.length - kept.length > 0) warnings.push(`niche ${n}: dropped ${short.length - kept.length} off-topic video(s) our editor cannot recreate`);
    result.niches[n] = kept.sort((a, b) => b.viewsPerHour - a.viewsPerHour).slice(0, 10);
  } catch (e) { warnings.push(`niche ${n}: ${e.message}`); }
}

try {
  const res = await fetch(`https://trends.google.com/trending/rss?geo=${REGION}`, { headers: { 'User-Agent': 'Mozilla/5.0' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const xml = await res.text();
  for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const title = m[1].match(/<title>([\s\S]*?)<\/title>/)?.[1]?.trim();
    const traffic = m[1].match(/<ht:approx_traffic>([\s\S]*?)<\/ht:approx_traffic>/)?.[1]?.trim();
    const news = m[1].match(/<ht:news_item_title>([\s\S]*?)<\/ht:news_item_title>/)?.[1]?.trim();
    if (title) result.googleTrends.push({ title: dec(title), traffic, news: news ? dec(news) : news });
  }
} catch (e) { warnings.push(`Google Trends: ${e.message}`); }

const fmt = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'K' : String(n));
const age = (h) => (h < 48 ? `${h}h` : `${Math.round(h / 24)}d`);
const table = (rows) => [
  '| Title | Channel | Views | Views/hr | Eng% | Age | Len |',
  '|---|---|---|---|---|---|---|',
  ...rows.map((v) => `| [${v.title.replace(/\|/g, '/').slice(0, 70)}](${v.url}) | ${v.channel} | ${fmt(v.views)} | ${fmt(v.viewsPerHour)} | ${v.engagement} | ${age(v.ageHours)} | ${v.durationSec}s |`),
].join('\n');

let md = `# Trending report ${today} (${REGION})\n\nQuota used this run: ~${quota} units\n\n`;
md += `## Google Trends (rising searches)\n\n`;
md += result.googleTrends.length ? result.googleTrends.slice(0, 20).map((t) => `- **${t.title}** (${t.traffic || '?'})${t.news ? ` - ${t.news}` : ''}`).join('\n') : '_unavailable_';
for (const [n, rows] of Object.entries(result.niches)) md += `\n\n## Shorts: ${n} (last ${HOURS}h, ranked by views/hr)\n\n${table(rows)}`;
for (const [n, rows] of Object.entries(result.popular)) md += `\n\n## Most popular: ${n}\n\n${table(rows.slice(0, 5))}`;
if (warnings.length) md += `\n\n## Warnings\n\n${warnings.map((w) => `- ${w}`).join('\n')}`;
md += `\n\n## Check by hand (no public API)\n\n- Instagram: Reels tab, trending audio arrow, Explore.\n- Facebook: Professional Dashboard, Inspiration Hub.\n`;

fs.writeFileSync(jsonPath, JSON.stringify(result, null, 2));
fs.writeFileSync(mdPath, md);
console.log(`quota used: ~${quota} units`);
if (warnings.length) console.log(`warnings:\n- ${warnings.join('\n- ')}`);
console.log(`report: ${path.relative(ROOT, mdPath)}`);
