import React, { useEffect, useRef, useState } from 'react';
import {
  FlowWorkerJob,
  FlowWorkerSession,
  closeFlowWorkerSession,
  createFlowCharacterJob,
  getFlowCharacterJob,
  getFlowWorkerSession,
  openFlowWorkerSession,
  prepareFlowCharacterJob,
  requestFlowCharacterGeneration,
  retryFlowCharacterAssetRegistration,
} from '../../services/googleFlowWorker.service';
import { useGoogleFlowConnection } from '../../context/useGoogleFlowConnection';
import './GoogleFlowCharacterPanel.css';

function useOptionalGoogleFlowConnection() {
  try {
    return useGoogleFlowConnection();
  } catch {
    return null;
  }
}

interface GoogleFlowCharacterPanelProps {
  characterId: string;
  characterName: string;
  characterDescription?: string;
  species?: string;
  clothing?: string;
  artStyle?: string;
  onImported?: () => void;
  workerUrl?: string;
  onWorkerUrlChange?: (url: string) => void;
  workerToken?: string;
  onWorkerTokenChange?: (token: string) => void;
  projectUrl?: string;
  onProjectUrlChange?: (url: string) => void;
  session?: FlowWorkerSession | null;
  onSessionChange?: (session: FlowWorkerSession | null) => void;
}

const VIEW_OPTIONS = [
  { value: 'front', label: 'Front' },
  { value: 'front-left', label: 'Front-left (toward image-left)' },
  { value: 'front-right', label: 'Front-right (toward image-right)' },
  { value: 'left', label: 'Left profile (facing image-left)' },
  { value: 'right', label: 'Right profile (facing image-right)' },
  { value: 'back-left', label: 'Back-left three-quarter' },
  { value: 'back-right', label: 'Back-right three-quarter' },
  { value: 'back', label: 'Back' },
];

const TERMINAL_STATUSES = new Set(['completed', 'cancelled', 'failed']);
const POLLING_STATUSES = new Set([
  'generation_submitted',
  'agent_prompt_submitted',
  'generating',
  'output_detected',
  'downloading',
  'awaiting_download',
  'awaiting_manual_generate',
  'importing',
]);

