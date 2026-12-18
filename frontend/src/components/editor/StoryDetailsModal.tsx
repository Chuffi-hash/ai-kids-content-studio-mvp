import React, { useState, useEffect } from 'react';
import { EditorStory } from '../../types/editor';
import { Character, getAllCharacters } from '../../services/character.service';
import {
  saveStoryMetadata,
  setStoryCharacters,
  fetchStoryCharacters,
  regenerateStoryContent,
  getStoryVisualSettings,
  updateStoryVisualSettings,
  getStoryProductionConfig,
  updateStoryProductionConfig,
  ProjectVisualSettings,
  VisualStylePreset,
} from '../../services/editor.service';
import {
  AnimationCapabilitiesConfig,
  AnimationPreset,
  getCapabilitiesForAnimationPreset,
  ProductionOutputFormat,
  ProductionVisualStyle,
  ReferenceStyleProfile,
  outputFormatToAspectRatio,
  RenderSettingsConfig,
} from '../../types/productionConfig';
import { CloseIcon, CheckIcon, PlusIcon, SparklesIcon, AlertTriangleIcon } from '../common/Icons';
import { useGoogleFlowProject } from '../../hooks/useGoogleFlowProject';
import {
  BACKGROUND_MODE_OPTIONS,
  BackgroundCompositionModeId,
  STORY_GENRE_OPTIONS,
  SUBTITLE_THEME_OPTIONS,
  VIDEO_TEMPLATE_OPTIONS,
  VideoTemplateId,
} from './productionOptions';

interface StoryDetailsModalProps {
  isOpen: boolean;
  story: EditorStory;
  onClose: () => void;
  onStoryUpdated: (updatedStory: Partial<EditorStory>) => void;
  onStoryRegenerated?: () => void;
  onOpenCharacterBuilder?: () => void;
}

