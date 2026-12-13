import React, { useCallback, useEffect, useState } from 'react';
import {
  fixStoryAudio,
  getStoryQualityReport,
  type QualityIssue,
  type QualitySeverity,
  type StoryQualityReport,
} from '../../services/editor.service';
import { AlertTriangleIcon, CheckIcon } from '../common/Icons';

interface QualityCheckPanelProps {
  storyId: string;
  onSummaryChange?: (summary: { errors: number; warnings: number; loading: boolean }) => void;
}

const SEVERITY_COLOR: Record<QualitySeverity, string> = {
  error: '#f87171',
  warn: '#fbbf24',
  info: '#94a3b8',
};
const SEVERITY_LABEL: Record<QualitySeverity, string> = { error: 'Must fix', warn: 'Should fix', info: 'Note' };

const FIX_LABEL: Record<string, string> = {
  normalize: 'Fix volume',
  trim: 'Trim silence',
  regenerate: 'Re-voice scene',
};
const FIX_HINT: Record<string, string> = {
  generate_background: 'Generate it in Backgrounds.',
  edit_scene: 'Edit this in the scene.',
};

type AudioAction = 'normalize' | 'trim' | 'regenerate';

const IssueRow: React.FC<{
  issue: QualityIssue;
  label?: string;
  busy: boolean;
  onFix?: (action: AudioAction) => void;
}> = ({ issue, label, busy, onFix }) => {
  const audioFix = issue.fix && FIX_LABEL[issue.fix] ? (issue.fix as AudioAction) : null;
  return (
    <li style={{ display: 'flex', gap: 8, alignItems: 'flex-start', padding: '4px 0' }}>
      <span
        style={{ flex: '0 0 auto', marginTop: 5, width: 8, height: 8, borderRadius: '50%', background: SEVERITY_COLOR[issue.severity] }}
        aria-label={SEVERITY_LABEL[issue.severity]}
        title={SEVERITY_LABEL[issue.severity]}
      />
      <span style={{ flex: 1, lineHeight: 1.4 }}>
        {label && <strong>{label}: </strong>}
        {issue.message}
        {issue.fix && FIX_HINT[issue.fix] && (
          <span style={{ color: 'var(--ed-text-muted)' }}> {FIX_HINT[issue.fix]}</span>
        )}
      </span>
      {audioFix && onFix && (
        <button type="button" className="ed-tool-btn" style={{ flex: '0 0 auto' }} disabled={busy} onClick={() => onFix(audioFix)}>
          {FIX_LABEL[audioFix]}
        </button>
      )}
    </li>
  );
};

