import { useEffect, useRef } from 'react';
import { RemotionPlayerPreview } from '../editor/RemotionPlayerPreview';

interface PreviewModalProps {
  storyId: string;
  format: string;
  onClose: () => void;
}

export default function PreviewModal({ storyId, format, onClose }: PreviewModalProps) {
  const backdropRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="preview-modal-backdrop"
      ref={backdropRef}
      onClick={(e) => { if (e.target === backdropRef.current) onClose(); }}
    >
      <div className="preview-modal">
        <div className="preview-modal-header">
          <span className="preview-modal-title">Video Preview</span>
          <button className="preview-modal-close" onClick={onClose} aria-label="Close preview">✕</button>
        </div>
        <div className="preview-modal-body">
          <RemotionPlayerPreview
            storyId={storyId}
            format={format}
          />
        </div>
      </div>
    </div>
  );
}
