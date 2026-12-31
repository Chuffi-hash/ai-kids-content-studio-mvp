import React, { useEffect, useRef, useState } from 'react';
import { getStoryProductionConfig, updateStoryProductionConfig } from '../../services/editor.service';

interface Props {
  storyId?: string;
  storyTitle?: string;
  /** Called after a save so the preview can refresh. */
  onSaved?: () => void;
}

/**
 * One title over the whole video + where the song starts.
 * Saved in productionConfig.renderSettings (titleOverlay, musicStartMs, musicFadeOutMs).
 * Devotional reels show the story title by default; clearing the box turns the title off.
 */
export const ReelSongTitleSettings: React.FC<Props> = ({ storyId, storyTitle, onSaved }) => {
  const [title, setTitle] = useState('');
  const [songStartSec, setSongStartSec] = useState('0');
  const [fadeSec, setFadeSec] = useState('');
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const loadedRef = useRef(false);

  useEffect(() => {
    if (!storyId) return;
    let cancelled = false;
    getStoryProductionConfig(storyId)
      .then(({ config }) => {
        if (cancelled) return;
        const rs: any = config.renderSettings || {};
        const devotional = rs.templateId === 'devotional' || rs.templateId === 'epic-photoreal';
        if (rs.titleOverlay && typeof rs.titleOverlay.text === 'string') setTitle(rs.titleOverlay.text);
        else if (rs.titleOverlay === undefined && devotional) setTitle(storyTitle || '');
        setSongStartSec(String(Math.round((Number(rs.musicStartMs) || 0) / 100) / 10));
        setFadeSec(
          typeof rs.musicFadeOutMs === 'number'
            ? String(rs.musicFadeOutMs / 1000)
            : devotional ? '1.5' : '',
        );
        loadedRef.current = true;
      })
      .catch(() => { loadedRef.current = true; });
    return () => { cancelled = true; };
  }, [storyId, storyTitle]);

  const save = async () => {
    if (!storyId || !loadedRef.current) return;
    setStatus('saving');
    try {
      const startMs = Math.max(0, Math.round((parseFloat(songStartSec) || 0) * 1000));
      const fade = parseFloat(fadeSec);
      await updateStoryProductionConfig(storyId, {
        renderSettings: {
          titleOverlay: title.trim() ? { text: title.trim() } : null,
          musicStartMs: startMs,
          ...(Number.isFinite(fade) && fade >= 0 ? { musicFadeOutMs: Math.round(fade * 1000) } : {}),
        } as any,
      });
      setStatus('saved');
      onSaved?.();
    } catch {
      setStatus('error');
    }
  };

  const inputStyle: React.CSSProperties = {
    width: '100%', marginTop: 6, padding: '6px 8px', borderRadius: 6,
    border: '1px solid var(--ed-border, #334155)', background: 'var(--ed-input-bg, #0f172a)',
    color: 'inherit', fontSize: 12,
  };

  return (
    <div style={{ marginTop: 16 }} data-testid="reel-song-title-settings">
      <label className="ed-field-label" htmlFor="reel-title-input">Reel title (shown on top, whole video)</label>
      <input
        id="reel-title-input"
        type="text"
        maxLength={120}
        placeholder="e.g. संजीवनी की रात 🙏"
        value={title}
        onChange={(e) => { setTitle(e.target.value); setStatus('idle'); }}
        onBlur={save}
        style={inputStyle}
      />
      <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
        <div style={{ flex: 1 }}>
          <label className="ed-field-label" htmlFor="song-start-input">Song start (s)</label>
          <input
            id="song-start-input"
            type="number" min={0} step={0.5}
            value={songStartSec}
            onChange={(e) => { setSongStartSec(e.target.value); setStatus('idle'); }}
            onBlur={save}
            style={inputStyle}
          />
        </div>
        <div style={{ flex: 1 }}>
          <label className="ed-field-label" htmlFor="song-fade-input">Fade out (s)</label>
          <input
            id="song-fade-input"
            type="number" min={0} max={10} step={0.5}
            placeholder="none"
            value={fadeSec}
            onChange={(e) => { setFadeSec(e.target.value); setStatus('idle'); }}
            onBlur={save}
            style={inputStyle}
          />
        </div>
      </div>
      {status !== 'idle' && (
        <div style={{ fontSize: 11, marginTop: 6, color: status === 'error' ? '#ef4444' : 'var(--ed-text-muted, #94a3b8)' }}>
          {status === 'saving' ? 'Saving…' : status === 'saved' ? 'Saved' : 'Could not save'}
        </div>
      )}
    </div>
  );
};

export default ReelSongTitleSettings;
