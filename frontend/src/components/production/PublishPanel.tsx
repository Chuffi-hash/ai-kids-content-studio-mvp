import { useEffect, useRef, useState } from 'react';
import { EditorStory } from '../../types/editor';
import { PublishMetadata } from '../../types/production';

const PLATFORMS = [
  { id: 'youtube', label: 'YouTube', icon: '▶️' },
  { id: 'youtube_shorts', label: 'YT Shorts', icon: '📱' },
  { id: 'instagram', label: 'Instagram', icon: '📸' },
  { id: 'tiktok', label: 'TikTok', icon: '🎵' },
  { id: 'facebook', label: 'Facebook', icon: '📘' },
] as const;

const CATEGORIES = [
  'Education', 'Kids & Family', 'Entertainment',
  'Animation', 'Science & Technology', 'Howto & Style', 'Other',
];

const LANGUAGES = [
  { code: 'en', label: 'English' },
  { code: 'hi', label: 'Hindi' },
  { code: 'mr', label: 'Marathi' },
  { code: 'ta', label: 'Tamil' },
  { code: 'te', label: 'Telugu' },
  { code: 'bn', label: 'Bengali' },
  { code: 'gu', label: 'Gujarati' },
  { code: 'kn', label: 'Kannada' },
  { code: 'pa', label: 'Punjabi' },
];

const STORAGE_KEY = (storyId: string) => `publish_meta:${storyId}`;

function defaultMeta(story: EditorStory): PublishMetadata {
  return {
    title: story.title || '',
    description: story.logline || '',
    hashtags: '#kidsstory #animation #moralstory',
    category: 'Education',
    language: 'hi',
    targetAudience: 'kids',
    visibility: 'public',
    platforms: ['youtube', 'youtube_shorts'],
    scheduleAt: '',
    customThumbnailUrl: '',
  };
}

function loadMeta(story: EditorStory): PublishMetadata {
  try {
    const saved = localStorage.getItem(STORAGE_KEY(story.storyId));
    if (saved) {
      const parsed = JSON.parse(saved);
      return { ...defaultMeta(story), ...parsed };
    }
  } catch {}
  return defaultMeta(story);
}

interface PublishPanelProps {
  story: EditorStory;
  onPreview: () => void;
}

