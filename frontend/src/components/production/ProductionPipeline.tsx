import { useEffect, useMemo, useRef, useState } from 'react';
import { EditorStory, EditorScene, ExportJobStatus } from '../../types/editor';
import { ProductionFilter, ProductionTrackType } from '../../types/production';
import PipelineProgress from './PipelineProgress';
import SceneProductionList from './SceneProductionList';
import { ExportModal } from '../editor/ExportModal';
import PublishPanel from './PublishPanel';
import PreviewModal from './PreviewModal';
import {
  deriveSceneView,
  deriveSceneViews,
  filterSceneViews,
  countSceneFilters,
} from './production.utils';
import {
  fetchEditorStory,
  generateSceneImage,
  generateSceneAllSpeech,
  generateSceneVideo,
  listStoryExportJobs,
  cancelExportJob,
  getStoryProductionConfig,
} from '../../services/editor.service';
import { outputFormatToAspectRatio } from '../../types/productionConfig';
import { resolveAssetUrl } from '../../utils/urlHelper';
import { SearchIcon } from '../common/Icons';
import '../editor/editor.css';

interface ProductionPipelineProps {
  story: EditorStory;
  onStoryChange: (story: EditorStory) => void;
  filter: ProductionFilter;
  sceneSearch: string;
  onSceneSearchChange: (s: string) => void;
  onFilterCounts: (counts: Record<ProductionFilter, number>) => void;
}

