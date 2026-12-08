import React, { useState, useEffect, useCallback } from 'react';
import {
  generateHookVariants,
  generateSocialMetadata,
  getHookVariants,
  getSocialMetadata,
  getAudioPrefs,
  updateAudioPrefs,
  HookVariant,
  SocialMetadata,
} from '../../services/editor.service';

interface PublishPanelProps {
  storyId: string;
}

export const PublishPanel: React.FC<PublishPanelProps> = ({ storyId }) => {
  const [hooks, setHooks] = useState<HookVariant[]>([]);
  const [social, setSocial] = useState<SocialMetadata | null>(null);
  const [audioLang, setAudioLang] = useState<string>('Hindi');
  const [audioEngine, setAudioEngine] = useState<string>('kokoro');
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [selectedHook, setSelectedHook] = useState<number | null>(null);
  const [loadingHooks, setLoadingHooks] = useState(false);
  const [loadingSocial, setLoadingSocial] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  useEffect(() => {
    getHookVariants(storyId).then(setHooks).catch(() => {});
    getSocialMetadata(storyId).then(setSocial).catch(() => {});
    getAudioPrefs(storyId).then((p) => {
      if (p.language) setAudioLang(p.language);
      if (p.voiceEngine) setAudioEngine(p.voiceEngine);
    }).catch(() => {});
  }, [storyId]);

  const handleSavePrefs = useCallback(async () => {
    setSavingPrefs(true);
    try { await updateAudioPrefs(storyId, { language: audioLang, voiceEngine: audioEngine }); }
    finally { setSavingPrefs(false); }
  }, [storyId, audioLang, audioEngine]);

  const handleGenerateHooks = useCallback(async () => {
    setLoadingHooks(true);
    try {
      const variants = await generateHookVariants(storyId);
      setHooks(variants);
      setSelectedHook(null);
    } catch (e: any) {
      alert(e.message || 'Failed to generate hooks');
    } finally {
      setLoadingHooks(false);
    }
  }, [storyId]);

  const handleGenerateSocial = useCallback(async () => {
    setLoadingSocial(true);
    try {
      const meta = await generateSocialMetadata(storyId);
      setSocial(meta);
    } catch (e: any) {
      alert(e.message || 'Failed to generate social metadata');
    } finally {
      setLoadingSocial(false);
    }
  }, [storyId]);

  const copy = (text: string, key: string) => {
    navigator.clipboard.writeText(text).then(() => {
      setCopiedField(key);
      setTimeout(() => setCopiedField(null), 1500);
    });
  };

  const styleColors: Record<HookVariant['style'], string> = {
    punch: '#ef4444',
    question: '#3b82f6',
    story: '#8b5cf6',
  };

  return (
    <div style={{ padding: '12px 10px', display: 'flex', flexDirection: 'column', gap: 20 }}>

      {/* ── Audio Settings ── */}
      <section>
        <span style={{ fontWeight: 600, fontSize: 13, color: '#e2e8f0', display: 'block', marginBottom: 8 }}>Audio Settings</span>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <label style={{ fontSize: 12, color: '#94a3b8', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            Language
            <select
              value={audioLang}
              onChange={(e) => setAudioLang(e.target.value)}
              style={{ background: '#1e293b', color: '#e2e8f0', border: '1px solid #374151', borderRadius: 4, padding: '3px 8px', fontSize: 12 }}
            >
              <option value="Hindi">Hindi (हिंदी)</option>
              <option value="English">English</option>
            </select>
          </label>
          <label style={{ fontSize: 12, color: '#94a3b8', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            Voice Engine
            <select
              value={audioEngine}
              onChange={(e) => setAudioEngine(e.target.value)}
              style={{ background: '#1e293b', color: '#e2e8f0', border: '1px solid #374151', borderRadius: 4, padding: '3px 8px', fontSize: 12 }}
            >
              <option value="kokoro">Kokoro TTS</option>
              <option value="fish_audio">Fish Audio</option>
            </select>
          </label>
          <button
            onClick={handleSavePrefs}
            disabled={savingPrefs}
            style={{ background: savingPrefs ? '#374151' : '#6366f1', color: '#fff', border: 'none', borderRadius: 6, padding: '5px 12px', fontSize: 11, cursor: savingPrefs ? 'not-allowed' : 'pointer', alignSelf: 'flex-end' }}
          >
            {savingPrefs ? 'Saving…' : 'Save'}
          </button>
        </div>
      </section>

      {/* ── Hook Variants ── */}
      <section>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
          <span style={{ fontWeight: 600, fontSize: 13, color: '#e2e8f0' }}>Hook Variants</span>
          <button
            onClick={handleGenerateHooks}
            disabled={loadingHooks}
            style={{
              background: loadingHooks ? '#374151' : '#6366f1',
              color: '#fff',
              border: 'none',
              borderRadius: 6,
              padding: '4px 10px',
              fontSize: 11,
              cursor: loadingHooks ? 'not-allowed' : 'pointer',
            }}
          >
            {loadingHooks ? 'Generating…' : hooks.length ? 'Regenerate' : '✨ Generate 3'}
          </button>
        </div>
        <p style={{ fontSize: 11, color: '#94a3b8', margin: '0 0 10px' }}>
          The first 2 s decide retention. Pick the hook that best fits your story.
        </p>
        {hooks.length === 0 && !loadingHooks && (
          <div style={{ fontSize: 12, color: '#64748b', textAlign: 'center', padding: '12px 0' }}>
            No hooks yet — click Generate.
          </div>
        )}
        {hooks.map((h, i) => (
          <div
            key={i}
            onClick={() => setSelectedHook(i === selectedHook ? null : i)}
            style={{
              border: `1px solid ${i === selectedHook ? styleColors[h.style] : '#374151'}`,
              borderRadius: 8,
              padding: '8px 10px',
              marginBottom: 6,
              cursor: 'pointer',
              background: i === selectedHook ? 'rgba(99,102,241,0.08)' : '#1e293b',
              transition: 'border-color 0.15s',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
              <span style={{
                fontSize: 10,
                fontWeight: 600,
                color: styleColors[h.style],
                textTransform: 'uppercase',
                letterSpacing: 0.5,
              }}>{h.label}</span>
              {i === selectedHook && (
                <span style={{ fontSize: 10, color: '#6ee7b7', marginLeft: 'auto' }}>✓ Selected</span>
              )}
            </div>
            <div style={{ fontSize: 13, color: '#e2e8f0', lineHeight: 1.4 }}>{h.text}</div>
            {i === selectedHook && (
              <button
                onClick={(e) => { e.stopPropagation(); copy(h.text, `hook-${i}`); }}
                style={{
                  marginTop: 6, background: 'transparent', border: '1px solid #475569',
                  borderRadius: 4, color: '#94a3b8', fontSize: 10, padding: '2px 8px', cursor: 'pointer',
                }}
              >
                {copiedField === `hook-${i}` ? 'Copied!' : 'Copy'}
              </button>
            )}
          </div>
        ))}
      </section>

      {/* ── Social Metadata ── */}
      <section>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
          <span style={{ fontWeight: 600, fontSize: 13, color: '#e2e8f0' }}>Social Metadata</span>
          <button
            onClick={handleGenerateSocial}
            disabled={loadingSocial}
            style={{
              background: loadingSocial ? '#374151' : '#10b981',
              color: '#fff',
              border: 'none',
              borderRadius: 6,
              padding: '4px 10px',
              fontSize: 11,
              cursor: loadingSocial ? 'not-allowed' : 'pointer',
            }}
          >
            {loadingSocial ? 'Generating…' : social ? 'Regenerate' : '✨ Generate'}
          </button>
        </div>
        <p style={{ fontSize: 11, color: '#94a3b8', margin: '0 0 10px' }}>
          AI-generated title, description and hashtags for Shorts, Reels and YouTube.
        </p>
        {!social && !loadingSocial && (
          <div style={{ fontSize: 12, color: '#64748b', textAlign: 'center', padding: '12px 0' }}>
            No metadata yet — click Generate.
          </div>
        )}
        {social && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <MetadataField
              label="Title"
              value={social.title}
              onCopy={() => copy(social.title, 'title')}
              copied={copiedField === 'title'}
            />
            <MetadataField
              label="Description"
              value={social.description}
              onCopy={() => copy(social.description, 'desc')}
              copied={copiedField === 'desc'}
              multiline
            />
            <MetadataField
              label="Thumbnail Text"
              value={social.thumbnailTextSuggestion}
              onCopy={() => copy(social.thumbnailTextSuggestion, 'thumb')}
              copied={copiedField === 'thumb'}
            />
            <div>
              <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 4 }}>Hashtags</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                {social.hashtags.map((tag, i) => (
                  <span
                    key={i}
                    onClick={() => copy(`#${tag}`, `tag-${i}`)}
                    style={{
                      background: copiedField === `tag-${i}` ? '#064e3b' : '#1e3a5f',
                      color: copiedField === `tag-${i}` ? '#6ee7b7' : '#93c5fd',
                      borderRadius: 4,
                      padding: '2px 7px',
                      fontSize: 11,
                      cursor: 'pointer',
                    }}
                  >
                    #{tag}
                  </span>
                ))}
              </div>
              <button
                onClick={() => copy(social.hashtags.map(t => `#${t}`).join(' '), 'all-tags')}
                style={{
                  marginTop: 6, background: 'transparent', border: '1px solid #475569',
                  borderRadius: 4, color: '#94a3b8', fontSize: 10, padding: '2px 8px', cursor: 'pointer',
                }}
              >
                {copiedField === 'all-tags' ? 'Copied!' : 'Copy All Hashtags'}
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};

const MetadataField: React.FC<{
  label: string;
  value: string;
  onCopy: () => void;
  copied: boolean;
  multiline?: boolean;
}> = ({ label, value, onCopy, copied, multiline }) => (
  <div style={{ background: '#1e293b', borderRadius: 6, padding: '7px 10px' }}>
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 3 }}>
      <span style={{ fontSize: 10, color: '#94a3b8', fontWeight: 600 }}>{label}</span>
      <button
        onClick={onCopy}
        style={{
          background: 'transparent', border: '1px solid #374151', borderRadius: 4,
          color: copied ? '#6ee7b7' : '#94a3b8', fontSize: 10, padding: '1px 7px', cursor: 'pointer',
        }}
      >
        {copied ? 'Copied!' : 'Copy'}
      </button>
    </div>
    <div style={{
      fontSize: 12,
      color: '#e2e8f0',
      lineHeight: 1.5,
      whiteSpace: multiline ? 'pre-wrap' : 'nowrap',
      overflow: 'hidden',
      textOverflow: multiline ? undefined : 'ellipsis',
    }}>
      {value}
    </div>
  </div>
);