export const QualityCheckPanel: React.FC<QualityCheckPanelProps> = ({ storyId, onSummaryChange }) => {
  const [report, setReport] = useState<StoryQualityReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(true);

  const runCheck = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setReport(await getStoryQualityReport(storyId));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [storyId]);

  useEffect(() => {
    void runCheck();
  }, [runCheck]);

  useEffect(() => {
    onSummaryChange?.({ errors: report?.summary.errors ?? 0, warnings: report?.summary.warnings ?? 0, loading });
  }, [report, loading, onSummaryChange]);

  const applyFix = async (refs: string[], action: AudioAction) => {
    if (refs.length === 0) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fixStoryAudio(storyId, refs, action);
      const failed = res.results.filter((r) => !r.success);
      setNotice(
        failed.length === 0
          ? `${FIX_LABEL[action]}: done for ${res.results.length} clip(s).`
          : `${FIX_LABEL[action]}: ${res.results.length - failed.length} done, ${failed.length} failed (${failed[0].error}).`,
      );
      await runCheck();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const clipsWithFix = (fix: AudioAction) =>
    report ? report.scenes.flatMap((s) => s.clips.filter((c) => c.issues.some((i) => i.fix === fix)).map((c) => c.ref)) : [];
  const volumeRefs = clipsWithFix('normalize');
  const trimRefs = clipsWithFix('trim');

  const s = report?.summary;
  const scenesWithIssues = report?.scenes.filter((sc) => sc.issues.length > 0 || sc.clips.some((c) => c.issues.length > 0)) ?? [];
  const allClear = report && s && s.errors === 0 && s.warnings === 0 && s.infos === 0;

  return (
    <div className="ed-field-group" style={{ border: '1px solid var(--ed-border)', borderRadius: 8, padding: 10, gap: 8 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <label className="ed-field-label" style={{ margin: 0, flex: 1 }}>Quality Check</label>
        {s && !loading && (
          <span style={{ fontSize: 12, color: 'var(--ed-text-muted)' }}>
            <span style={{ color: SEVERITY_COLOR.error }}>{s.errors} must fix</span>
            {' · '}
            <span style={{ color: SEVERITY_COLOR.warn }}>{s.warnings} should fix</span>
            {' · '}
            {s.clipsChecked} voice clips checked
          </span>
        )}
        <button type="button" className="ed-tool-btn" onClick={() => void runCheck()} disabled={loading || busy}>
          {loading ? 'Checking…' : 'Check again'}
        </button>
        {report && !allClear && (
          <button type="button" className="ed-tool-btn" onClick={() => setExpanded((v) => !v)} aria-expanded={expanded}>
            {expanded ? 'Hide' : 'Show'}
          </button>
        )}
      </div>

      {loading && !report && <small style={{ color: 'var(--ed-text-muted)' }}>Measuring loudness, silence and peaks in every voice clip…</small>}
      {error && (
        <div className="ed-warning-box" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <AlertTriangleIcon size={14} />
          <span>{error}</span>
        </div>
      )}
      {notice && <small style={{ color: 'var(--ed-text-muted)' }}>{notice}</small>}

      {allClear && (
        <small style={{ display: 'flex', gap: 6, alignItems: 'center', color: '#4ade80' }}>
          <CheckIcon size={14} color="#4ade80" /> No problems found.
        </small>
      )}

      {report && !allClear && expanded && (
        <>
          {(volumeRefs.length > 1 || trimRefs.length > 1) && (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {volumeRefs.length > 1 && (
                <button type="button" className="ed-tool-btn" disabled={busy} onClick={() => void applyFix(volumeRefs, 'normalize')}>
                  {busy ? 'Working…' : `Fix volume on all ${volumeRefs.length} clips`}
                </button>
              )}
              {trimRefs.length > 1 && (
                <button type="button" className="ed-tool-btn" disabled={busy} onClick={() => void applyFix(trimRefs, 'trim')}>
                  {busy ? 'Working…' : `Trim silence on all ${trimRefs.length} clips`}
                </button>
              )}
            </div>
          )}

          <div style={{ maxHeight: 260, overflowY: 'auto', fontSize: 12.5 }}>
            {report.story.length > 0 && (
              <ul style={{ listStyle: 'none', margin: '0 0 6px', padding: 0 }}>
                {report.story.map((issue) => (
                  <IssueRow key={issue.code} issue={issue} label="Whole video" busy={busy} />
                ))}
              </ul>
            )}
            {scenesWithIssues.map((scene) => (
              <div key={scene.sceneId} style={{ marginBottom: 6 }}>
                <div style={{ fontWeight: 600 }}>Scene {scene.number}: {scene.title}</div>
                <ul style={{ listStyle: 'none', margin: 0, padding: '0 0 0 4px' }}>
                  {scene.issues.map((issue, i) => (
                    <IssueRow
                      key={`s-${i}`}
                      issue={issue}
                      busy={busy}
                      onFix={(action) => void applyFix([`${scene.sceneId}:narration`], action)}
                    />
                  ))}
                  {scene.clips.flatMap((clip) =>
                    clip.issues.map((issue, i) => (
                      <IssueRow
                        key={`${clip.ref}-${i}`}
                        issue={issue}
                        label={clip.label}
                        busy={busy}
                        onFix={(action) => void applyFix([clip.ref], action)}
                      />
                    )),
                  )}
                </ul>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
};
