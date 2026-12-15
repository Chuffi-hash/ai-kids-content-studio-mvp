import { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { fetchEditorStory, generateSceneImage, generateSceneAllSpeech, generateSceneVideo, getStoryProductionConfig } from '../services/editor.service';
import { outputFormatToAspectRatio } from '../types/productionConfig';
import { updateScene, deleteScene } from '../services/scene.service';
import { deriveSceneView } from '../components/production/production.utils';
import { EditorStory, EditorScene } from '../types/editor';
import { PageHeader } from '../components/common/PageHeader';
import { BackButton } from '../components/common/BackButton';
import { ConfirmModal } from '../components/common/ConfirmModal';
import { CloseIcon } from '../components/common/Icons';
import { SceneAssetCard } from '../components/scenes/SceneAssetCard';
import SceneModal from '../components/scenes/SceneModal';
import '../components/scenes/scenes.css';

export default function SceneDetailPage() {
  const { storyId, sceneId } = useParams<{ storyId: string; sceneId: string }>();
  const navigate = useNavigate();
  const [story, setStory] = useState<EditorStory | null>(null);
  const [scene, setScene] = useState<EditorScene | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeAction, setActiveAction] = useState<'image' | 'voice' | 'video' | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [aspectRatio, setAspectRatio] = useState<string | undefined>(undefined);

  const loadStory = useCallback(async () => {
    if (!storyId || !sceneId) return;
    setLoading(true);
    setApiError(null);
    try {
      const data = await fetchEditorStory(storyId);
      setStory(data);
      setScene(data.scenes.find((s) => s.sceneId === sceneId) || null);
    } catch (err: any) {
      setApiError(err?.message || 'Failed to load story.');
    } finally {
      setLoading(false);
    }
  }, [storyId, sceneId]);

  useEffect(() => {
    void loadStory();
  }, [loadStory]);

  useEffect(() => {
    if (!storyId) return;
    let cancelled = false;
    getStoryProductionConfig(storyId)
      .then(({ config }) => {
        if (!cancelled && config?.activeOutputFormat) {
          setAspectRatio(outputFormatToAspectRatio(config.activeOutputFormat));
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [storyId]);

  async function handleGenerateImage(forceRegenerate = false) {
    if (!scene || !story || activeAction) return;
    setActiveAction('image');
    setApiError(null);
    try {
      await generateSceneImage(scene.sceneId, story.storyId, story.characters || [], undefined, {
        cameraDirection: scene.cameraDirection || undefined,
        aspectRatio,
      });
      await loadStory();
    } catch (err: any) {
      setApiError(err?.message || 'Failed to generate image.');
    } finally {
      setActiveAction(null);
    }
  }

  async function handleGenerateVoice(forceRegenerate = false) {
    if (!scene || activeAction) return;
    setActiveAction('voice');
    setApiError(null);
    try {
      const result = await generateSceneAllSpeech(scene.sceneId, { forceRegenerate });
      if (result.partialFailures && result.partialFailures.length > 0) {
        setApiError(result.partialFailures.map((f) => f.error).join('; '));
      }
      await loadStory();
    } catch (err: any) {
      setApiError(err?.message || 'Failed to generate voice.');
    } finally {
      setActiveAction(null);
    }
  }

  async function handleGenerateVideo() {
    if (!scene || activeAction) return;
    setActiveAction('video');
    setApiError(null);
    try {
      await generateSceneVideo(scene.sceneId, scene.imageUrl || undefined, undefined, 'ffmpeg');
      await loadStory();
    } catch (err: any) {
      setApiError(err?.message || 'Failed to generate video clip.');
    } finally {
      setActiveAction(null);
    }
  }

  async function handleUpdateScene(data: { title?: string; narration?: string; number?: number }) {
    if (!scene) return;
    try {
      setApiError(null);
      await updateScene(scene.sceneId, data);
      setIsEditing(false);
      await loadStory();
    } catch (err: any) {
      setApiError(err?.message || 'Failed to update scene.');
    }
  }

  async function confirmDeleteScene() {
    if (!scene) return;
    try {
      setApiError(null);
      await deleteScene(scene.sceneId);
      setDeleteConfirm(false);
      navigate(`/stories/${storyId}`);
    } catch (err: any) {
      setApiError(err?.message || 'Failed to delete scene.');
    }
  }

  if (loading) {
    return <div className="page">Loading scene...</div>;
  }

  if (!story || !scene) {
    return <div className="page">Scene not found</div>;
  }

  const view = deriveSceneView(scene);

  // Build asset statuses for the cards
  const imageAsset = scene.image
    ? { status: scene.image.status as 'completed' | 'generating' | 'pending' | 'failed', url: scene.image.imageUrl }
    : view.image.status === 'missing' ? null : null;

  const voiceAsset = (() => {
    if (view.voice.status === 'not-needed') return { status: 'not-needed' as const };
    if (view.voice.status === 'ready') {
      const clips: Array<{ url: string; label: string }> = [];
      if (scene.audioUrl) clips.push({ url: scene.audioUrl, label: 'Narration' });
      const dialogueLines: any[] = Array.isArray((scene.animationData as any)?.dialogueLines)
        ? (scene.animationData as any).dialogueLines : [];
      dialogueLines
        .filter((d) => d.audioUrl && (d.text || '').trim())
        .forEach((d) => clips.push({ url: d.audioUrl, label: d.speaker || 'Dialogue' }));
      return { status: 'completed' as const, url: scene.audioUrl || undefined, clips };
    }
    if (view.voice.status === 'failed') return { status: 'failed' as const };
    if (view.voice.status === 'missing') return null;
    return null;
  })();

  const animationAsset = (() => {
    const instances = (scene.animationData as any)?.characterInstances;
    const count = Array.isArray(instances) ? instances.length : 0;
    if (count > 0) return { status: 'completed' as const, characterCount: count };
    return { status: 'not-needed' as const };
  })();

  const videoAsset = scene.videoUrl
    ? { status: 'completed' as const, url: scene.videoUrl }
    : view.image.status !== 'ready'
      ? { status: 'optional' as const }
      : null;

  const busy = activeAction !== null;

  return (
    <div className="page">
      <PageHeader
        title={`${story.title} — Scene ${scene.number}`}
        subtitle={story.logline}
        actions={
          <div className="page-actions">
            <BackButton to={`/stories/${story.storyId}?tab=scenes`} label="Back to Scenes" />
            <button className="btn btn-secondary btn-sm" onClick={() => setIsEditing(true)}>
              Edit Scene
            </button>
            <button className="btn btn-danger btn-sm" onClick={() => setDeleteConfirm(true)}>
              Delete Scene
            </button>
          </div>
        }
      />

      {apiError && (
        <div className="api-error">
          <span>{apiError}</span>
          <button onClick={() => setApiError(null)} className="error-close" aria-label="Dismiss error">
            <CloseIcon size={12} />
          </button>
        </div>
      )}

      <div className="scene-detail">
        <div className="scene-detail-section">
          <h2>Scene Description</h2>
          <p className="scene-description">{scene.title}</p>
        </div>

        <div className="scene-detail-section">
          <h2>Narration</h2>
          <p className="scene-narration-full">{scene.narration}</p>
        </div>

        <div className="scene-detail-section">
          <h2>Production Assets</h2>
          <div className="scene-assets-grid">
            <SceneAssetCard
              type="image"
              asset={imageAsset}
              onGenerate={() => void handleGenerateImage(false)}
              onRegenerate={() => void handleGenerateImage(true)}
              disabled={busy}
            />
            <SceneAssetCard
              type="voice"
              asset={voiceAsset}
              onGenerate={() => void handleGenerateVoice(false)}
              onRegenerate={() => void handleGenerateVoice(true)}
              disabled={busy}
            />
            <SceneAssetCard
              type="animation"
              asset={animationAsset}
              editorUrl={`/stories/${storyId}`}
            />
            <SceneAssetCard
              type="video"
              asset={videoAsset}
              onGenerate={view.image.status === 'ready' ? () => void handleGenerateVideo() : undefined}
              onRegenerate={view.image.status === 'ready' ? () => void handleGenerateVideo() : undefined}
              disabled={busy}
              disabledReason={view.image.status !== 'ready' ? 'Generate an image first' : undefined}
            />
          </div>
        </div>
      </div>

      <SceneModal
        isOpen={isEditing}
        scene={scene ? {
          id: scene.id,
          sceneId: scene.sceneId,
          storyId: scene.storyId,
          title: scene.title,
          number: scene.number,
          narration: scene.narration,
          image: null,
        } : null}
        onSubmit={handleUpdateScene}
        onCancel={() => setIsEditing(false)}
      />

      <ConfirmModal
        isOpen={deleteConfirm}
        title="Delete Scene"
        message={`Are you sure you want to delete Scene ${scene?.number}? This action cannot be undone.`}
        confirmText="Delete"
        cancelText="Cancel"
        onConfirm={confirmDeleteScene}
        onCancel={() => setDeleteConfirm(false)}
      />
    </div>
  );
}
