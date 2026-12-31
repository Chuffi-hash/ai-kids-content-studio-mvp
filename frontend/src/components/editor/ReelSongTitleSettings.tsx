import React, { useEffect, useRef, useState } from 'react';
import { getStoryProductionConfig, updateStoryProductionConfig } from '../../services/editor.service';
import { seriesRulesForTemplate } from './productionOptions';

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
  const [clipVolume, setClipVolume] = useState(0);
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const loadedRef = useRef(false);

  useEffect(() => {
    if (!storyId) return;
    let cancelled = false;
    getStoryProductionConfig(storyId)
      .then(({ config }) => {
        if (cancelled) return;
        const rs: any = config.renderSettings || {};
        setTemplateId(typeof rs.templateId === 'string' ? rs.templateId : null);
        const devotional = rs.templateId === 'devotional' || rs.templateId === 'epic-photoreal';
        if (rs.titleOverlay && typeof rs.titleOverlay.text === 'string') setTitle(rs.titleOverlay.text);
        else if (rs.titleOverlay === undefined && devotional) setTitle(storyTitle || '');
        setSongStartSec(String(Math.round((Number(rs.musicStartMs) || 0) / 100) / 10));
        setFadeSec(
          typeof rs.musicFadeOutMs === 'number'
            ? String(rs.musicFadeOutMs / 1000)
            : devotional ? '1.5' : '',
        );
        setClipVolume(
          typeof rs.clipVolume === 'number' && Number.isFinite(rs.clipVolume)
            ? Math.max(0, Math.min(1, rs.clipVolume))
            : 0,
        );
        loadedRef.current = true;
      })
      .catch(() => { loadedRef.current = true; });
    return () => { cancelled = true; };
  }, [storyId, storyTitle]);

  const save = async (clipVolumeOverride?: number) => {
    if (!storyId || !loadedRef.current) return;
    setStatus('saving');
    try {
      const startMs = Math.max(0, Math.round((parseFloat(songStartSec) || 0) * 1000));
      const fade = parseFloat(fadeSec);
      await updateStoryProductionConfig(storyId, {
        renderSettings: {
          titleOverlay: title.trim() ? { text: title.trim() } : null,
          musicStartMs: startMs,
          clipVolume: clipVolumeOverride ?? clipVolume,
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
        onBlur={() => save()}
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
            onBlur={() => save()}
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
            onBlur={() => save()}
            style={inputStyle}
          />
        </div>
      </div>
      <div style={{ marginTop: 12 }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={clipVolume > 0}
            onChange={(e) => {
              const next = e.target.checked ? 1 : 0;
              setClipVolume(next);
              save(next);
            }}
          />
          <span>Keep clip sound (imported/Flow clips' own audio)</span>
        </label>
        {clipVolume > 0 && (
          <div style={{ marginTop: 8 }}>
            <div className="ed-field-label">Clip sound volume ({Math.round(clipVolume * 100)}%)</div>
            <input
              type="range"
              className="ed-inspector-slider"
              min="0.05"
              max="1"
              step="0.05"
              value={clipVolume}
              onChange={(e) => setClipVolume(parseFloat(e.target.value))}
              onMouseUp={() => save()}
              onTouchEnd={() => save()}
              style={{ marginTop: 6, width: '100%' }}
            />
          </div>
        )}
        <div style={{ fontSize: 11, color: 'var(--ed-text-muted, #94a3b8)', marginTop: 4, lineHeight: 1.4 }}>
          Off = song/voices only (default for devotional reels). On = clip sound mixes
          with the song in preview and export.
        </div>
      </div>
      {(() => {
        const rules = seriesRulesForTemplate(templateId);
        if (!rules) return null;
        const listStyle: React.CSSProperties = { margin: '4px 0 0', paddingLeft: 16, lineHeight: 1.5 };
        return (
          <div
            data-testid="epic-series-rules"
            style={{
              marginTop: 14, padding: '10px 12px', borderRadius: 8, fontSize: 11,
              border: '1px solid var(--ed-border, #334155)',
              background: 'var(--ed-input-bg, #0f172a)',
              color: 'var(--ed-text-muted, #94a3b8)',
            }}
          >
            <div style={{ fontWeight: 600, color: 'inherit' }}>
              Series rules auto-applied (Photoreal Epic)
            </div>
            <div style={{ marginTop: 8, fontWeight: 600 }}>Song rules — our own epic theme</div>
            <ul style={listStyle}>
              {rules.song.map((rule) => <li key={rule}>{rule}</li>)}
            </ul>
            <div style={{ marginTop: 8, fontWeight: 600 }}>Video rules</div>
            <ul style={listStyle}>
              {rules.video.map((rule) => <li key={rule}>{rule}</li>)}
            </ul>
          </div>
        );
      })()}
      {status !== 'idle' && (
        <div style={{ fontSize: 11, marginTop: 6, color: status === 'error' ? '#ef4444' : 'var(--ed-text-muted, #94a3b8)' }}>
          {status === 'saving' ? 'Saving…' : status === 'saved' ? 'Saved' : 'Could not save'}
        </div>
      )}
    </div>
  );
};

export default ReelSongTitleSettings;
