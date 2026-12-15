import { ProductionSceneView } from '../../types/production';
import { countReady } from './production.utils';
import { CheckIcon } from '../common/Icons';

interface PipelineProgressProps {
  scenes: ProductionSceneView[];
}

export default function PipelineProgress({ scenes }: PipelineProgressProps) {
  const images = countReady(scenes, 'image');
  const voices = countReady(scenes, 'voice');

  const imagesDone = images.total > 0 && images.ready === images.total;
  const voiceDone = voices.total > 0 && voices.ready === voices.total;

  return (
    <div className="production-progress">
      <span className={`production-progress-pill ${imagesDone ? 'production-progress-pill--done' : ''}`}>
        {imagesDone && <CheckIcon size={11} color="currentColor" />}
        {imagesDone ? 'Images' : `${images.ready}/${images.total} Images`}
      </span>
      <span className={`production-progress-pill ${voiceDone ? 'production-progress-pill--done' : ''}`}>
        {voiceDone && <CheckIcon size={11} color="currentColor" />}
        {voiceDone ? 'Voice' : `${voices.ready}/${voices.total} Voice`}
      </span>
    </div>
  );
}
