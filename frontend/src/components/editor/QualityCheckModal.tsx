import React from 'react';
import { CloseIcon } from '../common/Icons';
import { QualityCheckPanel } from './QualityCheckPanel';

interface QualityCheckModalProps {
  isOpen: boolean;
  onClose: () => void;
  storyId: string;
  storyTitle?: string;
}

/** Stand-alone quality check (sound, pictures, pacing) opened from the editor toolbar. */
export const QualityCheckModal: React.FC<QualityCheckModalProps> = ({ isOpen, onClose, storyId, storyTitle }) => {
  if (!isOpen || !storyId) return null;
  return (
    <div className="ed-modal-backdrop" onClick={onClose}>
      <div
        className="ed-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Quality check"
      >
        <div className="ed-modal-header">
          <h2>Quality Check{storyTitle ? ` — ${storyTitle}` : ''}</h2>
          <button
            type="button"
            className="ed-icon-btn"
            onClick={onClose}
            aria-label="Close quality check"
            style={{ border: 'none', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
          >
            <CloseIcon size={16} />
          </button>
        </div>
        <div className="ed-modal-body">
          <QualityCheckPanel storyId={storyId} />
        </div>
      </div>
    </div>
  );
};