export const StoryDetailsModal: React.FC<StoryDetailsModalProps> = ({
  isOpen,
  story,
  onClose,
  onStoryUpdated,
  onStoryRegenerated,
  onOpenCharacterBuilder,
}) => {
  // Story details state
  const [title, setTitle] = useState(story.title || '');
  const [logline, setLogline] = useState(story.logline || '');
  const [lesson, setLesson] = useState(story.lesson || '');
  const [audience, setAudience] = useState(story.audience || 'All ages');
  const [genre, setGenre] = useState(story.genre || 'Adventure');
  const [topic, setTopic] = useState(story.topic || '');
  const [targetDuration, setTargetDuration] = useState<number | ''>(
    story.targetDuration ? Math.round(story.targetDuration / 1000) : ''
  );

  // Characters management state
  const [allCharacters, setAllCharacters] = useState<Character[]>([]);
  const [linkedCharacterIds, setLinkedCharacterIds] = useState<string[]>(
    story.characters ? story.characters.map((c) => c.id) : []
  );
  const [isLoadingChars, setIsLoadingChars] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [isRegenerating, setIsRegenerating] = useState<boolean>(false);
  const [showRegenerateConfirm, setShowRegenerateConfirm] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'details' | 'characters' | 'flow' | 'style'>('details');

  // Project Visual Settings State
  const [projectStyle, setProjectStyle] = useState<string>(story.visualStyle || 'storybook_illustration');
  const [projectIntensity, setProjectIntensity] = useState<'subtle' | 'balanced' | 'strong'>('balanced');
  const [projectPalette, setProjectPalette] = useState<string>('vibrant');
  const [projectCustomPalette, setProjectCustomPalette] = useState<string>('');
  const [projectLighting, setProjectLighting] = useState<string>('soft_daylight');
  const [projectCustomLighting, setProjectCustomLighting] = useState<string>('');
  const [projectComplexity, setProjectComplexity] = useState<'simple' | 'balanced' | 'detailed'>('balanced');
  const [projectAspectRatio, setProjectAspectRatio] = useState<'16:9' | '9:16' | '1:1' | '4:5'>('16:9');
  const [projectCustomInstructions, setProjectCustomInstructions] = useState<string>('');
  const [stylePresetsList, setStylePresetsList] = useState<VisualStylePreset[]>([]);
  const [isLoadingStyleConfig, setIsLoadingStyleConfig] = useState<boolean>(false);
  const [isSavingStyle, setIsSavingStyle] = useState<boolean>(false);
  const [styleSuccessMsg, setStyleSuccessMsg] = useState<string | null>(null);

  // Unified VideoProductionConfig State
  const [prodVisualStyle, setProdVisualStyle] = useState<ProductionVisualStyle>('illustrated_2d');
  const [prodOutputFormat, setProdOutputFormat] = useState<ProductionOutputFormat>('landscape_16_9');
  const [prodAnimPreset, setProdAnimPreset] = useState<AnimationPreset>('standard');
  const [prodCapabilities, setProdCapabilities] = useState<AnimationCapabilitiesConfig>(
    () => getCapabilitiesForAnimationPreset('standard'),
  );
  const [prodRenderSettings, setProdRenderSettings] = useState<RenderSettingsConfig>({
    fps: 30,
    width: 1920,
    height: 1080,
    quality: '1080p',
    codec: 'h264',
    renderer: 'remotion',
    templateId: 'kids-story',
    subtitleTheme: 'speech-bubble',
  });
  const [refStyleProfile, setRefStyleProfile] = useState<ReferenceStyleProfile>({
    profileId: 'ref-style-default',
    referenceUrl: '',
    renderingStyle: '',
    characterStyle: '',
    environmentStyle: '',
    lightingStyle: '',
    colorPalette: '',
    cameraLanguage: '',
    motionCharacteristics: '',
    textureCharacteristics: '',
    depthCharacteristics: '',
  });
  const [showAdvancedProd, setShowAdvancedProd] = useState<boolean>(false);

  // Google Flow project management hook
  const {
    flowProjectId,
    projectUrl: flowProjectUrl,
    isConnected: isFlowConnected,
    loading: isFlowLoading,
    error: flowError,
    connect: connectFlow,
    disconnect: disconnectFlow,
    openFlowProject,
  } = useGoogleFlowProject(story.storyId);
  const [flowInputUrl, setFlowInputUrl] = useState('');
  const [isEditingFlow, setIsEditingFlow] = useState(false);
  const [flowSuccessMsg, setFlowSuccessMsg] = useState<string | null>(null);
  const [flowLocalError, setFlowLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (flowProjectUrl) {
      setFlowInputUrl(flowProjectUrl);
      setIsEditingFlow(false);
    } else {
      setFlowInputUrl('');
      setIsEditingFlow(true);
    }
  }, [flowProjectUrl, isOpen]);

  // Load characters & visual configuration on open
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;

    setTitle(story.title || '');
    setLogline(story.logline || '');
    setLesson(story.lesson || '');
    setAudience(story.audience || 'All ages');
    setGenre(story.genre || 'Adventure');
    setTopic(story.topic || '');
    setTargetDuration(
      story.targetDuration ? Math.round(story.targetDuration / 1000) : ''
    );
    setLinkedCharacterIds(
      story.characters ? story.characters.map((c) => c.id) : []
    );
    setErrorMsg(null);
    setStyleSuccessMsg(null);

    // Fetch all library characters
    setIsLoadingChars(true);
    getAllCharacters()
      .then((chars) => {
        if (!cancelled) setAllCharacters(chars);
      })
      .catch((err) => {
        console.error('Failed to load library characters:', err);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingChars(false);
      });

    // Fetch project visual settings and production config
    setIsLoadingStyleConfig(true);
    Promise.all([
      getStoryVisualSettings(story.storyId)
        .then((data) => {
          if (cancelled) return;
          if (data.settings) {
            if (data.settings.visualStyle) setProjectStyle(data.settings.visualStyle);
            if (data.settings.styleIntensity) setProjectIntensity(data.settings.styleIntensity);
            if (data.settings.colorPalette) setProjectPalette(data.settings.colorPalette);
            if (data.settings.customColorPalette) setProjectCustomPalette(data.settings.customColorPalette);
            if (data.settings.defaultLighting) setProjectLighting(data.settings.defaultLighting);
            if (data.settings.customLighting) setProjectCustomLighting(data.settings.customLighting);
            if (data.settings.backgroundComplexity) setProjectComplexity(data.settings.backgroundComplexity);
            if (data.settings.aspectRatio) setProjectAspectRatio(data.settings.aspectRatio);
            if (data.settings.customStyleInstructions) setProjectCustomInstructions(data.settings.customStyleInstructions);
          }
          if (data.presets && data.presets.length > 0) {
            setStylePresetsList(data.presets);
          }
        })
        .catch((err) => {
          console.warn('Failed to load project visual settings:', err);
        }),
      getStoryProductionConfig(story.storyId)
        .then(({ config }) => {
          if (cancelled || !config) return;
          setProdVisualStyle(config.visualStyle);
          setProdOutputFormat(config.activeOutputFormat);
          setProdAnimPreset(config.animationPreset);
          setProdCapabilities(config.animationCapabilities);
          setProdRenderSettings(config.renderSettings);
          if (config.referenceStyleProfile) {
            setRefStyleProfile(config.referenceStyleProfile);
          }
          setProjectAspectRatio(outputFormatToAspectRatio(config.activeOutputFormat));
        })
        .catch((err) => {
          console.warn('Failed to load production config:', err);
        }),
    ]).finally(() => {
      if (!cancelled) setIsLoadingStyleConfig(false);
    });

    return () => {
      cancelled = true;
    };
  }, [isOpen, story]);

  // Escape key closes modal when idle
  useEffect(() => {
    if (!isOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSaving && !isRegenerating && !isSavingStyle) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isOpen, isSaving, isRegenerating, isSavingStyle, onClose]);

  const handleSaveVisualSettings = async () => {
    setIsSavingStyle(true);
    setStyleSuccessMsg(null);
    setErrorMsg(null);
    try {
      const styleMap: Record<ProductionVisualStyle, string> = {
        stylized_3d: '3d_animated',
        illustrated_2d: 'storybook_illustrated',
        cinematic_hybrid: 'cinematic',
        reference_match: projectStyle || 'storybook_illustrated',
      };
      // Preserve explicit presets like oil_painting_easel or watercolor rather than overwriting them.
      const keepExplicitPreset = Boolean(
        projectStyle &&
        !['storybook_illustrated', 'storybook_illustration', '3d_animated', '3d_animation', 'cinematic'].includes(projectStyle),
      );
      const effectiveStyle = keepExplicitPreset ? projectStyle : (styleMap[prodVisualStyle] || projectStyle);
      const effectiveRatio = prodOutputFormat === 'landscape_16_9' ? projectAspectRatio : outputFormatToAspectRatio(prodOutputFormat);

      await updateStoryProductionConfig(story.storyId, {
        visualStyle: prodVisualStyle,
        activeOutputFormat: prodOutputFormat,
        animationPreset: prodAnimPreset,
        animationCapabilities: prodCapabilities,
        renderSettings: prodRenderSettings,
        referenceStyleProfile:
          prodVisualStyle === 'reference_match' ? refStyleProfile : undefined,
      });

      const updated = await updateStoryVisualSettings(story.storyId, {
        visualStyle: effectiveStyle,
        styleIntensity: projectIntensity,
        colorPalette: projectPalette as any,
        customColorPalette: projectCustomPalette,
        defaultLighting: projectLighting as any,
        customLighting: projectCustomLighting,
        backgroundComplexity: projectComplexity,
        aspectRatio: effectiveRatio,
        customStyleInstructions: projectCustomInstructions,
      });
      setStyleSuccessMsg('Production Configuration & Visual Style saved! All scenes and exports will use these defaults.');
      onStoryUpdated({ visualStyle: updated.visualStyle });
      setTimeout(() => setStyleSuccessMsg(null), 3500);
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to save production configuration');
    } finally {
      setIsSavingStyle(false);
    }
  };

  const handleToggleCharacter = (charId: string) => {
    setLinkedCharacterIds((prev) =>
      prev.includes(charId) ? prev.filter((id) => id !== charId) : [...prev, charId]
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setErrorMsg('Story title is required');
      return;
    }

    try {
      setIsSaving(true);
      setErrorMsg(null);

      const targetDurationMs =
        typeof targetDuration === 'number' && targetDuration > 0
          ? targetDuration * 1000
          : null;

      // 1. Update story metadata
      const updatedMetadata = await saveStoryMetadata(story.storyId, {
        title: title.trim(),
        logline: logline.trim(),
        lesson: lesson.trim(),
        audience: audience.trim(),
        genre: genre.trim(),
        topic: topic.trim(),
        targetDuration: targetDurationMs,
      });

      // 2. Update linked story characters
      const updatedChars = await setStoryCharacters(story.storyId, linkedCharacterIds);

      // 3. Also persist visual/production config if user edited or saved from Style tab
      let updatedVisualStyle: string | undefined;
      if (activeTab === 'style') {
        const styleMap: Record<ProductionVisualStyle, string> = {
          stylized_3d: '3d_animated',
          illustrated_2d: 'storybook_illustrated',
          cinematic_hybrid: 'cinematic',
          reference_match: projectStyle || 'storybook_illustrated',
        };
        const keepExplicitPreset = Boolean(
          projectStyle &&
          !['storybook_illustrated', 'storybook_illustration', '3d_animated', '3d_animation', 'cinematic'].includes(projectStyle),
        );
        const effectiveStyle = keepExplicitPreset ? projectStyle : (styleMap[prodVisualStyle] || projectStyle);
        const effectiveRatio = prodOutputFormat === 'landscape_16_9' ? projectAspectRatio : outputFormatToAspectRatio(prodOutputFormat);

        await updateStoryProductionConfig(story.storyId, {
          visualStyle: prodVisualStyle,
          activeOutputFormat: prodOutputFormat,
          animationPreset: prodAnimPreset,
          animationCapabilities: prodCapabilities,
          renderSettings: prodRenderSettings,
          referenceStyleProfile:
            prodVisualStyle === 'reference_match' ? refStyleProfile : undefined,
        });

        const updatedSettings = await updateStoryVisualSettings(story.storyId, {
          visualStyle: effectiveStyle,
          styleIntensity: projectIntensity,
          colorPalette: projectPalette as any,
          customColorPalette: projectCustomPalette,
          defaultLighting: projectLighting as any,
          customLighting: projectCustomLighting,
          backgroundComplexity: projectComplexity,
          aspectRatio: effectiveRatio,
          customStyleInstructions: projectCustomInstructions,
        });
        updatedVisualStyle = updatedSettings.visualStyle;
      }

      // 4. Notify parent
      onStoryUpdated({
        ...updatedMetadata,
        title: title.trim(),
        logline: logline.trim(),
        lesson: lesson.trim(),
        audience: audience.trim(),
        genre: genre.trim(),
        topic: topic.trim(),
        targetDuration: targetDurationMs,
        characters: updatedChars,
        ...(updatedVisualStyle ? { visualStyle: updatedVisualStyle } : {}),
      });

      onClose();
    } catch (err: any) {
      console.error('Failed to save story details:', err);
      setErrorMsg(err.message || 'Failed to update story');
    } finally {
      setIsSaving(false);
    }
  };

  const handleRegenerateStory = async () => {
    try {
      setIsRegenerating(true);
      setErrorMsg(null);

      const targetDurationSeconds =
        typeof targetDuration === 'number' && targetDuration > 0
          ? targetDuration
          : undefined;

      await regenerateStoryContent(story.storyId, {
        topic: topic.trim() || title.trim(),
        title: title.trim(),
        ageGroup: audience,
        desiredDurationSeconds: targetDurationSeconds,
        genre: genre.trim(),
        lesson: lesson.trim(),
        characterIds: linkedCharacterIds,
      });

      setShowRegenerateConfirm(false);
      onClose();
      if (onStoryRegenerated) {
        onStoryRegenerated();
      }
    } catch (err: any) {
      console.error('Failed to regenerate story:', err);
      setErrorMsg(err.message || 'Failed to regenerate story');
    } finally {
      setIsRegenerating(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="ed-details-overlay" onClick={() => { if (!isSaving && !isRegenerating && !isSavingStyle) onClose(); }}>
      <div className="ed-details-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Story Details & Roles">
        {/* Modal Header */}
        <div className="ed-details-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span className="ed-details-badge">Story Studio</span>
            <span style={{ fontSize: '15px', fontWeight: 600, color: 'var(--ed-text)' }}>
              Story Details & Roles
            </span>
          </div>

          <button
            type="button"
            className="ed-btn ed-btn-ghost"
            onClick={() => { if (!isSaving && !isRegenerating && !isSavingStyle) onClose(); }}
            disabled={isSaving || isRegenerating || isSavingStyle}
            aria-label="Close"
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--ed-text-muted)',
              cursor: 'pointer',
              padding: '6px',
              borderRadius: '6px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <CloseIcon size={18} />
          </button>
        </div>

        {/* Story Regeneration Confirmation Dialog */}
        {showRegenerateConfirm && (
          <div
            style={{
              padding: '12px 18px',
              background: 'rgba(239, 68, 68, 0.12)',
              borderBottom: '1px solid rgba(239, 68, 68, 0.3)',
              color: 'var(--ed-text)',
              fontSize: '12px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
              flexShrink: 0,
            }}
          >
            <div>
              <div style={{ fontWeight: 600, color: '#ef4444', marginBottom: '2px' }}>
                ⚠️ Confirm Full Story Regeneration
              </div>
              <div style={{ color: 'var(--ed-text-muted)' }}>
                This will use AI to regenerate the entire narrative, replacing current scenes, dialogue, and character actions.
              </div>
            </div>
            <div style={{ display: 'flex', gap: '8px', flexShrink: 0 }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleRegenerateStory}
                disabled={isRegenerating}
                style={{ background: '#dc2626', borderColor: '#b91c1c', fontSize: '11px', padding: '6px 12px' }}
              >
                {isRegenerating ? 'Generating...' : 'Yes, Regenerate'}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowRegenerateConfirm(false)}
                disabled={isRegenerating}
                style={{ fontSize: '11px', padding: '6px 12px' }}
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {errorMsg && (
          <div style={{ padding: '10px 16px', background: 'rgba(239, 68, 68, 0.15)', color: '#ef4444', borderBottom: '1px solid rgba(239, 68, 68, 0.25)', fontSize: '12px' }}>
            {errorMsg}
          </div>
        )}

        {/* Tab Navigation */}
        <div className="ed-details-tabs">
          <button
            type="button"
            className={`ed-details-tab ${activeTab === 'details' ? 'active' : ''}`}
            onClick={() => setActiveTab('details')}
          >
            📖 Narrative & Metadata
          </button>
          <button
            type="button"
            className={`ed-details-tab ${activeTab === 'characters' ? 'active' : ''}`}
            onClick={() => setActiveTab('characters')}
          >
            👥 Characters ({linkedCharacterIds.length} linked)
          </button>
          <button
            type="button"
            className={`ed-details-tab ${activeTab === 'flow' ? 'active' : ''}`}
            onClick={() => setActiveTab('flow')}
          >
            <SparklesIcon size={12} color="#a78bfa" />
            <span>Google Flow Project</span>
            {isFlowConnected && (
              <span style={{ fontSize: '10px', background: 'rgba(16, 185, 129, 0.2)', color: '#34d399', padding: '1px 6px', borderRadius: '10px' }}>
                Connected
              </span>
            )}
          </button>
          <button
            type="button"
            className={`ed-details-tab ${activeTab === 'style' ? 'active' : ''}`}
            onClick={() => setActiveTab('style')}
          >
            🎨 Visual Style & Art Direction
          </button>
        </div>

        {/* Tab Content */}
        <div className="ed-details-body">
          {/* TAB 1: DETAILS */}
          {activeTab === 'details' && (
            <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column' }}>
              <div className="ed-details-form-group">
                <label className="ed-details-label">Story Title *</label>
                <input
                  type="text"
                  className="ed-details-input"
                  style={{ width: '100%', fontSize: '14px' }}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Earth's Promise: The Four Seasons"
                  required
                />
              </div>

              <div className="ed-details-form-group">
                <label className="ed-details-label">Logline / Synopsis</label>
                <textarea
                  className="ed-details-textarea"
                  style={{ width: '100%', minHeight: '70px', fontSize: '13px', resize: 'vertical' }}
                  value={logline}
                  onChange={(e) => setLogline(e.target.value)}
                  placeholder="A concise summary of the story journey..."
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                <div className="ed-details-form-group">
                  <label className="ed-details-label">Target Audience / Age Group</label>
                  <select
                    className="ed-details-select"
                    style={{ width: '100%' }}
                    value={audience}
                    onChange={(e) => setAudience(e.target.value)}
                  >
                    <option value="All ages">All Ages (General)</option>
                    <option value="Adults">Adults (18+)</option>
                    <option value="Teens">Teens (13–17)</option>
                    <option value="Kids 8-12">Kids (8–12 years)</option>
                    <option value="4-7 years">Young Kids (4–7 years)</option>
                    <option value="2-4 years">Toddlers (2–4 years)</option>
                  </select>
                </div>

                <div className="ed-details-form-group">
                  <label className="ed-details-label">Genre</label>
                  <select
                    className="ed-details-select"
                    style={{ width: '100%' }}
                    value={genre}
                    onChange={(e) => setGenre(e.target.value)}
                  >
                    {STORY_GENRE_OPTIONS.map((g) => (
                      <option key={g.id} value={g.id}>{g.label}</option>
                    ))}
                    {!STORY_GENRE_OPTIONS.some((g) => g.id === genre) && (
                      <option value={genre}>{genre}</option>
                    )}
                  </select>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '16px' }}>
                <div className="ed-details-form-group">
                  <label className="ed-details-label">Moral Lesson / Theme</label>
                  <input
                    type="text"
                    className="ed-details-input"
                    style={{ width: '100%' }}
                    value={lesson}
                    onChange={(e) => setLesson(e.target.value)}
                    placeholder="e.g., Every season has a special purpose in nature"
                  />
                </div>

                <div className="ed-details-form-group">
                  <label className="ed-details-label">Target Duration (Seconds)</label>
                  <input
                    type="number"
                    min="1"
                    className="ed-details-input"
                    style={{ width: '100%' }}
                    value={targetDuration}
                    onChange={(e) =>
                      setTargetDuration(e.target.value === '' ? '' : parseInt(e.target.value, 10))
                    }
                    placeholder="e.g., 60"
                  />
                </div>
              </div>
            </form>
          )}

          {/* TAB 2: CHARACTERS */}
          {activeTab === 'characters' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--ed-text)' }}>
                    Connect Library Characters to this Story
                  </span>
                  <p style={{ fontSize: '11px', color: 'var(--ed-text-muted)', margin: '2px 0 0 0' }}>
                    Select which characters appear in this story. You can also build new characters in the Vector Rig Studio.
                  </p>
                </div>

                {onOpenCharacterBuilder && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      onClose();
                      onOpenCharacterBuilder();
                    }}
                    style={{ fontSize: '11px', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                  >
                    <PlusIcon size={12} />
                    <span>Open Rig Studio</span>
                  </button>
                )}
              </div>

              {isLoadingChars ? (
                <p style={{ color: 'var(--ed-text-muted)', fontSize: '12px' }}>Loading characters...</p>
              ) : allCharacters.length === 0 ? (
                <div style={{ padding: '24px', textAlign: 'center', background: 'var(--ed-surface-elevated)', borderRadius: '8px', border: '1px dashed var(--ed-border)' }}>
                  <p style={{ color: 'var(--ed-text-muted)', fontSize: '13px', margin: 0 }}>No characters in library yet.</p>
                  {onOpenCharacterBuilder && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => {
                        onClose();
                        onOpenCharacterBuilder();
                      }}
                      style={{ marginTop: '12px', fontSize: '12px' }}
                    >
                      + Create First Character
                    </button>
                  )}
                </div>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: '12px' }}>
                  {allCharacters.map((char) => {
                    const isLinked = linkedCharacterIds.includes(char.id);
                    const hasCustomAppearance = char.canonicalAppearance?.version === 1;

                    return (
                      <div
                        key={char.id}
                        onClick={() => handleToggleCharacter(char.id)}
                        className={`ed-details-char-card ${isLinked ? 'selected' : ''}`}
                      >
                        <div
                          style={{
                            width: '40px',
                            height: '40px',
                            borderRadius: '50%',
                            background: 'var(--ed-surface-hover)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontSize: '16px',
                            color: 'var(--ed-text)',
                            flexShrink: 0,
                          }}
                        >
                          {char.name ? char.name[0] : 'C'}
                        </div>

                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--ed-text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {char.name}
                          </div>
                          <div style={{ fontSize: '11px', color: 'var(--ed-text-muted)' }}>
                            {char.species} {hasCustomAppearance ? '• Vector Rig' : ''}
                          </div>
                        </div>

                        <div
                          style={{
                            width: '20px',
                            height: '20px',
                            borderRadius: '4px',
                            border: `1px solid ${isLinked ? 'var(--ed-accent)' : 'var(--ed-border)'}`,
                            background: isLinked ? 'var(--ed-accent)' : 'transparent',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            color: '#ffffff',
                            flexShrink: 0,
                          }}
                        >
                          {isLinked && <CheckIcon size={12} />}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: GOOGLE FLOW PROJECT */}
          {activeTab === 'flow' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ padding: '12px 14px', background: 'rgba(139, 92, 246, 0.08)', border: '1px solid rgba(139, 92, 246, 0.25)', borderRadius: '8px', fontSize: '13px', lineHeight: 1.4, color: 'var(--ed-text)' }}>
                <div style={{ fontWeight: 600, color: '#c4b5fd', marginBottom: '4px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <SparklesIcon size={14} color="#8b5cf6" />
                  <span>Google Flow Workspace Integration</span>
                </div>
                <div style={{ color: 'var(--ed-text-muted)', fontSize: '12px' }}>
                  Optionally link this story to its dedicated Google Flow project to easily organize character sheets, pose references, and storybook backgrounds.
                </div>
              </div>

              {/* Status Row */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '12px' }}>
                <span style={{ color: 'var(--ed-text-muted)', fontWeight: 600 }}>Connection Status:</span>
                {isFlowConnected ? (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '3px 10px', borderRadius: '12px', background: 'rgba(16, 185, 129, 0.15)', border: '1px solid rgba(16, 185, 129, 0.35)', color: '#34d399', fontWeight: 600 }}>
                    <CheckIcon size={12} />
                    <span>Connected</span>
                  </span>
                ) : (
                  <span style={{ display: 'inline-flex', alignItems: 'center', padding: '3px 10px', borderRadius: '12px', background: 'rgba(148, 163, 184, 0.15)', border: '1px solid rgba(148, 163, 184, 0.3)', color: 'var(--ed-text-muted)', fontWeight: 600 }}>
                    <span>Not Connected</span>
                  </span>
                )}
                {flowProjectId && (
                  <span style={{ fontFamily: 'monospace', fontSize: '11px', background: 'var(--ed-bg-alt, rgba(0, 0, 0, 0.25))', padding: '3px 8px', borderRadius: '6px', color: 'var(--ed-text-muted)' }}>
                    ID: {flowProjectId}
                  </span>
                )}
              </div>

              {/* Alerts */}
              {(flowLocalError || flowError) && (
                <div style={{ padding: '8px 12px', background: 'rgba(239, 68, 68, 0.15)', border: '1px solid rgba(239, 68, 68, 0.35)', borderRadius: '6px', color: '#fca5a5', fontSize: '12px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <AlertTriangleIcon size={13} color="#ef4444" />
                  <span>{flowLocalError || flowError}</span>
                </div>
              )}

              {flowSuccessMsg && (
                <div style={{ padding: '8px 12px', background: 'rgba(16, 185, 129, 0.15)', border: '1px solid rgba(16, 185, 129, 0.35)', borderRadius: '6px', color: '#6ee7b7', fontSize: '12px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <CheckIcon size={13} color="#10b981" />
                  <span>{flowSuccessMsg}</span>
                </div>
              )}

              {isFlowConnected && !isEditingFlow ? (
                <div style={{ background: 'var(--ed-bg-alt, rgba(15, 23, 42, 0.5))', border: '1px solid var(--ed-border, rgba(255, 255, 255, 0.08))', borderRadius: '8px', padding: '14px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  <div>
                    <div style={{ fontSize: '11px', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.5px', color: 'var(--ed-text-muted)', marginBottom: '4px' }}>
                      Connected Project URL:
                    </div>
                    <a
                      href={flowProjectUrl || `https://flow.google.com/project/${flowProjectId}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ color: '#38bdf8', textDecoration: 'none', fontSize: '13px', fontWeight: 500, wordBreak: 'break-all', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                    >
                      {flowProjectUrl || `https://flow.google.com/project/${flowProjectId}`}
                      <span>↗</span>
                    </a>
                  </div>

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => openFlowProject()}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                      title="Open in Google Flow in new tab"
                    >
                      <span>Open Google Flow</span>
                      <span>↗</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setIsEditingFlow(true)}
                      disabled={isFlowLoading}
                    >
                      Update Project
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={async () => {
                        if (!window.confirm('Disconnect this Google Flow project from this story?')) return;
                        setFlowLocalError(null);
                        try {
                          await disconnectFlow();
                          onStoryUpdated({ flowProjectId: null });
                          setIsEditingFlow(true);
                          setFlowInputUrl('');
                          setFlowSuccessMsg('Project disconnected.');
                          setTimeout(() => setFlowSuccessMsg(null), 3000);
                        } catch (err: any) {
                          setFlowLocalError(err.message || 'Failed to disconnect');
                        }
                      }}
                      disabled={isFlowLoading}
                      style={{ color: '#fca5a5', borderColor: 'rgba(239, 68, 68, 0.35)' }}
                    >
                      Disconnect Project
                    </button>
                  </div>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <div className="ed-details-form-group" style={{ marginBottom: 0 }}>
                    <label className="ed-details-label" htmlFor="story-flow-input">
                      Google Flow Project URL or ID
                    </label>
                    <input
                      id="story-flow-input"
                      type="text"
                      className="ed-details-input"
                      placeholder="https://flow.google.com/project/1d08d0de-5b98-40fa-b592-632130b536c5"
                      value={flowInputUrl}
                      onChange={(e) => setFlowInputUrl(e.target.value)}
                      disabled={isFlowLoading}
                      style={{ width: '100%' }}
                    />
                    <div style={{ fontSize: '11px', color: 'var(--ed-text-muted)', marginTop: '4px' }}>
                      Paste the link from your browser address bar when working inside your Google Flow project.
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: '8px' }}>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={isFlowLoading || !flowInputUrl.trim()}
                      onClick={async () => {
                        setFlowLocalError(null);
                        try {
                          const res = await connectFlow(flowInputUrl.trim());
                          onStoryUpdated({ flowProjectId: res.flowProjectId });
                          setIsEditingFlow(false);
                          setFlowSuccessMsg('Google Flow project connected successfully!');
                          setTimeout(() => setFlowSuccessMsg(null), 3500);
                        } catch (err: any) {
                          setFlowLocalError(err.message || 'Failed to connect');
                        }
                      }}
                    >
                      {isFlowLoading ? 'Connecting…' : isFlowConnected ? 'Update Project' : 'Connect Project'}
                    </button>
                    {isFlowConnected && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          setIsEditingFlow(false);
                          setFlowInputUrl(flowProjectUrl || '');
                          setFlowLocalError(null);
                        }}
                        disabled={isFlowLoading}
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 4: PROJECT VISUAL STYLE & VIDEO PRODUCTION CONFIG */}
          {activeTab === 'style' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', padding: '16px' }}>
              {isLoadingStyleConfig && (
                <div style={{ padding: '10px 12px', borderRadius: '6px', background: 'rgba(139, 92, 246, 0.1)', color: '#c4b5fd', fontSize: '11.5px' }}>
                  Loading saved visual style and production configuration...
                </div>
              )}
              <div>
                <h4 style={{ fontSize: '13px', fontWeight: 700, margin: '0 0 4px 0', color: 'var(--ed-text)' }}>
                  Visual Style &amp; Video Production Configuration
                </h4>
                <p style={{ fontSize: '11px', color: 'var(--ed-text-muted)', margin: 0, lineHeight: 1.4 }}>
                  Configure visual style, output format, and animation capabilities without losing story content.
                </p>
              </div>

              {styleSuccessMsg && (
                <div style={{ padding: '8px 12px', background: 'rgba(16, 185, 129, 0.15)', color: '#10b981', borderRadius: '6px', fontSize: '11.5px', border: '1px solid rgba(16, 185, 129, 0.3)' }}>
                  ✓ {styleSuccessMsg}
                </div>
              )}

              {/* 1. Production Visual Style (Affects Image Generation + Rendering) */}
              <div className="ed-details-form-group">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                  <label className="ed-details-label" style={{ margin: 0 }}>Visual Style Profile</label>
                  <span style={{ fontSize: '10px', padding: '2px 6px', borderRadius: '4px', background: 'rgba(139, 92, 246, 0.18)', color: '#c4b5fd' }}>
                    Affects Image Generation + Render
                  </span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '8px' }}>
                  {(
                    [
                      { id: 'illustrated_2d', label: '2D Storybook', desc: 'Crisp outlines & painted storybook textures' },
                      { id: 'stylized_3d', label: '3D Animation', desc: 'Stylized 3D characters, volume & soft lighting' },
                      { id: 'cinematic_hybrid', label: 'Cinematic Hybrid', desc: 'Detailed depth planes & atmospheric camera' },
                      { id: 'reference_match', label: 'Reference Match', desc: 'Match a reference style (preserves char identity)' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className={`ed-tool-btn ${prodVisualStyle === opt.id ? 'active' : ''}`}
                      style={{
                        padding: '8px 10px',
                        textAlign: 'left',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '2px',
                        background: prodVisualStyle === opt.id ? 'rgba(139, 92, 246, 0.28)' : undefined,
                        borderColor: prodVisualStyle === opt.id ? '#8b5cf6' : undefined,
                      }}
                      onClick={() => {
                        setProdVisualStyle(opt.id);
                        if (opt.id === 'stylized_3d') setProjectStyle('3d_animation');
                        else if (opt.id === 'cinematic_hybrid') setProjectStyle('cinematic');
                        else setProjectStyle('storybook_illustration');
                      }}
                    >
                      <strong style={{ fontSize: '11.5px', color: 'var(--ed-text)' }}>{opt.label}</strong>
                      <span style={{ fontSize: '10px', color: 'var(--ed-text-muted)' }}>{opt.desc}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Reference Match Style Profile (only shown when Reference Match is active) */}
              {prodVisualStyle === 'reference_match' && (
                <div style={{ padding: '10px 12px', borderRadius: '8px', border: '1px solid rgba(139, 92, 246, 0.35)', background: 'rgba(139, 92, 246, 0.08)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <strong style={{ fontSize: '11px', color: '#c4b5fd' }}>
                    Reference Style Profile (Style Only — Canonical Character Identity Preserved)
                  </strong>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                    <input
                      type="text"
                      className="ed-details-input"
                      placeholder="Rendering style (e.g., Soft 3D cel-shaded)"
                      value={refStyleProfile.renderingStyle}
                      onChange={(e) => setRefStyleProfile((p) => ({ ...p, renderingStyle: e.target.value }))}
                    />
                    <input
                      type="text"
                      className="ed-details-input"
                      placeholder="Lighting style (e.g., Warm golden hour)"
                      value={refStyleProfile.lightingStyle}
                      onChange={(e) => setRefStyleProfile((p) => ({ ...p, lightingStyle: e.target.value }))}
                    />
                    <input
                      type="text"
                      className="ed-details-input"
                      placeholder="Color palette (e.g., Pastel teal & amber)"
                      value={refStyleProfile.colorPalette}
                      onChange={(e) => setRefStyleProfile((p) => ({ ...p, colorPalette: e.target.value }))}
                    />
                    <input
                      type="text"
                      className="ed-details-input"
                      placeholder="Reference URL or asset ID (optional)"
                      value={refStyleProfile.referenceUrl || ''}
                      onChange={(e) => setRefStyleProfile((p) => ({ ...p, referenceUrl: e.target.value }))}
                    />
                  </div>
                </div>
              )}

              {/* 2. Video Output Format (Affects Image Generation + Rendering) */}
              <div className="ed-details-form-group">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                  <label className="ed-details-label" style={{ margin: 0 }}>Video Output Format</label>
                  <span style={{ fontSize: '10px', padding: '2px 6px', borderRadius: '4px', background: 'rgba(139, 92, 246, 0.18)', color: '#c4b5fd' }}>
                    Affects Image Generation + Render
                  </span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                  <button
                    type="button"
                    className={`ed-tool-btn ${prodOutputFormat === 'landscape_16_9' ? 'active' : ''}`}
                    style={{
                      padding: '8px 10px',
                      fontSize: '11.5px',
                      background: prodOutputFormat === 'landscape_16_9' ? '#8b5cf6' : undefined,
                      color: prodOutputFormat === 'landscape_16_9' ? '#fff' : undefined,
                      borderColor: prodOutputFormat === 'landscape_16_9' ? '#8b5cf6' : undefined,
                    }}
                    onClick={() => {
                      setProdOutputFormat('landscape_16_9');
                      setProjectAspectRatio('16:9');
                    }}
                  >
                    🖥️ 16:9 YouTube Landscape (1920×1080)
                  </button>
                  <button
                    type="button"
                    className={`ed-tool-btn ${prodOutputFormat === 'portrait_9_16' ? 'active' : ''}`}
                    style={{
                      padding: '8px 10px',
                      fontSize: '11.5px',
                      background: prodOutputFormat === 'portrait_9_16' ? '#8b5cf6' : undefined,
                      color: prodOutputFormat === 'portrait_9_16' ? '#fff' : undefined,
                      borderColor: prodOutputFormat === 'portrait_9_16' ? '#8b5cf6' : undefined,
                    }}
                    onClick={() => {
                      setProdOutputFormat('portrait_9_16');
                      setProjectAspectRatio('9:16');
                    }}
                  >
                    📱 9:16 YouTube Shorts (1080×1920)
                  </button>
                  {([
                    ['square_1_1', '1:1', '⬛ 1:1 Square (1080×1080)'],
                    ['portrait_4_5', '4:5', '🖼️ 4:5 Portrait feed (1080×1350)'],
                  ] as const).map(([formatValue, ratio, label]) => (
                    <button
                      key={formatValue}
                      type="button"
                      className={`ed-tool-btn ${prodOutputFormat === formatValue ? 'active' : ''}`}
                      style={{
                        padding: '8px 10px',
                        fontSize: '11.5px',
                        background: prodOutputFormat === formatValue ? '#8b5cf6' : undefined,
                        color: prodOutputFormat === formatValue ? '#fff' : undefined,
                        borderColor: prodOutputFormat === formatValue ? '#8b5cf6' : undefined,
                      }}
                      onClick={() => {
                        setProdOutputFormat(formatValue);
                        setProjectAspectRatio(ratio);
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {/* 3. Animation Preset (Affects Final Rendering) */}
              <div className="ed-details-form-group">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                  <label className="ed-details-label" style={{ margin: 0 }}>Animation Preset</label>
                  <span style={{ fontSize: '10px', padding: '2px 6px', borderRadius: '4px', background: 'rgba(16, 185, 129, 0.16)', color: '#6ee7b7' }}>
                    Affects Final Rendering
                  </span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px' }}>
                  {(
                    [
                      { id: 'full', label: 'Full' },
                      { id: 'standard', label: 'Standard' },
                      { id: 'cinematic_limited', label: 'Cinematic Limited' },
                      { id: 'custom', label: 'Custom' },
                    ] as const
                  ).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className={`ed-tool-btn ${prodAnimPreset === p.id ? 'active' : ''}`}
                      style={{
                        padding: '6px 8px',
                        fontSize: '11px',
                        textAlign: 'center',
                        background: prodAnimPreset === p.id ? '#8b5cf6' : undefined,
                        color: prodAnimPreset === p.id ? '#fff' : undefined,
                        borderColor: prodAnimPreset === p.id ? '#8b5cf6' : undefined,
                      }}
                      onClick={() => {
                        setProdAnimPreset(p.id);
                        if (p.id !== 'custom') {
                          setProdCapabilities(getCapabilitiesForAnimationPreset(p.id));
                        } else {
                          setShowAdvancedProd(true);
                        }
                      }}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* 4. Collapsible Advanced Technical Controls */}
              <div>
                <button
                  type="button"
                  className="ed-tool-btn"
                  style={{ fontSize: '11px', padding: '6px 10px' }}
                  onClick={() => setShowAdvancedProd((v) => !v)}
                >
                  {showAdvancedProd ? '▾ Hide Advanced Animation & Render Settings' : '▸ Show Advanced Animation & Render Settings'}
                </button>

                {showAdvancedProd && (
                  <div style={{ marginTop: '10px', padding: '12px', borderRadius: '8px', border: '1px solid var(--ed-border, #334155)', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <div>
                      <label className="ed-details-label">Animation Capability Toggles</label>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '6px', marginTop: '6px' }}>
                        {(
                          [
                            ['characterBodyAnimation', 'Body Animation'],
                            ['facialExpressions', 'Facial Expressions'],
                            ['lipSync', 'Lip Sync'],
                            ['cameraMovement', 'Camera Movement'],
                            ['dialogue', 'Dialogue'],
                            ['narration', 'Narration'],
                            ['environmentalAnimation', 'Environment Animation'],
                            ['animatedSubtitles', 'Subtitles'],
                            ['transitions', 'Transitions'],
                            ['backgroundMusic', 'Background Music'],
                            ['soundEffects', 'Sound Effects (Planned)'],
                          ] as Array<[keyof AnimationCapabilitiesConfig, string]>
                        ).map(([key, label]) => (
                          <label key={key} style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', color: 'var(--ed-text)', cursor: 'pointer' }}>
                            <input
                              type="checkbox"
                              checked={Boolean(prodCapabilities[key])}
                              onChange={(e) => {
                                setProdAnimPreset('custom');
                                setProdCapabilities((prev) => ({ ...prev, [key]: e.target.checked }));
                              }}
                            />
                            <span>{label}</span>
                          </label>
                        ))}
                      </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                      <div>
                        <label className="ed-details-label">Video Template</label>
                        <select
                          className="ed-details-input"
                          style={{ width: '100%' }}
                          value={prodRenderSettings.templateId || 'kids-story'}
                          onChange={(e) => {
                            const nextTpl = e.target.value as VideoTemplateId;
                            setProdRenderSettings((p) => ({
                              ...p,
                              templateId: nextTpl,
                              ...(nextTpl === 'poetic-painting' ? { backgroundMode: 'include_characters', captionPosition: 'top' } : {}),
                            }));
                            if (nextTpl === 'poetic-painting' && ['storybook_illustration', 'storybook_illustrated'].includes(projectStyle)) {
                              setProjectStyle('oil_painting_easel');
                            }
                          }}
                        >
                          {VIDEO_TEMPLATE_OPTIONS.map((t) => (
                            <option key={t.id} value={t.id}>{t.label}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="ed-details-label">Background Character Mode</label>
                        <select
                          className="ed-details-input"
                          style={{ width: '100%' }}
                          value={prodRenderSettings.backgroundMode || 'auto'}
                          onChange={(e) =>
                            setProdRenderSettings((p) => ({
                              ...p,
                              backgroundMode: e.target.value as BackgroundCompositionModeId,
                            }))
                          }
                        >
                          {BACKGROUND_MODE_OPTIONS.map((opt) => (
                            <option key={opt.id} value={opt.id}>{opt.label}</option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px' }}>
                      <div>
                        <label className="ed-details-label">Quality</label>
                        <select
                          className="ed-details-input"
                          style={{ width: '100%' }}
                          value={prodRenderSettings.quality}
                          onChange={(e) =>
                            setProdRenderSettings((p) => ({
                              ...p,
                              quality: e.target.value as '720p' | '1080p',
                            }))
                          }
                        >
                          <option value="1080p">1080p Full HD</option>
                          <option value="720p">720p Preview</option>
                        </select>
                      </div>
                      <div>
                        <label className="ed-details-label">FPS</label>
                        <select
                          className="ed-details-input"
                          style={{ width: '100%' }}
                          value={prodRenderSettings.fps}
                          onChange={(e) =>
                            setProdRenderSettings((p) => ({ ...p, fps: Number(e.target.value) || 30 }))
                          }
                        >
                          <option value={24}>24 fps</option>
                          <option value={30}>30 fps</option>
                        </select>
                      </div>
                      <div>
                        <label className="ed-details-label">Subtitles</label>
                        <select
                          className="ed-details-input"
                          style={{ width: '100%' }}
                          value={prodRenderSettings.subtitleTheme}
                          onChange={(e) =>
                            setProdRenderSettings((p) => ({
                              ...p,
                              subtitleTheme: e.target.value as any,
                            }))
                          }
                        >
                          {SUBTITLE_THEME_OPTIONS.map((st) => (
                            <option key={st.id} value={st.id}>{st.label}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="ed-details-label">Caption Position</label>
                        <select
                          className="ed-details-input"
                          style={{ width: '100%' }}
                          value={prodRenderSettings.captionPosition || ''}
                          onChange={(e) =>
                            setProdRenderSettings((p) => ({
                              ...p,
                              captionPosition: (e.target.value || undefined) as 'top' | 'middle' | 'bottom' | undefined,
                            }))
                          }
                        >
                          <option value="">Template Default</option>
                          <option value="bottom">Bottom Safe Area</option>
                          <option value="top">Top (Empty Canvas Space)</option>
                          <option value="middle">Middle</option>
                        </select>
                      </div>
                    </div>

                    {/* Legacy Canonical Visual Style Preset */}
                    <div className="ed-details-form-group" style={{ margin: 0 }}>
                      <label className="ed-details-label">Underlying Style Preset</label>
                      <select
                        className="ed-details-input"
                        style={{ width: '100%' }}
                        value={projectStyle}
                        onChange={(e) => setProjectStyle(e.target.value)}
                      >
                        <option value="storybook_illustration">Storybook Illustration (Classic Hand-Drawn)</option>
                        <option value="cinematic">Cinematic (Filmic Lighting &amp; Widescreen Depth)</option>
                        <option value="cartoon">Cartoon (2D Animated Colorful Vector)</option>
                        <option value="anime">Anime (Studio Ghibli Inspired Nature)</option>
                        <option value="oil_painting_easel">Oil Painting on Easel (Impasto Studio &amp; Negative Space)</option>
                        <option value="oil_painting">Oil Painting (Full Canvas Impasto)</option>
                        <option value="3d_animation">3D Animation (Modern Pixar/Disney Style)</option>
                        <option value="stylized_realism">Stylized Realism (Naturalistic with Artistic Touch)</option>
                        <option value="fantasy_illustration">Fantasy Illustration (Magical &amp; Painterly)</option>
                        <option value="watercolor">Watercolor (Dreamy Textured Washes)</option>
                        <option value="pixel_art">Pixel Art (Charming Retro Gameworld)</option>
                        <option value="custom">Custom (User-Defined Aesthetic)</option>
                      </select>
                    </div>
                  </div>
                )}
              </div>

              {/* 2. Style Intensity & Complexity */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div className="ed-details-form-group">
                  <label className="ed-details-label">Style Intensity</label>
                  <select
                    className="ed-details-input"
                    style={{ width: '100%' }}
                    value={projectIntensity}
                    onChange={(e) => setProjectIntensity(e.target.value as any)}
                  >
                    <option value="subtle">Subtle (Understated & Gentle)</option>
                    <option value="balanced">Balanced (Recommended Default)</option>
                    <option value="strong">Strong (Expressive & Distinctive)</option>
                  </select>
                </div>

                <div className="ed-details-form-group">
                  <label className="ed-details-label">Background Complexity</label>
                  <select
                    className="ed-details-input"
                    style={{ width: '100%' }}
                    value={projectComplexity}
                    onChange={(e) => setProjectComplexity(e.target.value as any)}
                  >
                    <option value="simple">Simple (Clean & Uncluttered)</option>
                    <option value="balanced">Balanced (Rich Depth & Staging)</option>
                    <option value="detailed">Detailed (Intricate & Layered)</option>
                  </select>
                </div>
              </div>

              {/* 3. Color Palette & Default Lighting */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div className="ed-details-form-group">
                  <label className="ed-details-label">Color Palette</label>
                  <select
                    className="ed-details-input"
                    style={{ width: '100%' }}
                    value={projectPalette}
                    onChange={(e) => setProjectPalette(e.target.value)}
                  >
                    <option value="vibrant">Vibrant (Joyful Saturated Primaries)</option>
                    <option value="warm">Warm (Golden, Amber, Sunlit)</option>
                    <option value="cool">Cool (Teals, Blues, Fresh Morning)</option>
                    <option value="pastel">Pastel (Soft Candy & Gentle Hues)</option>
                    <option value="natural">Natural (Earth Tones & Forest Greens)</option>
                    <option value="muted">Muted (Sophisticated & Desaturated)</option>
                    <option value="dark_dramatic">Dark / Dramatic (Moody & High Contrast)</option>
                    <option value="custom">Custom Color Palette...</option>
                  </select>
                  {projectPalette === 'custom' && (
                    <input
                      type="text"
                      className="ed-details-input"
                      style={{ width: '100%', marginTop: '6px' }}
                      value={projectCustomPalette}
                      onChange={(e) => setProjectCustomPalette(e.target.value)}
                      placeholder="e.g., Emerald green, lavender purple, brushed gold"
                    />
                  )}
                </div>

                <div className="ed-details-form-group">
                  <label className="ed-details-label">Default Lighting</label>
                  <select
                    className="ed-details-input"
                    style={{ width: '100%' }}
                    value={projectLighting}
                    onChange={(e) => setProjectLighting(e.target.value)}
                  >
                    <option value="soft_daylight">Soft Daylight (Gentle Fill & Ambient Rim)</option>
                    <option value="bright_daytime">Bright Daytime (Clear Sunny High-Key)</option>
                    <option value="golden_hour">Golden Hour (Warm Volumetric Rays)</option>
                    <option value="sunset">Sunset (Rich Warm Gradients)</option>
                    <option value="night">Night (Deep Indigo with Cozy Lanterns)</option>
                    <option value="moonlight">Moonlight (Silvery Luminous Highlights)</option>
                    <option value="dramatic_cinematic">Dramatic Cinematic (Atmospheric Depth)</option>
                    <option value="diffused">Diffused (Soft Gentle Cloud Cover)</option>
                    <option value="custom">Custom Lighting...</option>
                  </select>
                  {projectLighting === 'custom' && (
                    <input
                      type="text"
                      className="ed-details-input"
                      style={{ width: '100%', marginTop: '6px' }}
                      value={projectCustomLighting}
                      onChange={(e) => setProjectCustomLighting(e.target.value)}
                      placeholder="e.g., Bioluminescent blue mushrooms lighting up cavern"
                    />
                  )}
                </div>
              </div>

              {/* 4. Default Aspect Ratio */}
              <div className="ed-details-form-group">
                <label className="ed-details-label">Default Aspect Ratio</label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px' }}>
                  {(['16:9', '9:16', '1:1', '4:5'] as const).map((fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      className={`ed-tool-btn ${projectAspectRatio === fmt ? 'active' : ''}`}
                      style={{
                        padding: '6px 8px',
                        fontSize: '11px',
                        textAlign: 'center',
                        background: projectAspectRatio === fmt ? '#8b5cf6' : undefined,
                        color: projectAspectRatio === fmt ? '#fff' : undefined,
                        borderColor: projectAspectRatio === fmt ? '#8b5cf6' : undefined,
                      }}
                      onClick={() => setProjectAspectRatio(fmt)}
                    >
                      {fmt} {fmt === '16:9' ? '(Landscape)' : fmt === '9:16' ? '(Portrait)' : fmt === '1:1' ? '(Square)' : '(Social)'}
                    </button>
                  ))}
                </div>
              </div>

              {/* 5. Custom Project-Wide Style Instructions */}
              <div className="ed-details-form-group">
                <label className="ed-details-label">Custom Project Style Instructions (Optional)</label>
                <textarea
                  className="ed-details-textarea"
                  rows={2}
                  style={{ width: '100%', fontSize: '11px', resize: 'vertical' }}
                  value={projectCustomInstructions}
                  onChange={(e) => setProjectCustomInstructions(e.target.value)}
                  placeholder="e.g., Use hand-carved wooden motifs, round friendly edges, gentle glowing flora..."
                />
              </div>

              {/* Save Project Visual Style Button */}
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '8px' }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleSaveVisualSettings}
                  disabled={isSavingStyle}
                  style={{ background: '#7c3aed', borderColor: '#7c3aed', fontSize: '12px', padding: '8px 16px' }}
                >
                  <SparklesIcon size={13} />
                  <span>{isSavingStyle ? 'Saving Defaults...' : 'Save Project Visual Style'}</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="ed-details-footer">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setShowRegenerateConfirm(true)}
            disabled={isSaving || isRegenerating}
            style={{
              background: 'rgba(239, 68, 68, 0.1)',
              borderColor: '#ef4444',
              color: '#ef4444',
              fontSize: '12px',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
            }}
            title="Regenerate all story scenes and dialogue using AI"
          >
            <SparklesIcon size={13} />
            <span>Regenerate Story (AI)</span>
          </button>

          <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={onClose}
              disabled={isSaving || isRegenerating || isSavingStyle}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={handleSave}
              disabled={isSaving || isRegenerating || isSavingStyle || (activeTab === 'style' && isLoadingStyleConfig)}
            >
              {isSaving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default StoryDetailsModal;

