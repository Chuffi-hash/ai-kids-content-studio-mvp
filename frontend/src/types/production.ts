export type ProductionTrackStatus =
  | 'ready'
  | 'missing'
  | 'failed'
  | 'optional'
  | 'not-needed'
  | 'generating';

export interface ProductionTrackInfo {
  status: ProductionTrackStatus;
  url?: string;
  error?: string;
  /** Audio clips for voice tracks: narration + each dialogue line */
  clips?: Array<{ url: string; label: string }>;
  /** e.g. "2 of 3 voiced" label for partially-voiced scenes */
  partialLabel?: string;
}

export interface ProductionSceneView {
  sceneId: string;
  sceneNumber: number;
  title: string;
  narration: string;
  image: ProductionTrackInfo;
  voice: ProductionTrackInfo;
  animation: ProductionTrackInfo;
  video: ProductionTrackInfo;
}

export type ProductionTrackType = 'image' | 'voice' | 'animation' | 'video';

export type ProductionFilter =
  | 'all'
  | 'needs-work'
  | 'missing-image'
  | 'missing-voice'
  | 'failed'
  | 'ready'
  | 'exports';