export default function GoogleFlowCharacterPanel({
  characterId,
  characterName,
  characterDescription = '',
  species = '',
  clothing = '',
  artStyle = '2D cartoon',
  onImported,
  workerUrl: propWorkerUrl,
  onWorkerUrlChange,
  workerToken: propWorkerToken,
  onWorkerTokenChange,
  projectUrl: propProjectUrl,
  onProjectUrlChange,
  session: propSession,
  onSessionChange,
}: GoogleFlowCharacterPanelProps) {
  const flowContext = useOptionalGoogleFlowConnection();

  const [internalWorkerUrl, setInternalWorkerUrl] = useState('http://127.0.0.1:4177');
  const [internalProjectUrl, setInternalProjectUrl] = useState('');
  const [internalSession, setInternalSession] = useState<FlowWorkerSession | null>(null);

  const workerUrl = propWorkerUrl !== undefined ? propWorkerUrl : (flowContext?.workerUrl || internalWorkerUrl);
  const setWorkerUrl = (url: string) => {
    setInternalWorkerUrl(url);
    flowContext?.setWorkerUrl(url);
    onWorkerUrlChange?.(url);
  };

  const projectUrl = propProjectUrl !== undefined ? propProjectUrl : (flowContext?.selectedProjectUrl || internalProjectUrl);
  const setProjectUrl = (url: string) => {
    setInternalProjectUrl(url);
    flowContext?.setSelectedProjectUrl(url);
    onProjectUrlChange?.(url);
  };

  const session = propSession !== undefined ? propSession : (flowContext?.session !== undefined ? flowContext.session : internalSession);
  const setSession = (
    value:
      | FlowWorkerSession
      | null
      | ((prev: FlowWorkerSession | null) => FlowWorkerSession | null),
  ) => {
    const next = typeof value === 'function' ? value(session) : value;
    setInternalSession(next);
    flowContext?.setSession(next);
    onSessionChange?.(next);
  };

  const [view, setView] = useState('front');
  const [additionalInstructions, setAdditionalInstructions] = useState('');
  const [isMasterReference, setIsMasterReference] = useState(true);
  const [job, setJob] = useState<FlowWorkerJob | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [referenceConfirmed, setReferenceConfirmed] = useState(false);
  const [generationConfirmed, setGenerationConfirmed] = useState(false);
  const importedJobRef = useRef<string | null>(null);

  const jobBelongsToCurrentCharacter = job?.characterId === characterId;
  const activeJob = job && !TERMINAL_STATUSES.has(job.status);
  const canPrepare = Boolean(
    (session?.canPrepareJob ?? (session?.browserRunning && session?.googleAuthenticated && session?.flowPageOpen)) &&
    !activeJob &&
    !busy &&
    Boolean(characterId)
  );
  const canGenerate = Boolean(
    jobBelongsToCurrentCharacter &&
      job?.status === 'prompt_ready' &&
      referenceConfirmed &&
      generationConfirmed &&
      !busy &&
      (session?.canGenerateJob ?? true),
  );

  useEffect(() => {
    if (!job?.id || !POLLING_STATUSES.has(job.status)) {
      return;
    }

    let stopped = false;
    let running = false;

    const poll = async () => {
      if (stopped || running) return;
      running = true;
      try {
        const latest = await getFlowCharacterJob(workerUrl, undefined, job.id);
        if (!stopped) setJob(latest);
      } catch (pollError: any) {
        if (!stopped) setError(pollError.message || 'Could not refresh the Flow job.');
      } finally {
        running = false;
      }
    };

    const timer = window.setInterval(poll, 2500);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [job?.id, job?.status, workerUrl]);

  useEffect(() => {
    if (job?.status === 'completed' && job.id !== importedJobRef.current) {
      importedJobRef.current = job.id;
      onImported?.();
    }
  }, [job?.id, job?.status, onImported]);

  useEffect(() => {
    setReferenceConfirmed(false);
    setGenerationConfirmed(false);
  }, [job?.id, job?.status]);

  const initialCharacterPrompt = [
    'CANONICAL CHARACTER MASTER — VIEW 1 OF 8.',
    `Create one reusable ${artStyle} animated character for a children's story studio.`,
    `Character name: ${characterName}.`,
    species ? `Species / category: ${species}.` : '',
    characterDescription ? `Canonical appearance and identity: ${characterDescription}.` : '',
    clothing ? `Exact clothing, colours and accessories: ${clothing}.` : '',
    'IDENTITY RULE: The supplied reference defines the character identity, not its camera angle. Preserve the same species, apparent age, face/head shape, eyes, hair or feathers, body proportions, silhouette, outfit, colours, footwear and distinctive features. Never modernize, de-age, humanize an animal, or redesign the subject.',
    'CAMERA RULE: Create a straight-on full-body FRONT view. Camera yaw 0 degrees and pitch 0 degrees. The face, head, shoulders, chest, hips, knees and feet all face directly toward the camera. Both eyes must be visible. Reconstruct the same identity from the front even if the supplied reference is a side or three-quarter view.',
    'POSE AND FRAMING: Neutral, natural balanced standing pose. Both arms and hands visible. Show the entire body from the top of the head to the bottom of both feet. Center the character and keep the full silhouette inside the frame.',
    'BACKGROUND AND STYLE: Plain clean light-neutral studio background, even soft lighting, and the same selected illustration style. No scenery or props.',
    'Generate exactly one character image. No text, labels, watermarks, extra characters, contact sheets, multiple angles, panels or turnaround sheets.'
  ].filter(Boolean).join('\n\n');

  async function handleCopyInitialPrompt() {
    setError(null);
    try {
      await navigator.clipboard.writeText(initialCharacterPrompt);
    } catch {
      setError('Clipboard access was blocked. Select and copy the setup prompt from the preview below.');
    }
  }

  async function handleOpenSession() {
    setBusy(true);
    setError(null);
    try {
      const result = await openFlowWorkerSession(workerUrl, undefined, projectUrl);
      setSession(result);
    } catch (openError: any) {
      setError(openError.message || 'Could not open Google Flow.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRefreshSession() {
    setBusy(true);
    setError(null);
    try {
      setSession(await getFlowWorkerSession(workerUrl, undefined));
      if (job) {
        setJob(await getFlowCharacterJob(workerUrl, undefined, job.id));
      }
    } catch (refreshError: any) {
      setError(refreshError.message || 'Could not refresh worker status.');
    } finally {
      setBusy(false);
    }
  }

  async function handleCloseSession() {
    setBusy(true);
    setError(null);
    try {
      setSession(await closeFlowWorkerSession(workerUrl, undefined));
    } catch (closeError: any) {
      setError(closeError.message || 'Could not close the Flow browser.');
    } finally {
      setBusy(false);
    }
  }

  async function handlePrepare() {
    if (!characterId || !characterName.trim()) {
      setError('Save this character in Character Studio before preparing a Flow job.');
      return;
    }

    setBusy(true);
    setError(null);
    setJob(null);
    try {
      const result = await createFlowCharacterJob(workerUrl, undefined, {
        characterId,
        characterName,
        view,
        projectUrl: projectUrl.trim() || undefined,
        assetType: view === 'front' && isMasterReference ? 'main' : 'custom',
        isMasterReference: view === 'front' && isMasterReference,
        additionalInstructions,
      });
      setJob(result);
      if (result.status === 'awaiting_manual_login' || result.status === 'awaiting_project_selection') {
        setSession((current) => current ? { ...current, message: result.message, state: result.status } : current);
      }
    } catch (prepareError: any) {
      setError(prepareError.message || 'Could not prepare the Flow prompt.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRetryPrepare() {
    if (!job) return;
    setBusy(true);
    setError(null);
    try {
      setJob(await prepareFlowCharacterJob(workerUrl, undefined, job.id));
    } catch (prepareError: any) {
      setError(prepareError.message || 'Could not prepare the Flow prompt.');
    } finally {
      setBusy(false);
    }
  }

  async function handleGenerate() {
    if (!job || !referenceConfirmed || !generationConfirmed) return;
    setBusy(true);
    setError(null);
    try {
      setJob(await requestFlowCharacterGeneration(workerUrl, undefined, job.id));
    } catch (generateError: any) {
      setError(generateError.message || 'Could not request Flow generation.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRefreshJob() {
    if (!job) return;
    setBusy(true);
    setError(null);
    try {
      setJob(await getFlowCharacterJob(workerUrl, undefined, job.id));
    } catch (refreshError: any) {
      setError(refreshError.message || 'Could not refresh the Flow job.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRetryImport() {
    if (!job) return;
    setBusy(true);
    setError(null);
    try {
      setJob(await retryFlowCharacterAssetRegistration(workerUrl, undefined, job.id));
    } catch (retryError: any) {
      setError(retryError.message || 'Could not register the downloaded asset.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="google-flow-panel">
      <div className="google-flow-panel-heading">
        <div>
          <h4>Google Flow character views</h4>
          <p>Generate real alternate-view artwork using your saved Flow character.</p>
        </div>
        <span className="google-flow-local-badge">Local browser worker</span>
      </div>

      <div className="google-flow-callout">
        <strong>One-time setup for a new Flow character</strong>
        <ol>
          <li>Start the local <code>flow-worker</code> process and open the Google Flow browser below.</li>
          <li>In Flow, open your project, select <strong>Characters → New Character</strong>, and paste the setup prompt below.</li>
          <li>Generate or upload 1–2 reference images, name the Flow character <strong>{characterName}</strong>, optionally add a voice, then select <strong>Done</strong>.</li>
          <li>For later views, prepare a job below and select the saved <code>@{characterName}</code> character from Flow's mention picker before confirming generation.</li>
        </ol>
        <button type="button" className="btn btn-secondary btn-sm" onClick={handleCopyInitialPrompt}>Copy initial character setup prompt</button>
        <details>
          <summary>Preview initial character prompt</summary>
          <pre>{initialCharacterPrompt}</pre>
        </details>
        <span>Character creation in Flow remains a manual step. The worker does not handle Google login, MFA, CAPTCHA or hidden Flow APIs.</span>
      </div>

      <div className="google-flow-fields">
        <label>
          Local worker URL
          <input
            value={workerUrl}
            onChange={(event) => setWorkerUrl(event.target.value)}
            spellCheck={false}
            placeholder="http://127.0.0.1:4177"
          />
        </label>
        <label className="google-flow-project-field">
          Google Flow project URL (optional)
          <input
            value={projectUrl}
            onChange={(event) => setProjectUrl(event.target.value)}
            spellCheck={false}
            placeholder="https://labs.google/fx/tools/flow"
          />
        </label>
      </div>

      <div className="google-flow-actions">
        <button type="button" className="btn btn-secondary btn-sm" onClick={handleOpenSession} disabled={busy}>
          {busy ? 'Working…' : 'Open Flow browser'}
        </button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={handleRefreshSession} disabled={busy}>
          Refresh session
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={handleCloseSession} disabled={busy || (!session?.connected && !session?.browserRunning)}>
          Close browser
        </button>
      </div>

      {session && (
        <div className="google-flow-status">
          <strong>Browser: {session.state}</strong>
          <span>{session.message}</span>
          {session.browserRunning && !session.googleAuthenticated && (
            <div style={{ marginTop: '6px', fontSize: '11px', color: '#f59e0b' }}>
              {session.googleSigninBlocked
                ? '⚠️ Google sign-in was blocked by Google. Complete sign-in in your standard browser or review network settings.'
                : '🔑 Google sign-in required in the visible Flow browser before prompt preparation is enabled.'}
            </div>
          )}
        </div>
      )}

      <div className="google-flow-job-form">
        <label>
          Artwork view
          <select value={view} onChange={(event) => setView(event.target.value)} disabled={Boolean(activeJob)}>
            {VIEW_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        </label>
        <label>
          Additional instructions (optional)
          <input
            value={additionalInstructions}
            onChange={(event) => setAdditionalInstructions(event.target.value)}
            disabled={Boolean(activeJob)}
            placeholder="e.g. Preserve the scarf and show both feet"
          />
        </label>
        {view === 'front' && (
          <label className="google-flow-checkbox">
            <input
              type="checkbox"
              checked={isMasterReference}
              onChange={(event) => setIsMasterReference(event.target.checked)}
              disabled={Boolean(activeJob)}
            />
            Set this imported front view as the character's master reference
          </label>
        )}
        <button type="button" className="btn btn-primary" onClick={handlePrepare} disabled={!canPrepare || !characterId}>
          Prepare {VIEW_OPTIONS.find((option) => option.value === view)?.label} prompt in Flow
        </button>
        {!characterId && <span className="google-flow-hint">Save the character before using Flow import.</span>}
      </div>

      {job && (
        <div className="google-flow-job-card">
          <div className="google-flow-job-title">
            <strong>Job: {job.status.replace(/_/g, ' ')}</strong>
            <button type="button" className="btn btn-ghost btn-sm" onClick={handleRefreshJob} disabled={busy}>Refresh</button>
          </div>
          <p>{job.message}</p>
          {jobBelongsToCurrentCharacter === false && (
            <div className="google-flow-hint">This active job belongs to another character. Finish it before preparing another character view.</div>
          )}
          {job.status === 'awaiting_manual_login' && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={handleRetryPrepare} disabled={busy}>I have signed in — retry prompt preparation</button>
          )}
          {job.status === 'awaiting_project_selection' && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={handleRetryPrepare} disabled={busy}>I have opened the project — retry</button>
          )}
          {job.status === 'prompt_editor_not_found' && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={handleRetryPrepare} disabled={busy}>Retry after checking Flow prompt editor</button>
          )}
          {job.status === 'prompt_ready' && (
            <div className="google-flow-confirmations">
              <label className="google-flow-checkbox">
                <input type="checkbox" checked={referenceConfirmed} onChange={(event) => setReferenceConfirmed(event.target.checked)} />
                I selected the correct saved @character reference in the visible Flow browser.
              </label>
              <label className="google-flow-checkbox">
                <input type="checkbox" checked={generationConfirmed} onChange={(event) => setGenerationConfirmed(event.target.checked)} />
                I approve this generation; it may consume my Google Flow allowance.
              </label>
              <button type="button" className="btn btn-primary" onClick={handleGenerate} disabled={!canGenerate}>
                Confirm and generate in Flow
              </button>
            </div>
          )}
          {job.status === 'awaiting_manual_generate' && (
            <div className="google-flow-status">
              The worker could not safely identify the Generate Image button. Click it manually in the visible Flow browser, then use Flow's Download action when the image is ready.
            </div>
          )}
          {['generation_submitted', 'agent_prompt_submitted', 'generating', 'output_detected', 'downloading'].includes(job.status) && (
            <div className="google-flow-status">
              Character generation is running in the dedicated Google Flow Characters tab. The worker is waiting for the new character image and will import it automatically.
            </div>
          )}
          {job.status === 'awaiting_download' && (
            <div className="google-flow-status">Generation was submitted. The worker is waiting for the character image download.</div>
          )}
          {job.status === 'import_metadata_failed' && (
            <div className="google-flow-status google-flow-error">
              The image file is already saved. Retry registering it with this character; do not generate or download it again.
              <button type="button" className="btn btn-secondary btn-sm" onClick={handleRetryImport} disabled={busy}>Retry asset registration</button>
            </div>
          )}
          {job.status === 'completed' && job.asset?.url && (
            <div className="google-flow-imported">
              <img src={job.asset.url} alt={job.view + ' character view'} />
              <div><strong>Imported and saved</strong><span>{job.view} view is now registered in this character's asset library.</span></div>
            </div>
          )}
          {job.error && <div className="google-flow-error">{job.error}</div>}
          {job.prompt && (
            <details>
              <summary>Review prepared prompt</summary>
              <pre>{job.prompt}</pre>
            </details>
          )}
        </div>
      )}

      {error && <div className="google-flow-error" role="alert">{error}</div>}
    </section>
  );
}