export default function PublishPanel({ story, onPreview }: PublishPanelProps) {
  const [meta, setMeta] = useState<PublishMetadata>(() => loadMeta(story));
  const [saved, setSaved] = useState(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevStoryId = useRef(story.storyId);

  // Reset when story changes
  useEffect(() => {
    if (prevStoryId.current !== story.storyId) {
      prevStoryId.current = story.storyId;
      setMeta(loadMeta(story));
      setSaved(false);
    }
  }, [story]);

  function update(patch: Partial<PublishMetadata>) {
    setMeta((prev) => {
      const next = { ...prev, ...patch };
      // Auto-save to localStorage with debounce
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => {
        try { localStorage.setItem(STORAGE_KEY(story.storyId), JSON.stringify(next)); } catch {}
        setSaved(true);
        setTimeout(() => setSaved(false), 2000);
      }, 600);
      return next;
    });
  }

  function togglePlatform(platform: PublishMetadata['platforms'][number]) {
    const next = meta.platforms.includes(platform)
      ? meta.platforms.filter((p) => p !== platform)
      : [...meta.platforms, platform];
    update({ platforms: next });
  }

  const readyScenes = story.scenes.filter((s) => s.imageUrl && s.audioUrl).length;
  const totalScenes = story.scenes.length;

  return (
    <div className="publish-panel">
      {/* Story readiness summary */}
      <div className="publish-readiness">
        <div className="publish-readiness-score">
          <span className="publish-readiness-num">{readyScenes}</span>
          <span className="publish-readiness-denom">/ {totalScenes} scenes ready</span>
        </div>
        <button className="btn btn-primary" onClick={onPreview}>
          ▶ Preview video
        </button>
      </div>

      <div className="publish-form">
        {/* Title */}
        <div className="publish-field">
          <label className="publish-label">Video title</label>
          <input
            className="publish-input"
            value={meta.title}
            onChange={(e) => update({ title: e.target.value })}
            placeholder="Enter a compelling title…"
            maxLength={100}
          />
          <span className="publish-char-count">{meta.title.length}/100</span>
        </div>

        {/* Description */}
        <div className="publish-field">
          <label className="publish-label">Description</label>
          <textarea
            className="publish-textarea"
            value={meta.description}
            onChange={(e) => update({ description: e.target.value })}
            placeholder="Describe your video — this appears below the video on YouTube and other platforms…"
            rows={4}
            maxLength={5000}
          />
          <span className="publish-char-count">{meta.description.length}/5000</span>
        </div>

        {/* Hashtags */}
        <div className="publish-field">
          <label className="publish-label">Hashtags</label>
          <input
            className="publish-input"
            value={meta.hashtags}
            onChange={(e) => update({ hashtags: e.target.value })}
            placeholder="#kidsstory #animation #moralstory"
          />
          <span className="publish-hint">Separate with spaces. Add at the end of description or as tags on the platform.</span>
        </div>

        {/* Two-column row: Category + Language */}
        <div className="publish-row">
          <div className="publish-field">
            <label className="publish-label">Category</label>
            <select className="publish-select" value={meta.category} onChange={(e) => update({ category: e.target.value })}>
              {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div className="publish-field">
            <label className="publish-label">Language</label>
            <select className="publish-select" value={meta.language} onChange={(e) => update({ language: e.target.value })}>
              {LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
            </select>
          </div>
        </div>

        {/* Two-column row: Audience + Visibility */}
        <div className="publish-row">
          <div className="publish-field">
            <label className="publish-label">Target audience</label>
            <div className="publish-toggle-group">
              {(['kids', 'general'] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  className={`publish-toggle ${meta.targetAudience === v ? 'active' : ''}`}
                  onClick={() => update({ targetAudience: v })}
                >
                  {v === 'kids' ? '🧒 Kids' : '👥 General'}
                </button>
              ))}
            </div>
          </div>
          <div className="publish-field">
            <label className="publish-label">Visibility</label>
            <select className="publish-select" value={meta.visibility} onChange={(e) => update({ visibility: e.target.value as any })}>
              <option value="public">🌍 Public</option>
              <option value="unlisted">🔗 Unlisted</option>
              <option value="private">🔒 Private</option>
            </select>
          </div>
        </div>

        {/* Platforms */}
        <div className="publish-field">
          <label className="publish-label">Target platforms</label>
          <div className="publish-platform-grid">
            {PLATFORMS.map((p) => (
              <button
                key={p.id}
                type="button"
                className={`publish-platform-chip ${meta.platforms.includes(p.id) ? 'active' : ''}`}
                onClick={() => togglePlatform(p.id)}
              >
                <span>{p.icon}</span>
                <span>{p.label}</span>
                {meta.platforms.includes(p.id) && <span className="publish-platform-check">✓</span>}
              </button>
            ))}
          </div>
          <span className="publish-hint">Social media connections will be available soon. Your selections are saved.</span>
        </div>

        {/* Schedule */}
        <div className="publish-field">
          <label className="publish-label">Schedule publish (optional)</label>
          <input
            className="publish-input"
            type="datetime-local"
            value={meta.scheduleAt}
            onChange={(e) => update({ scheduleAt: e.target.value })}
          />
          <span className="publish-hint">Leave blank to publish immediately when you connect a platform.</span>
        </div>

        {/* Save status */}
        <div className="publish-footer">
          {saved && <span className="publish-saved">✓ Draft saved</span>}
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              try { localStorage.setItem(STORAGE_KEY(story.storyId), JSON.stringify(meta)); } catch {}
              setSaved(true);
              setTimeout(() => setSaved(false), 2000);
            }}
          >
            Save draft
          </button>
        </div>
      </div>
    </div>
  );
}
