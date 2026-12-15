import { EditorScene } from '../../types/editor';
import { ProductionFilter, ProductionSceneView, ProductionTrackInfo } from '../../types/production';

function deriveImageTrack(scene: EditorScene): ProductionTrackInfo {
  const bg = (scene.animationData as any)?.background;
  const removed = Boolean(bg?.removed);
  const url = !removed ? (scene.imageUrl || bg?.imageUrl || undefined) : undefined;
  return url ? { status: 'ready', url } : { status: 'missing' };
}

function deriveVoiceTrack(scene: EditorScene): ProductionTrackInfo {
  const narrationText = (scene.narration || '').trim();
  const dialogueLines: any[] = Array.isArray((scene.animationData as any)?.dialogueLines)
    ? (scene.animationData as any).dialogueLines
    : [];
  const dialogueWithText = dialogueLines.filter((d) => (d.text || '').trim().length > 0);

  const needsNarration = narrationText.length > 0;
  const needsAnyVoice = needsNarration || dialogueWithText.length > 0;
  if (!needsAnyVoice) {
    return { status: 'not-needed' };
  }

  const dialogueFailed = dialogueWithText.some((d) => d.audioStatus === 'failed');
  if (dialogueFailed) {
    const failedLine = dialogueWithText.find((d) => d.audioStatus === 'failed');
    return { status: 'failed', error: failedLine?.audioError || 'Dialogue voice generation failed.' };
  }

  const narrationReady = !needsNarration || Boolean(scene.audioUrl);
  const dialogueReady = dialogueWithText.every((d) => Boolean(d.audioUrl));

  if (narrationReady && dialogueReady) {
    // Build clip list for audio players
    const clips: Array<{ url: string; label: string }> = [];
    if (scene.audioUrl) clips.push({ url: scene.audioUrl, label: 'Narration' });
    dialogueWithText
      .filter((d) => d.audioUrl)
      .forEach((d) => clips.push({ url: d.audioUrl, label: d.speaker || 'Dialogue' }));
    return { status: 'ready', url: scene.audioUrl || undefined, clips };
  }

  // Partial: some dialogue voiced but narration missing (or some dialogue missing)
  const totalNeeded = (needsNarration ? 1 : 0) + dialogueWithText.length;
  const totalVoiced = (narrationReady ? (needsNarration ? 1 : 0) : 0) +
    dialogueWithText.filter((d) => Boolean(d.audioUrl)).length;
  if (totalVoiced > 0) {
    return { status: 'missing', partialLabel: `${totalVoiced} of ${totalNeeded} voiced` };
  }
  return { status: 'missing' };
}

function deriveAnimationTrack(scene: EditorScene): ProductionTrackInfo {
  const instances = (scene.animationData as any)?.characterInstances;
  const hasAnimation = Array.isArray(instances) && instances.length > 0;
  return hasAnimation ? { status: 'ready' } : { status: 'not-needed' };
}

function deriveVideoTrack(scene: EditorScene): ProductionTrackInfo {
  return scene.videoUrl ? { status: 'ready', url: scene.videoUrl } : { status: 'optional' };
}

export function deriveSceneView(scene: EditorScene): ProductionSceneView {
  return {
    sceneId: scene.sceneId,
    sceneNumber: scene.number,
    title: scene.title,
    narration: scene.narration || '',
    image: deriveImageTrack(scene),
    voice: deriveVoiceTrack(scene),
    animation: deriveAnimationTrack(scene),
    video: deriveVideoTrack(scene),
  };
}

export function deriveSceneViews(scenes: EditorScene[]): ProductionSceneView[] {
  return scenes.map(deriveSceneView);
}

export function countReady(views: ProductionSceneView[], track: 'image' | 'voice'): { ready: number; total: number } {
  const relevant = track === 'voice' ? views.filter((v) => v.voice.status !== 'not-needed') : views;
  const ready = relevant.filter((v) => v[track].status === 'ready').length;
  return { ready, total: relevant.length };
}

function needsWork(v: ProductionSceneView): boolean {
  const imageProblem = v.image.status === 'missing' || v.image.status === 'failed';
  const voiceProblem =
    v.voice.status !== 'not-needed' &&
    (v.voice.status === 'missing' || v.voice.status === 'failed');
  return imageProblem || voiceProblem;
}

function hasFailed(v: ProductionSceneView): boolean {
  return v.image.status === 'failed' || v.voice.status === 'failed' || v.video.status === 'failed';
}

function isFullyReady(v: ProductionSceneView): boolean {
  return (
    v.image.status === 'ready' &&
    (v.voice.status === 'ready' || v.voice.status === 'not-needed')
  );
}

export function filterSceneViews(
  views: ProductionSceneView[],
  filter: ProductionFilter,
  search: string,
): ProductionSceneView[] {
  let result = views;
  if (filter === 'needs-work') result = views.filter(needsWork);
  else if (filter === 'missing-image')
    result = views.filter((v) => v.image.status === 'missing' || v.image.status === 'failed');
  else if (filter === 'missing-voice')
    result = views.filter(
      (v) => v.voice.status !== 'not-needed' && (v.voice.status === 'missing' || v.voice.status === 'failed'),
    );
  else if (filter === 'failed') result = views.filter(hasFailed);
  else if (filter === 'ready') result = views.filter(isFullyReady);
  // 'all', 'exports' and 'publish' pass all scenes through (panel shown by parent)

  const q = search.trim().toLowerCase();
  if (q) result = result.filter((v) => v.title.toLowerCase().includes(q) || v.narration.toLowerCase().includes(q));
  return result;
}

export function countSceneFilters(
  views: ProductionSceneView[],
  exportCount: number,
): Record<ProductionFilter, number> {
  return {
    all: views.length,
    'needs-work': views.filter(needsWork).length,
    'missing-image': views.filter((v) => v.image.status === 'missing' || v.image.status === 'failed').length,
    'missing-voice': views.filter(
      (v) => v.voice.status !== 'not-needed' && (v.voice.status === 'missing' || v.voice.status === 'failed'),
    ).length,
    failed: views.filter(hasFailed).length,
    ready: views.filter(isFullyReady).length,
    exports: exportCount,
    publish: 0,  // publish panel is always available; count is cosmetic
  };
}