export default function ProductionPipeline({
  story,
  onStoryChange,
  filter,
  sceneSearch,
  onSceneSearchChange,
  onFilterCounts,
}: ProductionPipelineProps) {
  const [activeTasks, setActiveTasks] = useState<Record<string, ProductionTrackType | undefined>>({});
  const [trackErrors, setTrackErrors] = useState<Record<string, string>>({});
  const [isRunningAll, setIsRunningAll] = useState(false);
  const [aspectRatio, setAspectRatio] = useState<string | undefined>(undefined);
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [exportJobs, setExportJobs] = useState<ExportJobStatus[]>([]);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const stopRequestedRef = useRef(false);
  const storyRef = useRef(story);
  storyRef.current = story;
  // Track the storyId that was current when this pipeline mounted
  const mountedStoryIdRef = useRef(story.storyId);
  mountedStoryIdRef.current = story.storyId;

  // Stop "Generate Missing" when this pipeline is unmounted (story switched or page left)
  useEffect(() => {
    return () => { stopRequestedRef.current = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    getStoryProductionConfig(story.storyId)
      .then(({ config }) => {
        if (!cancelled && config?.activeOutputFormat) {
          setAspectRatio(outputFormatToAspectRatio(config.activeOutputFormat));
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [story.storyId]);

  const loadExportJobs = () => {
    listStoryExportJobs(story.storyId)
      .then(setExportJobs)
      .catch(() => {});
  };

  useEffect(() => {
    loadExportJobs();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [story.storyId]);

  useEffect(() => {
    const active = exportJobs.filter((j) => j.status === 'queued' || j.status === 'processing');
    if (active.length === 0 || isExportOpen) return undefined;
    let cancelled = false;
    const timer = setTimeout(() => {
      if (!cancelled) loadExportJobs();
    }, 3000);
    return () => { cancelled = true; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exportJobs, isExportOpen]);

  const views = useMemo(() => deriveSceneViews(story.scenes), [story.scenes]);
  const overriddenViews = useMemo(
    () =>
      views.map((v) => ({
        ...v,
        image: trackErrors[`${v.sceneId}:image`]
          ? { status: 'failed' as const, error: trackErrors[`${v.sceneId}:image`] }
          : v.image,
        voice: trackErrors[`${v.sceneId}:voice`]
          ? { status: 'failed' as const, error: trackErrors[`${v.sceneId}:voice`] }
          : v.voice,
        video: trackErrors[`${v.sceneId}:video`]
          ? { status: 'failed' as const, error: trackErrors[`${v.sceneId}:video`] }
          : v.video,
      })),
    [views, trackErrors],
  );

  // Publish counts to parent for the left-pane filter nav
  useEffect(() => {
    onFilterCounts(countSceneFilters(overriddenViews, exportJobs.length));
  }, [overriddenViews, exportJobs.length, onFilterCounts]);

  const displayedScenes = useMemo(
    () => filterSceneViews(overriddenViews, filter === 'exports' ? 'all' : filter, sceneSearch),
    [overriddenViews, filter, sceneSearch],
  );

  async function performTrack(
    scenes: EditorScene[],
    sceneId: string,
    track: 'image' | 'voice' | 'video',
  ): Promise<EditorScene[] | null> {
    const scene = scenes.find((s) => s.sceneId === sceneId);
    if (!scene) return null;

    const wasReady = deriveSceneView(scene)[track].status === 'ready';

    setActiveTasks((prev) => ({ ...prev, [sceneId]: track }));
    setTrackErrors((prev) => {
      const next = { ...prev };
      delete next[`${sceneId}:${track}`];
      return next;
    });

    let failure: string | undefined;
    try {
      if (track === 'image') {
        await generateSceneImage(sceneId, story.storyId, story.characters || [], undefined, {
          cameraDirection: scene.cameraDirection || undefined,
          aspectRatio,
        });
      } else if (track === 'voice') {
        const result = await generateSceneAllSpeech(sceneId, { forceRegenerate: wasReady });
        if (result.partialFailures && result.partialFailures.length > 0) {
          failure = result.partialFailures.map((f) => f.error).join('; ');
        }
      } else {
        await generateSceneVideo(sceneId, scene.imageUrl || undefined, undefined, 'ffmpeg');
      }
    } catch (err: any) {
      failure = err?.message || `Failed to generate ${track}`;
    }

    let freshScenes: EditorScene[] | null = null;
    try {
      const fresh = await fetchEditorStory(story.storyId);
      // Only propagate if the user is still on this story
      if (mountedStoryIdRef.current === story.storyId) {
        onStoryChange(fresh);
        freshScenes = fresh.scenes;
      }
    } catch {}

    if (failure) {
      setTrackErrors((prev) => ({ ...prev, [`${sceneId}:${track}`]: failure as string }));
    }

    setActiveTasks((prev) => {
      const next = { ...prev };
      delete next[sceneId];
      return next;
    });

    return failure ? null : freshScenes;
  }

  const handleGenerateTrack = (sceneId: string, track: 'image' | 'voice' | 'video') => {
    if (isRunningAll || activeTasks[sceneId]) return;
    void performTrack(storyRef.current.scenes, sceneId, track);
  };

  const runGenerateMissing = async () => {
    if (isRunningAll) return;
    setIsRunningAll(true);
    stopRequestedRef.current = false;
    let scenes = storyRef.current.scenes;

    for (const scene of scenes) {
      if (stopRequestedRef.current) break;
      const view = deriveSceneView(scenes.find((s) => s.sceneId === scene.sceneId) || scene);

      if (view.image.status === 'missing' || view.image.status === 'failed') {
        const result = await performTrack(scenes, scene.sceneId, 'image');
        if (result) scenes = result;
      }
      if (stopRequestedRef.current) break;

      const currentScene = scenes.find((s) => s.sceneId === scene.sceneId) || scene;
      const voiceView = deriveSceneView(currentScene);
      if (voiceView.voice.status === 'missing' || voiceView.voice.status === 'failed') {
        const result = await performTrack(scenes, scene.sceneId, 'voice');
        if (result) scenes = result;
      }
    }

    setIsRunningAll(false);
  };

  const totalDurationMs =
    story.scenes.length > 0 ? Math.max(...story.scenes.map((s) => s.endMs || 0), 1000) : 0;

  const handleCancelExportJob = async (jobId: string) => {
    try {
      await cancelExportJob(jobId);
    } finally {
      loadExportJobs();
    }
  };

  return (
    <>
      {/* Fixed top — project heading + actions + progress + search */}
      <div className="asset-explorer-top production-top">
        <div className="asset-project-heading production-heading">
          <div>
            <div className="asset-library-eyebrow">PROJECT ID</div>
            <h2>{story.title}</h2>
            <code className="asset-project-id">{story.storyId}</code>
          </div>
          <div className="production-heading-actions">
            <button className="btn btn-secondary" onClick={() => setIsPreviewOpen(true)}>
              ▶ Preview
            </button>
            {isRunningAll ? (
              <button className="btn btn-secondary" onClick={() => { stopRequestedRef.current = true; }}>
                Stop
              </button>
            ) : (
              <button className="btn btn-secondary" onClick={() => void runGenerateMissing()}>
                Generate Missing
              </button>
            )}
            <button className="btn btn-primary" onClick={() => setIsExportOpen(true)}>
              Export Video
            </button>
          </div>
        </div>

        {filter !== 'publish' && (
          <div className="production-toolbar">
            <PipelineProgress scenes={overriddenViews} />
            <div className="asset-search">
              <SearchIcon size={14} className="asset-search-icon" />
              <input
                type="search"
                value={sceneSearch}
                onChange={(e) => onSceneSearchChange(e.target.value)}
                placeholder="Search scenes…"
                aria-label="Search scenes"
              />
            </div>
            <span className="asset-explorer-count">
              {displayedScenes.length} {displayedScenes.length === 1 ? 'scene' : 'scenes'}
            </span>
          </div>
        )}
      </div>

      {/* Scrolling body */}
      <div className="asset-explorer-body production-body">
        {filter === 'publish' ? (
          <PublishPanel
            story={story}
            onPreview={() => setIsPreviewOpen(true)}
          />
        ) : filter === 'exports' ? (
          <div className="production-export-panel">
            {exportJobs.length === 0 ? (
              <div className="production-export-empty">
                No exports yet. Click <strong>Export Video</strong> to start one.
              </div>
            ) : (
              <div className="production-export-list">
                {exportJobs.map((job) => (
                  <div key={job.id} className="production-export-item">
                    <div className="production-export-meta">
                      <strong>{job.format || '16:9'}</strong>
                      <span className={`production-status-badge production-status-badge--${job.status === 'completed' ? 'done' : job.status === 'failed' ? 'failed' : 'active'}`}>
                        {job.status.toUpperCase()}
                      </span>
                      <span className="production-export-progress">{job.progress}%</span>
                    </div>
                    {job.error && <p className="production-export-error">{job.error}</p>}
                    <div className="production-export-actions">
                      {job.status === 'completed' && job.downloadUrl && (
                        <a href={resolveAssetUrl(job.downloadUrl)} download={job.filename} className="btn btn-sm btn-primary">
                          Download
                        </a>
                      )}
                      {(job.status === 'queued' || job.status === 'processing') && (
                        <button className="btn btn-sm btn-secondary" onClick={() => void handleCancelExportJob(job.id)}>
                          Cancel
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : displayedScenes.length === 0 ? (
          <div className="production-empty-scenes">
            {sceneSearch ? `No scenes match "${sceneSearch}".` : 'No scenes in this filter.'}
          </div>
        ) : (
          <SceneProductionList
            scenes={displayedScenes}
            storyId={story.storyId}
            activeTasks={activeTasks}
            onGenerateTrack={handleGenerateTrack}
          />
        )}
      </div>

      {isPreviewOpen && (
        <PreviewModal
          storyId={story.storyId}
          format={aspectRatio || '16:9'}
          onClose={() => setIsPreviewOpen(false)}
        />
      )}

      <ExportModal
        isOpen={isExportOpen}
        onClose={() => { setIsExportOpen(false); loadExportJobs(); }}
        story={story}
        totalDurationMs={totalDurationMs}
        selectedMusic="gentle-storybook"
        musicVolume={0.2}
        onExportSuccess={() => loadExportJobs()}
      />
    </>
  );
}
