import React, { useState, useRef } from 'react';
import {
  generateOverlayPrompt,
  generateOverlayStill,
  importOverlayAsset,
  OverlayAsset,
  OverlayAspectRatio,
  OverlayKind,
} from '../../services/overlay-asset.service';

interface Props {
  storyId?: string;
  onCreated?: (asset: OverlayAsset) => void;
  onClose?: () => void;
}

type Step = 'describe' | 'prompt' | 'generating' | 'done';

export function CreateOverlayPanel({ storyId, onCreated, onClose }: Props) {
  const [description, setDescription] = useState('');
  const [kind, setKind] = useState<OverlayKind>('still');
  const [aspectRatio, setAspectRatio] = useState<OverlayAspectRatio>('1:1');
  const [loop, setLoop] = useState(true);
  const [durationSeconds, setDurationSeconds] = useState(3);
  const [flowPrompt, setFlowPrompt] = useState('');
  const [step, setStep] = useState<Step>('describe');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [dropActive, setDropActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  async function handleGeneratePrompt() {
    if (!description.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const result = await generateOverlayPrompt({
        description,
        kind,
        loop: kind === 'animated' ? loop : undefined,
        durationSeconds: kind === 'animated' ? durationSeconds : undefined,
      });
      setFlowPrompt(result.flowPrompt);
      setStep('prompt');
    } catch (err: any) {
      setError(err?.message || 'Failed to generate prompt');
    } finally {
      setBusy(false);
    }
  }

  async function handleGenerateStill() {
    if (!flowPrompt.trim()) return;
    setBusy(true);
    setError(null);
    setStep('generating');
    try {
      const asset = await generateOverlayStill({
        flowPrompt,
        name: description.slice(0, 60) || 'Generated overlay',
        storyId,
        aspectRatio,
      });
      setStep('done');
      onCreated?.(asset);
    } catch (err: any) {
      setError(err?.message || 'Generation failed');
      setStep('prompt');
    } finally {
      setBusy(false);
    }
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(flowPrompt);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {}
  }

  async function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    setDropActive(false);
    const file = e.dataTransfer.files[0];
    if (file) await importFile(file);
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) await importFile(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  async function importFile(file: File) {
    setBusy(true);
    setError(null);
    try {
      const asset = await importOverlayAsset(file, {
        name: description.slice(0, 60) || file.name,
        storyId,
        tags: ['flow-import'],
      });
      setStep('done');
      onCreated?.(asset);
    } catch (err: any) {
      setError(err?.message || 'Import failed');
    } finally {
      setBusy(false);
    }
  }

  const panelStyle: React.CSSProperties = {
    background: 'var(--surface-elevated, #1e2130)',
    border: '1px solid var(--border, #2d3148)',
    borderRadius: 12,
    padding: 20,
    display: 'flex',
    flexDirection: 'column',
    gap: 14,
  };

  const labelStyle: React.CSSProperties = {
    fontSize: 11,
    fontWeight: 600,
    color: 'var(--text-muted, #9ca3af)',
    textTransform: 'uppercase',
    letterSpacing: '0.06em',
    marginBottom: 4,
  };

  const inputStyle: React.CSSProperties = {
    width: '100%',
    background: 'var(--surface, #161829)',
    border: '1px solid var(--border, #2d3148)',
    borderRadius: 6,
    color: 'var(--text, #e2e8f0)',
    padding: '8px 10px',
    fontSize: 13,
    boxSizing: 'border-box',
    resize: 'vertical' as const,
  };

  const btnPrimary: React.CSSProperties = {
    padding: '8px 16px',
    borderRadius: 7,
    border: 'none',
    background: 'var(--accent, #6366f1)',
    color: '#fff',
    fontWeight: 600,
    fontSize: 13,
    cursor: busy ? 'not-allowed' : 'pointer',
    opacity: busy ? 0.6 : 1,
  };

  const btnSecondary: React.CSSProperties = {
    padding: '8px 14px',
    borderRadius: 7,
    border: '1px solid var(--border, #2d3148)',
    background: 'transparent',
    color: 'var(--text, #e2e8f0)',
    fontWeight: 500,
    fontSize: 13,
    cursor: 'pointer',
  };

  if (step === 'done') {
    return (
      <div style={panelStyle}>
        <div style={{ color: 'var(--text, #e2e8f0)', fontSize: 14, fontWeight: 600 }}>Overlay added to library</div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button style={btnPrimary} onClick={() => { setStep('describe'); setFlowPrompt(''); setDescription(''); setError(null); }}>
            Create another
          </button>
          {onClose && <button style={btnSecondary} onClick={onClose}>Close</button>}
        </div>
      </div>
    );
  }

  return (
    <div style={panelStyle}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontWeight: 700, fontSize: 14, color: 'var(--text, #e2e8f0)' }}>Create Overlay</span>
        {onClose && (
          <button style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted, #9ca3af)', fontSize: 18, lineHeight: 1 }} onClick={onClose}>
            ×
          </button>
        )}
      </div>

      {/* Kind toggle */}
      <div>
        <div style={labelStyle}>Type</div>
        <div style={{ display: 'flex', gap: 8 }}>
          {(['still', 'animated'] as OverlayKind[]).map((k) => (
            <button
              key={k}
              onClick={() => setKind(k)}
              style={{
                ...btnSecondary,
                background: kind === k ? 'var(--accent, #6366f1)' : 'transparent',
                color: kind === k ? '#fff' : 'var(--text, #e2e8f0)',
                border: kind === k ? '1px solid var(--accent, #6366f1)' : '1px solid var(--border, #2d3148)',
              }}
            >
              {k === 'still' ? 'Still (PNG)' : 'Animated (video)'}
            </button>
          ))}
        </div>
      </div>

      {/* Description */}
      <div>
        <div style={labelStyle}>Description</div>
        <textarea
          style={{ ...inputStyle, minHeight: 68 }}
          placeholder={kind === 'still' ? 'e.g. a glowing golden star on transparent background' : 'e.g. sparkling confetti falling, colourful, looping'}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          disabled={busy}
        />
      </div>

      {/* Animated options */}
      {kind === 'animated' && (
        <div style={{ display: 'flex', gap: 12 }}>
          <div style={{ flex: 1 }}>
            <div style={labelStyle}>Duration (s)</div>
            <input
              type="number" min={1} max={30} step={1}
              style={{ ...inputStyle, width: '100%' }}
              value={durationSeconds}
              onChange={(e) => setDurationSeconds(Number(e.target.value))}
              disabled={busy}
            />
          </div>
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 13, color: 'var(--text, #e2e8f0)', paddingBottom: 2 }}>
              <input type="checkbox" checked={loop} onChange={(e) => setLoop(e.target.checked)} disabled={busy} />
              Loop
            </label>
          </div>
        </div>
      )}

      {/* Aspect ratio (still only) */}
      {kind === 'still' && (
        <div>
          <div style={labelStyle}>Aspect ratio</div>
          <select style={inputStyle} value={aspectRatio} onChange={(e) => setAspectRatio(e.target.value as OverlayAspectRatio)} disabled={busy}>
            {(['1:1', '16:9', '9:16', '4:3', '3:4', '4:5'] as OverlayAspectRatio[]).map((r) => (
              <option key={r} value={r}>{r}</option>
            ))}
          </select>
        </div>
      )}

      {/* Generate prompt button */}
      <button style={btnPrimary} onClick={handleGeneratePrompt} disabled={busy || !description.trim()}>
        {busy && step === 'describe' ? 'Writing prompt…' : 'Write AI prompt'}
      </button>

      {/* Prompt display */}
      {(step === 'prompt' || step === 'generating') && flowPrompt && (
        <div>
          <div style={labelStyle}>Flow prompt</div>
          <div style={{ position: 'relative' }}>
            <textarea
              style={{ ...inputStyle, minHeight: 80, paddingRight: 70 }}
              value={flowPrompt}
              onChange={(e) => setFlowPrompt(e.target.value)}
              disabled={busy}
            />
            <button
              onClick={handleCopy}
              style={{
                position: 'absolute', right: 8, top: 8,
                padding: '3px 10px', fontSize: 11, borderRadius: 5,
                background: copied ? '#22c55e' : 'var(--surface-elevated, #1e2130)',
                border: '1px solid var(--border, #2d3148)',
                color: 'var(--text, #e2e8f0)',
                cursor: 'pointer',
              }}
            >
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>

          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            {kind === 'still' ? (
              <button style={btnPrimary} onClick={handleGenerateStill} disabled={busy}>
                {step === 'generating' ? 'Generating…' : 'Generate with Gemini'}
              </button>
            ) : (
              <a
                href="https://labs.google/flow"
                target="_blank"
                rel="noopener noreferrer"
                style={{ ...btnPrimary, textDecoration: 'none', display: 'inline-block' }}
              >
                Open Google Flow
              </a>
            )}
          </div>
        </div>
      )}

      {/* Drop zone (animated: import downloaded clip) */}
      {step === 'prompt' && kind === 'animated' && (
        <div>
          <div style={labelStyle}>Import downloaded clip</div>
          <div
            onDragOver={(e) => { e.preventDefault(); setDropActive(true); }}
            onDragLeave={() => setDropActive(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            style={{
              border: `2px dashed ${dropActive ? 'var(--accent, #6366f1)' : 'var(--border, #2d3148)'}`,
              borderRadius: 8,
              padding: '18px 12px',
              textAlign: 'center',
              color: 'var(--text-muted, #9ca3af)',
              fontSize: 12,
              cursor: 'pointer',
              transition: 'border-color 0.15s',
              background: dropActive ? 'rgba(99,102,241,0.06)' : 'transparent',
            }}
          >
            {busy ? 'Importing…' : 'Drop the downloaded .mp4 or .webm here, or click to browse'}
          </div>
          <input ref={fileInputRef} type="file" accept=".mp4,.webm,.gif,.png,.webp" style={{ display: 'none' }} onChange={handleFileChange} />
        </div>
      )}

      {error && (
        <div style={{ padding: '8px 12px', background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)', borderRadius: 6, color: '#f87171', fontSize: 12 }}>
          {error}
        </div>
      )}
    </div>
  );
}
