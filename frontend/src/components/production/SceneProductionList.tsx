import { ProductionSceneView, ProductionTrackType } from '../../types/production';
import SceneProductionCard from './SceneProductionCard';

interface SceneProductionListProps {
  scenes: ProductionSceneView[];
  storyId: string;
  activeTasks: Record<string, ProductionTrackType | undefined>;
  onGenerateTrack: (sceneId: string, trackType: 'image' | 'voice' | 'video') => void;
}

export default function SceneProductionList({ scenes, storyId, activeTasks, onGenerateTrack }: SceneProductionListProps) {
  return (
    <div className="scene-production-list">
      {scenes.map((scene) => (
        <SceneProductionCard
          key={scene.sceneId}
          scene={scene}
          storyId={storyId}
          activeTrack={activeTasks[scene.sceneId]}
          onGenerateTrack={onGenerateTrack}
        />
      ))}
    </div>
  );
}
