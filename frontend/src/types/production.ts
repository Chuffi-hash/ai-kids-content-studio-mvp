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
