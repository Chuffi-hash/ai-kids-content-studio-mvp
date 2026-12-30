import React, { useState, useEffect, useCallback } from "react";
import { ScriptTemplateWizard } from "./ScriptTemplateWizard";
import { Character } from "../../services/character.service";
import { MusicTrackInfo } from "../../services/editor.service";
import { AIDirectorNewCharacterInput } from "../../types/editor";
import {
  BACKGROUND_MODE_OPTIONS,
  BackgroundCompositionModeId,
  FPS_OPTIONS,
  getDefaultSubtitleThemeForTemplate,
  OUTPUT_FORMAT_OPTIONS,
  OutputAspectRatioId,
  RESOLUTION_OPTIONS,
  STORY_GENRE_OPTIONS,
  SUBTITLE_THEME_OPTIONS,
  SubtitleThemeId,
  VIDEO_TEMPLATE_OPTIONS,
  VideoTemplateId,
} from "../editor/productionOptions";
import { CharacterPickerModal } from "./CharacterPickerModal";
import { SparklesIcon, PlusIcon, UsersIcon, CheckIcon, TrashIcon, FilmIcon } from "../common/Icons";
import "./story.css";

export interface StoryFormState {
  topic: string;
  ageGroup: string;
  audience?: string;
  desiredDurationSeconds: number;
  language: string;
  title?: string;
  genre: string;
  visualStyle: string;
  backgroundMode?: BackgroundCompositionModeId;
  lesson: string;
  sceneCount?: number;
  tone?: string;
  contentRestrictions?: string;
  characterIds: string[];
  newCharacters?: AIDirectorNewCharacterInput[];
  format?: OutputAspectRatioId;
  resolution?: "720p" | "1080p";
  fps?: number;
  templateId?: VideoTemplateId;
  subtitleTheme?: SubtitleThemeId;
  backgroundMusic?: string;
  musicVolume?: number;
  ttsProvider?: string;
}

interface StoryBuilderProps {
  initialState?: Partial<StoryFormState>;
  initialMode?: "generate" | "director" | "import";
  characters: Character[];
  musicTracks?: MusicTrackInfo[];
  ttsProviders?: Array<{ id: string; name: string; available: boolean; model?: string; isFree?: boolean }>;
  loading?: boolean;
  onGenerate: (data: StoryFormState) => void;
  onLaunchDirector?: (data: StoryFormState) => void;
  onImport?: (data: {
    rawText: string;
    title?: string;
    language?: string;
    format?: string;
    genre?: string;
    visualStyle?: string;
    backgroundMode?: BackgroundCompositionModeId;
    targetDurationSeconds?: number;
    /** kokoro or fish_audio: voices given to new characters and the narrator. */
    voiceEngine?: string;
    templateId?: string;
  }) => void;
}

const defaultState: StoryFormState = {
  topic: "",
  ageGroup: "All ages",
  audience: "",
  desiredDurationSeconds: 0,
  language: "Hindi",
  title: "",
  genre: "Adventure",
  visualStyle: "Storybook",
  backgroundMode: "auto",
  lesson: "",
  sceneCount: undefined,
  tone: "cheerful",
  contentRestrictions: "",
  characterIds: [],
  newCharacters: [],
  format: "16:9",
  resolution: "720p",
  fps: 30,
  templateId: "kids-story",
  subtitleTheme: "speech-bubble",
  backgroundMusic: "gentle-storybook",
  musicVolume: 0.2,
  ttsProvider: "",
};

export const INSPIRATION_CHIPS = [
  {
    id: "space-explorer",
    emoji: "🚀",
    label: "Space Explorer",
    category: "Adventure • 4–7 yrs",
    theme: "space",
    prompt:
      "Pip the bear and Sammy build a cardboard rocket that flies them to a glowing candy planet.",
    genre: "Adventure",
    ageGroup: "All ages",
  },
  {
    id: "secret-treehouse",
    emoji: "🌲",
    label: "Secret Treehouse",
    category: "Adventure • 4–7 yrs",
    theme: "treehouse",
    prompt:
      "In the whispering woods, Pip discovers a hidden treehouse full of curious musical instruments and woodland friends.",
    genre: "Adventure",
    ageGroup: "All ages",
  },
  {
    id: "painting-robot",
    emoji: "🎨",
    label: "Painting Robot",
    category: "Friendship • 4–7 yrs",
    theme: "robot",
    prompt:
      "Sparky the little robot is shy about showing his colorful paintings until his friends help him create a rainbow mural.",
    genre: "Friendship",
    ageGroup: "All ages",
  },
  {
    id: "gentle-dinosaur",
    emoji: "🦕",
    label: "Gentle Dinosaur",
    category: "Learning • 2–4 yrs",
    theme: "dino",
    prompt:
      "A tiny gentle dinosaur is nervous on his first day at preschool until a kind bear shares his building blocks.",
    genre: "Educational",
    ageGroup: "2-4 years",
  },
  {
    id: "cloud-lullaby",
    emoji: "🌙",
    label: "Cloud Lullaby",
    category: "Bedtime • 2–4 yrs",
    theme: "lullaby",
    prompt:
      "A sleepy little bear floats on a soft silver cloud, waving goodnight to the twinkling moon and gentle star friends.",
    genre: "Bedtime",
    ageGroup: "2-4 years",
  },
  {
    id: "ocean-quest",
    emoji: "🌊",
    label: "Ocean Quest",
    category: "Adventure • 7–10 yrs",
    theme: "ocean",
    prompt:
      "Sammy explores a magical coral reef with playful dolphins to find a lost glowing seashell for the sea turtle king.",
    genre: "Adventure",
    ageGroup: "7-10 years",
  },
];

export default function StoryBuilder({
  initialState = {},
  initialMode = "generate",
  characters = [],
  musicTracks = [],
  ttsProviders = [],
  loading = false,
  onGenerate,
  onLaunchDirector,
  onImport,
}: StoryBuilderProps) {
  const [form, setForm] = useState<StoryFormState>({
    ...defaultState,
    ...initialState,
  });
  const [errors, setErrors] = useState<{ topic?: string }>({});
  const [selectedSparkId, setSelectedSparkId] = useState<string | null>(null);
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [hasCustomSubtitleTheme, setHasCustomSubtitleTheme] = useState(
    Boolean(initialState.subtitleTheme),
  );
  const [newCharDraft, setNewCharDraft] = useState<AIDirectorNewCharacterInput>({
    name: "",
    species: "human",
    description: "",
  });

  function handleToggleCharacter(id: string) {
    setForm((prev) => ({
      ...prev,
      characterIds: prev.characterIds.includes(id)
        ? prev.characterIds.filter((c) => c !== id)
        : [...prev.characterIds, id],
    }));
  }

  function handleAddNewCharacter() {
    const trimmedName = newCharDraft.name.trim();
    if (!trimmedName) return;
    setForm((prev) => ({
      ...prev,
      newCharacters: [
        ...(prev.newCharacters || []),
        {
          name: trimmedName,
          species: newCharDraft.species?.trim() || "human",
          description: newCharDraft.description?.trim() || undefined,
        },
      ],
    }));
    setNewCharDraft({ name: "", species: "human", description: "" });
  }

  function handleRemoveNewCharacter(index: number) {
    setForm((prev) => ({
      ...prev,
      newCharacters: (prev.newCharacters || []).filter((_, idx) => idx !== index),
    }));
  }

  function handleSelectInspiration(item: (typeof INSPIRATION_CHIPS)[0]) {
    setForm((prev) => ({
      ...prev,
      topic: item.prompt,
      genre: item.genre,
      ageGroup: item.ageGroup,
    }));
    setSelectedSparkId(item.id);
    setErrors((prev) => ({ ...prev, topic: undefined }));
  }

  function handleTopicChange(val: string) {
    setForm((prev) => ({ ...prev, topic: val }));
    setErrors((prev) => ({ ...prev, topic: undefined }));
    const match = INSPIRATION_CHIPS.find((c) => c.prompt === val);
    setSelectedSparkId(match ? match.id : null);
  }

  function validateAiForm(): boolean {
    const newErrors: { topic?: string } = {};

    if (!form.topic.trim()) {
      newErrors.topic =
        "Please enter a story concept or choose a Story Spark inspiration.";
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  }

  function handleGenerate() {
    if (!validateAiForm()) return;
    onGenerate(form);
  }

  function handleDirectorLaunch() {
    if (!validateAiForm()) return;
    if (onLaunchDirector) {
      onLaunchDirector(form);
    }
  }

  const [studioMode, setStudioMode] = useState<"generate" | "director" | "import">(
    initialMode,
  );
  const [importText, setImportText] = useState<string>("");
  const [importTitle, setImportTitle] = useState<string>("");
  const [importLanguage, setImportLanguage] = useState<string>("Hindi");
  const [importVoiceEngine, setImportVoiceEngine] = useState<"kokoro" | "fish_audio" | "edge_tts">("kokoro");
  const [importTemplateId, setImportTemplateId] = useState<string | undefined>(undefined);
  const [importVisualStyle, setImportVisualStyle] = useState<string>("Auto");
  const [importBackgroundMode, setImportBackgroundMode] = useState<BackgroundCompositionModeId>("auto");
  const [exampleList, setExampleList] = useState<Array<{ id: string; file: string; title: string; language: string; description: string }>>([]);

  useEffect(() => {
    const base = (import.meta as any).env?.BASE_URL || '/';
    fetch(`${base}script-templates/index.json`)
      .then((r) => r.json())
      .then(setExampleList)
      .catch(() => {/* ignore */});
  }, []);

  const loadExampleScript = useCallback(async (file: string, language: string) => {
    const base = (import.meta as any).env?.BASE_URL || '/';
    const text = await fetch(`${base}script-templates/${file}`).then((r) => r.text());
    setImportText(text);
    setImportError(null);
    if (language === 'Hindi' || language === 'hi') setImportLanguage('Hindi');
    else if (language === 'English' || language === 'en') setImportLanguage('English');
    // Auto-fill title and voice engine from the JSON if available
    try {
      const parsed = JSON.parse(text);
      const parsedStory = (parsed.story && typeof parsed.story === 'object') ? parsed.story : {};
      const t = parsed.title || parsedStory.title;
      const ve = parsed.voiceEngine || parsedStory.voiceEngine;
      const tpl = parsed.templateId || parsedStory.templateId;
      const ar = parsed.aspectRatio || parsedStory.aspectRatio;
      const gn = parsed.genre || parsedStory.genre;
      const vs = parsed.visualStyle || parsedStory.visualStyle;
      const bm = parsed.backgroundMode || parsedStory.backgroundMode;
      if (t) setImportTitle(t);
      if (ve) setImportVoiceEngine(ve as "kokoro" | "fish_audio" | "edge_tts");
      if (tpl) setImportTemplateId(tpl as string);
      else setImportTemplateId(undefined);
      if (ar && ["16:9","9:16","1:1","4:5"].includes(ar)) setImportFormat(ar as any);
      if (gn && typeof gn === 'string') setImportGenre(gn);
      if (vs && typeof vs === 'string') setImportVisualStyle(vs);
      if (bm === 'include_characters' || bm === 'environment_only' || bm === 'auto') {
        setImportBackgroundMode(bm);
      } else if (tpl === 'poetic-painting' || /oil_painting|easel/i.test(String(vs || ''))) {
        setImportBackgroundMode('include_characters');
      }
    } catch {/* not JSON, that's fine */}
  }, []);
  // Auto-read settings from pasted JSON
  useEffect(() => {
    if (!importText.trim()) return;
    try {
      const parsed = JSON.parse(importText);
      const parsedStory = (parsed.story && typeof parsed.story === 'object') ? parsed.story : {};
      const t = parsed.title || parsedStory.title;
      const ve = parsed.voiceEngine || parsedStory.voiceEngine;
      const tpl = parsed.templateId || parsedStory.templateId;
      const ar = parsed.aspectRatio || parsedStory.aspectRatio;
      const lang = parsed.language || parsedStory.language;
      const gn = parsed.genre || parsedStory.genre;
      const vs = parsed.visualStyle || parsedStory.visualStyle;
      const bm = parsed.backgroundMode || parsedStory.backgroundMode;
      if (t) setImportTitle(t);
      if (ve && ['kokoro','fish_audio','edge_tts','edge'].includes(ve)) {
        setImportVoiceEngine((ve === 'edge' ? 'edge_tts' : ve) as 'kokoro' | 'fish_audio' | 'edge_tts');
      }
      if (tpl) setImportTemplateId(tpl as string);
      if (ar && ['16:9','9:16','1:1','4:5'].includes(ar)) {
        setImportFormat(ar as any);
      }
      if (gn && typeof gn === 'string') setImportGenre(gn);
      if (vs && typeof vs === 'string') setImportVisualStyle(vs);
      if (bm === 'include_characters' || bm === 'environment_only' || bm === 'auto') {
        setImportBackgroundMode(bm);
      }
      if (lang === 'hi' || lang === 'Hindi') setImportLanguage('Hindi');
      else if (lang === 'en' || lang === 'English') setImportLanguage('English');
    } catch { /* not JSON — ignore */ }
  }, [importText]);

  const [importDuration, setImportDuration] = useState<number>(0); // 0 = No Limit (Auto / Full Script Length)
  const [isCustomDuration, setIsCustomDuration] = useState<boolean>(false);
  const [customDurationInput, setCustomDurationInput] = useState<string>("120");
  const [importFormat, setImportFormat] = useState<"16:9" | "9:16" | "1:1" | "4:5">("16:9");
  const [importGenre, setImportGenre] = useState<string>("Auto"); // Auto = Auto-Detect from Script (No Limit)
  const [isCustomGenre, setIsCustomGenre] = useState<boolean>(false);
  const [customGenreInput, setCustomGenreInput] = useState<string>("");
  const [customAiGenreInput, setCustomAiGenreInput] = useState<string>("");
  const [importError, setImportError] = useState<string | null>(null);

  React.useEffect(() => {
    if (initialMode) {
      setStudioMode(initialMode);
    }
  }, [initialMode]);

  React.useEffect(() => {
    if (initialState && Object.keys(initialState).length > 0) {
      setForm((prev) => ({
        ...prev,
        ...initialState,
      }));
      if (initialState.subtitleTheme) {
        setHasCustomSubtitleTheme(true);
      }
    }
  }, [initialState]);

  function handleImportSubmit() {
    if (!importText.trim()) {
      setImportError("Please enter or paste your story script.");
      return;
    }
    setImportError(null);

    const parsedCustomDuration = parseInt(customDurationInput, 10);
    const effectiveDuration = isCustomDuration
      ? (Number.isFinite(parsedCustomDuration) && parsedCustomDuration > 0 ? parsedCustomDuration : 0)
      : importDuration;

    const effectiveGenre = isCustomGenre && customGenreInput.trim()
      ? customGenreInput.trim()
      : (importGenre === "Auto" ? undefined : importGenre);

    if (onImport) {
      onImport({
        rawText: importText,
        title: importTitle || undefined,
        language: importLanguage,
        format: importFormat,
        genre: effectiveGenre,
        visualStyle: importVisualStyle === "Auto" ? undefined : importVisualStyle,
        backgroundMode: importBackgroundMode,
        targetDurationSeconds: effectiveDuration,
        voiceEngine: importVoiceEngine,
        templateId: importTemplateId,
      });
    }
  }

  const estimatedScenes =
    form.desiredDurationSeconds === 0
      ? "Auto / Full Story"
      : form.desiredDurationSeconds <= 30
        ? "3"
        : form.desiredDurationSeconds <= 60
          ? "4"
          : "5–6";

  return (
    <div className="story-studio-workbench">
      {/* Studio Mode Selector (AI Story Draft vs Complete AI Director vs Script Import) */}
      <div className="studio-mode-selector">
        <div
          className={`studio-mode-card mode-generate ${studioMode === "generate" ? "active" : ""}`}
          onClick={() => setStudioMode("generate")}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && setStudioMode("generate")}
        >
          <div className="studio-mode-header">
            <span className="studio-mode-icon">✨</span>
            <strong className="studio-mode-title">
              A. Create Story Draft
            </strong>
          </div>
          <p className="studio-mode-desc">
            Generate a structured story script and storyboard scenes to review and edit before rendering.
          </p>
        </div>

        <div
          className={`studio-mode-card mode-director ${studioMode === "director" ? "active" : ""}`}
          onClick={() => setStudioMode("director")}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && setStudioMode("director")}
        >
          <div className="studio-mode-header">
            <span className="studio-mode-icon">🎬</span>
            <strong className="studio-mode-title">
              B. Create Complete Video with AI Director
            </strong>
          </div>
          <p className="studio-mode-desc">
            Enter one prompt to produce the story, scenes, backgrounds, narration, dialogues, lip-sync, and final MP4.
          </p>
        </div>

        <div
          className={`studio-mode-card mode-import ${studioMode === "import" ? "active" : ""}`}
          onClick={() => setStudioMode("import")}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && setStudioMode("import")}
        >
          <div className="studio-mode-header">
            <span className="studio-mode-icon">📄</span>
            <strong className="studio-mode-title">
              C. Import Existing Script
            </strong>
          </div>
          <p className="studio-mode-desc">
            Paste a complete screenplay or Markdown script from Claude, Gemini, ChatGPT or another AI to convert into editable scenes.
          </p>
        </div>
      </div>

      {studioMode === "import" ? (
        <div className="studio-card studio-import-card">
          <div className="studio-import-topbar">
            <div>
              <h3 className="studio-import-title">
                Import or Write Story Script
              </h3>
              <p className="studio-import-desc">
                Paste from Claude, ChatGPT, Gemini, or type your own scenes.
                Automatically detects character dialogue, emotions, narration,
                and seasonal weather overlays.
              </p>
            </div>
            <div className="studio-import-actions">
              <button
                type="button"
                className="studio-btn-clear"
                onClick={() => {
                  setImportText("");
                  setImportTitle("");
                  setImportDuration(0);
                  setIsCustomDuration(false);
                  setImportGenre("Auto");
                  setIsCustomGenre(false);
                  setCustomGenreInput("");
                  setImportError(null);
                }}
              >
                Clear
              </button>
            </div>
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
              gap: "16px",
            }}
          >
            <div className="studio-field">
              <label className="studio-label">Story Title (Optional)</label>
              <input
                type="text"
                className="studio-input"
                placeholder="e.g., Earth's Promise: The Four Seasons"
                value={importTitle}
                onChange={(e) => setImportTitle(e.target.value)}
              />
            </div>

            <div className="studio-field">
              <label className="studio-label">
                Primary Language (Speech & Subtitles)
              </label>
              <select
                className="studio-input"
                value={importLanguage}
                onChange={(e) => setImportLanguage(e.target.value)}
              >
                <option value="Hindi">Hindi (हिन्दी)</option>
                <option value="English">English</option>
              </select>
            </div>

            <div className="studio-field">
              <label className="studio-label" htmlFor="import-voice-engine">
                Voice Engine
              </label>
              <select
                id="import-voice-engine"
                className="studio-input"
                data-testid="import-voice-engine"
                value={importVoiceEngine}
                onChange={(e) => setImportVoiceEngine(e.target.value as "kokoro" | "fish_audio" | "edge_tts")}
                title="Voices given to new characters and the narrator. Each character keeps its voice in every scene; change it later in the editor."
              >
                <option value="kokoro">
                  Kokoro (Local, free){importLanguage === "Hindi" ? " • Hindi voices" : " • 28 English voices"}
                </option>
                <option value="edge_tts">Edge TTS — Microsoft Neural (best Hindi)</option>
                <option value="fish_audio">
                  Fish Audio (Cloud, expressive){importLanguage === "Hindi" ? " • Pooja, Kabir, Rajnish" : " • Aria, Leo"}
                </option>
              </select>
            </div>

            <div className="studio-field">
              <label className="studio-label">Target Format</label>
              <select
                className="studio-input"
                value={importFormat}
                onChange={(e) => setImportFormat(e.target.value as any)}
              >
                <option value="16:9">16:9 Landscape (YouTube / Desktop)</option>
                <option value="9:16">
                  9:16 Vertical Reel / Short (Instagram / Shorts / TikTok)
                </option>
                <option value="1:1">1:1 Square (Instagram / Facebook)</option>
                <option value="4:5">4:5 Portrait (Instagram / Social)</option>
              </select>
            </div>

            <div className="studio-field">
              <label className="studio-label">Target Duration</label>
              <select
                className="studio-input"
                value={isCustomDuration ? "custom" : importDuration}
                onChange={(e) => {
                  if (e.target.value === "custom") {
                    setIsCustomDuration(true);
                  } else {
                    setIsCustomDuration(false);
                    setImportDuration(Number(e.target.value));
                  }
                }}
              >
                <option value={0}>♾️ No Limit / Script Length (Auto)</option>
                <option value={30}>30s (~2 scenes)</option>
                <option value={60}>60s (~4 scenes)</option>
                <option value={90}>90s (~5 scenes)</option>
                <option value={120}>2 min (~6 scenes)</option>
                <option value={180}>3 min (~8 scenes)</option>
                <option value={300}>5 min (~12 scenes)</option>
                <option value={600}>10 min (~20 scenes)</option>
                <option value={900}>15 min (Extended Story)</option>
                <option value="custom">✏️ Custom Duration...</option>
              </select>
              {isCustomDuration && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '6px' }}>
                  <input
                    type="number"
                    min="1"
                    className="studio-input"
                    placeholder="Enter seconds (e.g. 150)"
                    value={customDurationInput}
                    onChange={(e) => setCustomDurationInput(e.target.value)}
                    style={{ flex: 1 }}
                    autoFocus
                  />
                  <span style={{ fontSize: '12px', color: 'var(--ed-text-muted, #64748b)', whiteSpace: 'nowrap' }}>
                    seconds
                  </span>
                </div>
              )}
            </div>

            <div className="studio-field">
              <label className="studio-label">Genre</label>
              <select
                className="studio-input"
                value={isCustomGenre ? "custom" : importGenre}
                onChange={(e) => {
                  if (e.target.value === "custom") {
                    setIsCustomGenre(true);
                  } else {
                    setIsCustomGenre(false);
                    setImportGenre(e.target.value);
                  }
                }}
              >
                <option value="Auto">✨ Auto-Detect from Script (No Limit)</option>
                {STORY_GENRE_OPTIONS.map((g) => (
                  <option key={g.id} value={g.id}>{g.label}</option>
                ))}
                {importGenre !== "Auto" && importGenre !== "custom" && !STORY_GENRE_OPTIONS.some((g) => g.id === importGenre) && (
                  <option value={importGenre}>{importGenre}</option>
                )}
                <option value="custom">✏️ Custom Genre...</option>
              </select>
              {isCustomGenre && (
                <div style={{ marginTop: '6px' }}>
                  <input
                    type="text"
                    className="studio-input"
                    placeholder="Type custom genre (e.g. PoeticPainting, Mythology)..."
                    value={customGenreInput}
                    onChange={(e) => setCustomGenreInput(e.target.value)}
                    autoFocus
                  />
                </div>
              )}
            </div>

            <div className="studio-field">
              <label className="studio-label">Video Type / Template</label>
              <select
                className="studio-input"
                value={importTemplateId || ""}
                onChange={(e) => {
                  const next = e.target.value || undefined;
                  setImportTemplateId(next);
                  if (next === "poetic-painting") {
                    setImportBackgroundMode("include_characters");
                    if (importVisualStyle === "Auto") setImportVisualStyle("oil_painting_easel");
                    setImportFormat("9:16");
                  }
                }}
              >
                <option value="">Auto (Default Story)</option>
                {VIDEO_TEMPLATE_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>{opt.label}</option>
                ))}
              </select>
            </div>

            <div className="studio-field">
              <label className="studio-label">Background Composition Mode</label>
              <select
                className="studio-input"
                value={importBackgroundMode}
                onChange={(e) => setImportBackgroundMode(e.target.value as BackgroundCompositionModeId)}
                title="Choose whether background images stay character-free for 2D rigs or depict characters directly in painted/illustrated art"
              >
                {BACKGROUND_MODE_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>{opt.label}</option>
                ))}
              </select>
            </div>

            <div className="studio-field">
              <label className="studio-label">Visual Art Style</label>
              <select
                className="studio-input"
                value={importVisualStyle}
                onChange={(e) => {
                  const next = e.target.value;
                  setImportVisualStyle(next);
                  if (next === "oil_painting_easel" || next === "oil_painting") {
                    setImportBackgroundMode("include_characters");
                  }
                }}
              >
                <option value="Auto">Auto (Use Script Style)</option>
                <option value="storybook_illustration">Storybook Illustration</option>
                <option value="anime">Anime / Studio Ghibli</option>
                <option value="oil_painting_easel">Oil Painting on Easel (Poetic Impasto)</option>
                <option value="oil_painting">Oil Painting (Impasto Canvas)</option>
                <option value="watercolor">Soft Watercolor</option>
                <option value="3d_animation">3D Animation</option>
                <option value="cinematic">Cinematic Realism</option>
                {!["Auto", "storybook_illustration", "anime", "oil_painting_easel", "oil_painting", "watercolor", "3d_animation", "cinematic"].includes(importVisualStyle) && (
                  <option value={importVisualStyle}>{importVisualStyle}</option>
                )}
              </select>
            </div>
          </div>

          <ScriptTemplateWizard
            language={importLanguage}
            targetDurationSeconds={importDuration}
            aspectRatio={importFormat}
            onLoadExample={(text) => {
              setImportText(text);
              setImportError(null);
            }}
          />

          {exampleList.length > 0 && (
            <div style={{ marginBottom: 12 }}>
              <label style={{ fontSize: '11px', color: 'var(--color-text-secondary, #888)', display: 'block', marginBottom: 6 }}>
                📂 Load an example script
              </label>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {exampleList.map((ex) => (
                  <button
                    key={ex.id}
                    type="button"
                    title={ex.description}
                    style={{
                      fontSize: 12, padding: '5px 12px', borderRadius: 14,
                      border: '1px solid var(--color-border, #ddd)', background: 'var(--color-surface, #f8f8f8)',
                      cursor: 'pointer', color: 'var(--color-text, #333)',
                    }}
                    onClick={() => loadExampleScript(ex.file, ex.language)}
                  >
                    {ex.title} <span style={{ opacity: 0.5, fontSize: 10 }}>({ex.language})</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="studio-field">
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                marginBottom: "6px",
              }}
            >
              <label className="studio-label" style={{ margin: 0 }}>
                Story Script (Markdown, Screenplay, or JSON) *
              </label>
              <span className="studio-char-counter">
                {importText.length} characters
              </span>
            </div>
            <textarea
              className="studio-textarea"
              style={{
                fontFamily: "monospace",
                fontSize: "13px",
                minHeight: "260px",
                lineHeight: "1.5",
              }}
              placeholder={`# Title: Earth's Promise: The Four Seasons\n\n## Scene 1: Summer\nVisual: Golden meadow with sunshine rays...\nNarration: ग्रीष्म ऋतु में...\nEarth: नमस्ते दोस्तों! (Emotion: happy)\n\n## Scene 2: Monsoon\nVisual: Rain drops and rolling clouds...\nEarth: देखो बारिश! (Emotion: excited)`}
              value={importText}
              onChange={(e) => {
                setImportText(e.target.value);
                setImportError(null);
              }}
              rows={12}
            />
            {importError && (
              <span
                className="field-error"
                style={{
                  color: "#ef4444",
                  fontSize: "12px",
                  marginTop: "4px",
                  display: "block",
                }}
              >
                {importError}
              </span>
            )}
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <button
              type="button"
              className="studio-generate-btn"
              onClick={handleImportSubmit}
              disabled={loading}
              style={{
                minWidth: "240px",
                background: "linear-gradient(135deg, #0284c7, #38bdf8)",
              }}
            >
              {loading ? (
                <>
                  <span className="studio-spinner" aria-hidden="true" />
                  <span>Parsing & Creating Video Project...</span>
                </>
              ) : (
                <>
                  <span>🚀</span>
                  <span>Import & Create Video Project</span>
                </>
              )}
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* 1. Creative Story Sparks Row */}
          <div className="story-spark-bar">
            <div className="spark-bar-title">
              <SparklesIcon size={14} color="var(--studio-violet, #8b5cf6)" />
              <span>Story Sparks:</span>
            </div>
            <div
              className="spark-chips-container"
              role="region"
              aria-label="Story Spark Inspirations"
            >
              {INSPIRATION_CHIPS.map((chip) => {
                const isActive = selectedSparkId === chip.id;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    className={`spark-card spark-${chip.theme} ${isActive ? "active" : ""}`}
                    onClick={() => handleSelectInspiration(chip)}
                    title={`${chip.label} — ${chip.prompt}`}
                    aria-pressed={isActive}
                  >
                    <span className="spark-emoji">{chip.emoji}</span>
                    <div className="spark-body">
                      <span className="spark-label">{chip.label}</span>
                      <span className="spark-category">{chip.category}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Main Studio Two-Column Grid */}
          <div className="story-studio-grid">
            {/* LEFT COLUMN: The Story Prompt & Starring Cast */}
            <div className="story-studio-left">
              {/* Card 1: Core Prompt */}
              <div className="studio-card prompt-card">
                <div className="studio-card-header">
                  <div className="card-heading">
                    <span className="step-pill">1</span>
                    <h3>Story Concept & Prompt *</h3>
                  </div>
                  <span className="char-badge">{form.topic.length} chars</span>
                </div>

                <textarea
                  className="studio-textarea"
                  value={form.topic}
                  onChange={(e) => handleTopicChange(e.target.value)}
                  placeholder="e.g., Pip the gentle bear and Sammy find a glowing map in the whispering woods that leads to a secret musical treehouse..."
                  rows={3}
                  aria-label="Story Concept or Prompt"
                  aria-required="true"
                />

                {errors.topic && (
                  <div className="studio-error-badge" role="alert">
                    <span>⚠️</span>
                    <span>{errors.topic}</span>
                  </div>
                )}
              </div>

              {/* Card 2: Starring Cast Tray */}
              <div className="studio-card cast-card">
                <div className="studio-card-header">
                  <div className="card-heading">
                    <span className="step-pill">2</span>
                    <div>
                      <h3>Starring Cast</h3>
                      <span className="card-heading-meta">
                        {form.characterIds.length === 0
                          ? "Choose cast or let AI generate"
                          : `${form.characterIds.length} chosen`}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="cast-browse-btn"
                    onClick={() => setIsPickerOpen(true)}
                  >
                    <UsersIcon size={13} />
                    <span>+ Browse Library ({characters.length})</span>
                  </button>
                </div>

                <div
                  className="cast-avatars-tray"
                  role="group"
                  aria-label="Selectable Characters"
                >
                  {characters.slice(0, 8).map((c) => {
                    const isSelected = form.characterIds.includes(c.id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        role="checkbox"
                        aria-checked={isSelected}
                        className={`cast-card-chip ${isSelected ? "selected" : ""}`}
                        onClick={() => handleToggleCharacter(c.id)}
                        title={`${c.name} (${c.species || "Character"}) • Click to ${isSelected ? "remove" : "cast"}`}
                      >
                        <div className="cast-avatar-circle">
                          {c.referenceImageUrl ? (
                            <img
                              src={c.referenceImageUrl}
                              alt={c.name}
                              className="cast-avatar-img"
                            />
                          ) : (
                            <span>
                              {c.name ? c.name.charAt(0).toUpperCase() : "C"}
                            </span>
                          )}
                        </div>
                        <div className="cast-info">
                          <span className="cast-name">{c.name}</span>
                          {c.species && (
                            <span className="cast-species">{c.species}</span>
                          )}
                        </div>
                        <div className="cast-status-icon">
                          {isSelected ? (
                            <CheckIcon size={12} color="#ffffff" />
                          ) : (
                            <PlusIcon size={12} />
                          )}
                        </div>
                      </button>
                    );
                  })}

                  {characters.length === 0 && (
                    <div className="cast-empty-notice">
                      <span className="cast-empty-icon">🎭</span>
                      <div className="cast-empty-text">
                        <strong>No library characters yet.</strong> AI will
                        automatically design original characters with 2D vector
                        rigs tailored to your story!
                      </div>
                    </div>
                  )}
                </div>

                {/* Optional New Characters Definition */}
                <div className="director-new-chars-box">
                  <div className="director-new-chars-header">
                    <span className="studio-label" style={{ marginBottom: 0 }}>
                      New Characters (Optional)
                    </span>
                    <span className="card-heading-meta">
                      {(form.newCharacters || []).length > 0
                        ? `${form.newCharacters?.length} custom character(s)`
                        : "Add characters not yet in your library"}
                    </span>
                  </div>
                  {(form.newCharacters || []).length > 0 && (
                    <div className="director-new-chars-list">
                      {(form.newCharacters || []).map((nc, idx) => (
                        <div key={`${nc.name}-${idx}`} className="director-new-char-pill">
                          <span>
                            <strong>{nc.name}</strong> ({nc.species || "human"})
                            {nc.description ? ` — ${nc.description}` : ""}
                          </span>
                          <button
                            type="button"
                            className="director-pill-remove"
                            onClick={() => handleRemoveNewCharacter(idx)}
                            aria-label={`Remove ${nc.name}`}
                          >
                            <TrashIcon size={12} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="director-new-char-inputs">
                    <input
                      type="text"
                      className="studio-input"
                      aria-label="New character name"
                      placeholder="Name (e.g. Raju)"
                      value={newCharDraft.name}
                      onChange={(e) =>
                        setNewCharDraft((prev) => ({ ...prev, name: e.target.value }))
                      }
                    />
                    <select
                      className="studio-input"
                      aria-label="New character species"
                      value={newCharDraft.species || "human"}
                      onChange={(e) =>
                        setNewCharDraft((prev) => ({ ...prev, species: e.target.value }))
                      }
                    >
                      <option value="human">Human</option>
                      <option value="animal">Animal</option>
                      <option value="bear">Bear</option>
                      <option value="robot">Robot</option>
                      <option value="bird">Bird</option>
                    </select>
                    <input
                      type="text"
                      className="studio-input"
                      aria-label="New character description"
                      placeholder="Appearance / role"
                      value={newCharDraft.description || ""}
                      onChange={(e) =>
                        setNewCharDraft((prev) => ({ ...prev, description: e.target.value }))
                      }
                    />
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={handleAddNewCharacter}
                      disabled={!newCharDraft.name.trim()}
                    >
                      + Add
                    </button>
                  </div>
                </div>
              </div>

              {/* Card 3: Optional Fine-Tuning Drawer */}
              <div className="studio-card finetune-card">
                <div
                  className="studio-card-header clickable"
                  onClick={() => setShowAdvanced(!showAdvanced)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setShowAdvanced(!showAdvanced);
                    }
                  }}
                  aria-expanded={showAdvanced}
                >
                  <div className="card-heading">
                    <span className="step-pill optional">Opt</span>
                    <h3>Fine-Tune Details (Title, Moral, Tone)</h3>
                  </div>
                  <button
                    type="button"
                    className="studio-toggle-arrow"
                    aria-label="Toggle options"
                  >
                    {showAdvanced ? "▲ Hide" : "▼ Refine"}
                  </button>
                </div>

                {showAdvanced && (
                  <div className="finetune-form-grid">
                    <div className="finetune-two-col">
                      <div className="studio-field">
                        <label htmlFor="story-working-title">
                          Working Title (Optional)
                        </label>
                        <input
                          id="story-working-title"
                          type="text"
                          className="studio-input"
                          value={form.title || ""}
                          onChange={(e) =>
                            setForm((prev) => ({
                              ...prev,
                              title: e.target.value,
                            }))
                          }
                          placeholder="e.g. Milo and the Starlit Garden"
                        />
                      </div>
                      <div className="studio-field">
                        <label htmlFor="story-tone-select">Story Tone</label>
                        <select
                          id="story-tone-select"
                          className="studio-input"
                          value={form.tone || "cheerful"}
                          onChange={(e) =>
                            setForm((prev) => ({
                              ...prev,
                              tone: e.target.value,
                            }))
                          }
                        >
                          <option value="cheerful">☀️ Cheerful & Warm</option>
                          <option value="funny">🎈 Funny & Silly</option>
                          <option value="exciting">
                            🚀 Exciting & Adventurous
                          </option>
                          <option value="gentle">🌙 Gentle & Calming</option>
                          <option value="educational">
                            🔬 Curious & Educational
                          </option>
                        </select>
                      </div>
                    </div>

                    <div className="studio-field">
                      <label htmlFor="story-moral-lesson">
                        Moral Lesson / Takeaway
                      </label>
                      <input
                        id="story-moral-lesson"
                        type="text"
                        className="studio-input"
                        value={form.lesson}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            lesson: e.target.value,
                          }))
                        }
                        placeholder="e.g. Sharing toys and helping friends in need makes everything more fun"
                      />
                    </div>

                    <div className="finetune-two-col">
                      <div className="studio-field">
                        <label htmlFor="story-scene-count">Scene Count</label>
                        <select
                          id="story-scene-count"
                          className="studio-input"
                          value={form.sceneCount || ""}
                          onChange={(e) =>
                            setForm((prev) => ({
                              ...prev,
                              sceneCount: e.target.value
                                ? Number(e.target.value)
                                : undefined,
                            }))
                          }
                        >
                          <option value="">
                            Auto (Optimized for duration)
                          </option>
                          <option value="3">3 Scenes</option>
                          <option value="4">4 Scenes</option>
                          <option value="5">5 Scenes</option>
                          <option value="6">6 Scenes</option>
                        </select>
                      </div>
                      <div className="studio-field">
                        <label htmlFor="story-content-restrictions">
                          Things to Avoid
                        </label>
                        <input
                          id="story-content-restrictions"
                          type="text"
                          className="studio-input"
                          value={form.contentRestrictions || ""}
                          onChange={(e) =>
                            setForm((prev) => ({
                              ...prev,
                              contentRestrictions: e.target.value,
                            }))
                          }
                          placeholder="e.g. No monsters, no loud sounds"
                        />
                      </div>
                    </div>

                    <div className="studio-field">
                      <label htmlFor="story-audience-detail">
                        Specific Audience Note (Optional)
                      </label>
                      <input
                        id="story-audience-detail"
                        type="text"
                        className="studio-input"
                        value={form.audience || ""}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            audience: e.target.value,
                          }))
                        }
                        placeholder="e.g. Hindi-speaking adults, nostalgia lovers, general audience"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* RIGHT COLUMN: Studio Director Controls */}
            <div className="story-studio-right">
              <div className="studio-card director-card">
                <div className="studio-card-header">
                  <div className="card-heading">
                    <span className="step-pill">3</span>
                    <div>
                      <h3>Director Settings</h3>
                      <span className="card-heading-meta">
                        Tailor pacing, audience & art style
                      </span>
                    </div>
                  </div>
                </div>

                {/* Target Audience Segmented Buttons */}
                <div className="studio-control-block">
                  <label className="studio-label">Target Audience / Age</label>
                  <div
                    className="studio-segmented-group cols-2"
                    role="radiogroup"
                    aria-label="Target Audience"
                  >
                    {[
                      {
                        id: "All ages",
                        label: "All Ages",
                        icon: "🌍",
                        desc: "General",
                      },
                      {
                        id: "Adults",
                        label: "Adults",
                        icon: "🧑",
                        desc: "18+",
                      },
                      {
                        id: "Teens",
                        label: "Teens",
                        icon: "🎒",
                        desc: "13–17",
                      },
                      {
                        id: "Kids 8-12",
                        label: "Kids",
                        icon: "🧒",
                        desc: "8–12 yrs",
                      },
                    ].map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        role="radio"
                        aria-checked={form.ageGroup === item.id}
                        className={`segmented-card ${form.ageGroup === item.id ? "active" : ""}`}
                        onClick={() =>
                          setForm((prev) => ({ ...prev, ageGroup: item.id }))
                        }
                      >
                        <span className="segmented-icon">{item.icon}</span>
                        <div className="segmented-text">
                          <span className="segmented-title">{item.label}</span>
                          <span className="segmented-desc">{item.desc}</span>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Target Duration Segmented Buttons */}
                <div className="studio-control-block">
                  <label className="studio-label">Pacing & Duration</label>
                  <div
                    className="studio-segmented-group cols-4"
                    role="radiogroup"
                    aria-label="Pacing & Duration"
                  >
                    {[
                      { id: 0, label: "No Limit", icon: "♾️", desc: "Adaptive" },
                      { id: 30, label: "30s", icon: "⚡", desc: "~3 scenes" },
                      { id: 60, label: "60s", icon: "⏱️", desc: "~4 scenes" },
                      {
                        id: 120,
                        label: "2 min",
                        icon: "🎬",
                        desc: "~5–6 scenes",
                      },
                    ].map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        role="radio"
                        aria-checked={form.desiredDurationSeconds === item.id}
                        className={`segmented-card ${form.desiredDurationSeconds === item.id ? "active" : ""}`}
                        onClick={() =>
                          setForm((prev) => ({
                            ...prev,
                            desiredDurationSeconds: item.id,
                          }))
                        }
                      >
                        <span className="segmented-icon">{item.icon}</span>
                        <div className="segmented-text">
                          <span className="segmented-title">{item.label}</span>
                          <span className="segmented-desc">{item.desc}</span>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Genre Pills */}
                <div className="studio-control-block">
                  <label className="studio-label">Genre & Theme</label>
                  <div
                    className="studio-genre-grid"
                    role="radiogroup"
                    aria-label="Genre & Theme"
                  >
                    {[
                      { id: "Adventure", label: "Adventure", icon: "🌟" },
                      { id: "Bedtime", label: "Bedtime", icon: "🌙" },
                      { id: "Comedy", label: "Fun & Comedy", icon: "🎈" },
                      { id: "Educational", label: "Learning", icon: "🔬" },
                      { id: "Fantasy", label: "Magic & Fantasy", icon: "🪄" },
                      { id: "Friendship", label: "Friendship", icon: "🤝" },
                      { id: "Moral", label: "Moral & Fable", icon: "📖" },
                      { id: "Sci-Fi", label: "Sci-Fi & Space", icon: "🚀" },
                      { id: "PoeticPainting", label: "Poetic Oil Paint", icon: "🎨" },
                      { id: "Poetry", label: "Poetry / Shayari", icon: "🪶" },
                      { id: "Custom", label: "Custom...", icon: "✏️" },
                    ].map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        role="radio"
                        aria-checked={form.genre === g.id || (g.id === "Custom" && !["Adventure", "Bedtime", "Comedy", "Educational", "Fantasy", "Friendship", "Moral", "Sci-Fi", "PoeticPainting", "Poetry"].includes(form.genre))}
                        className={`genre-badge-pill ${form.genre === g.id || (g.id === "Custom" && !["Adventure", "Bedtime", "Comedy", "Educational", "Fantasy", "Friendship", "Moral", "Sci-Fi", "PoeticPainting", "Poetry"].includes(form.genre)) ? "active" : ""}`}
                        onClick={() => {
                          if (g.id === "Custom") {
                            setForm((prev) => ({ ...prev, genre: customAiGenreInput || "Custom" }));
                          } else if (g.id === "PoeticPainting") {
                            setForm((prev) => ({
                              ...prev,
                              genre: g.id,
                              visualStyle: "oil_painting_easel",
                              templateId: "poetic-painting",
                              backgroundMode: "include_characters",
                              format: "9:16",
                            }));
                          } else {
                            setForm((prev) => ({ ...prev, genre: g.id }));
                          }
                        }}
                      >
                        <span>{g.icon}</span>
                        <span>{g.label}</span>
                      </button>
                    ))}
                  </div>
                  {(!["Adventure", "Bedtime", "Comedy", "Educational", "Fantasy", "Friendship", "Moral", "Sci-Fi", "PoeticPainting", "Poetry"].includes(form.genre) || form.genre === "Custom") && (
                    <div style={{ marginTop: "10px" }}>
                      <input
                        type="text"
                        className="studio-input"
                        placeholder="Enter custom genre / theme (e.g. Space Dinosaurs, Mythology)..."
                        value={customAiGenreInput}
                        onChange={(e) => {
                          setCustomAiGenreInput(e.target.value);
                          setForm((prev) => ({ ...prev, genre: e.target.value || "Custom" }));
                        }}
                        autoFocus
                      />
                    </div>
                  )}
                </div>

                {/* Language & Visual Style Compact Row */}
                <div className="studio-control-block">
                  <div className="studio-duo-row">
                    <div className="studio-field">
                      <label
                        htmlFor="studio-language-select"
                        className="studio-label"
                      >
                        Language
                      </label>
                      <select
                        id="studio-language-select"
                        className="studio-input"
                        value={form.language}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            language: e.target.value,
                          }))
                        }
                      >
                        <option value="Hindi">Hindi (हिन्दी) [Default]</option>
                        <option value="English">English</option>
                        <option value="Spanish">Spanish</option>
                        <option value="French">French</option>
                        <option value="German">German</option>
                        <option value="Japanese">Japanese</option>
                      </select>
                    </div>
                    <div className="studio-field">
                      <label
                        htmlFor="studio-visual-style-select"
                        className="studio-label"
                      >
                        Visual Style
                      </label>
                      <select
                        id="studio-visual-style-select"
                        className="studio-input"
                        value={form.visualStyle}
                        onChange={(e) => {
                          const nextStyle = e.target.value;
                          setForm((prev) => ({
                            ...prev,
                            visualStyle: nextStyle,
                            ...(nextStyle === "oil_painting_easel" || nextStyle === "oil_painting"
                              ? { backgroundMode: "include_characters" as const }
                              : {}),
                          }));
                        }}
                      >
                        <option value="Storybook">Storybook Vector</option>
                        <option value="Cartoon">Vibrant Cartoon</option>
                        <option value="Watercolor">Soft Watercolor</option>
                        <option value="3D Cute">3D Playful</option>
                        <option value="oil_painting_easel">Oil Painting on Easel (Poetic Impasto)</option>
                        <option value="oil_painting">Oil Painting (Impasto Canvas)</option>
                        <option value="anime">Anime / Studio Ghibli</option>
                      </select>
                    </div>
                  </div>
                </div>

                {/* Background Composition Mode */}
                <div className="studio-control-block">
                  <label htmlFor="studio-bg-mode-select" className="studio-label">
                    Background Character Mode
                  </label>
                  <select
                    id="studio-bg-mode-select"
                    className="studio-input"
                    value={form.backgroundMode || "auto"}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        backgroundMode: e.target.value as BackgroundCompositionModeId,
                      }))
                    }
                  >
                    {BACKGROUND_MODE_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Output & Production Controls (Used by AI Director Complete Video) */}
                <div className="director-settings-section">
                  <div className="director-settings-heading">
                    <FilmIcon size={14} />
                    <span>AI Director Video, Voice & Subtitle Settings</span>
                  </div>

                  <div className="studio-control-block">
                    <div className="studio-duo-row">
                      <div className="studio-field">
                        <label htmlFor="director-format-select" className="studio-label">
                          Output Aspect Ratio
                        </label>
                        <select
                          id="director-format-select"
                          className="studio-input"
                          value={form.format || "16:9"}
                          onChange={(e) =>
                            setForm((prev) => ({
                              ...prev,
                              format: e.target.value as OutputAspectRatioId,
                            }))
                          }
                        >
                          {OUTPUT_FORMAT_OPTIONS.map((opt) => (
                            <option key={opt.id} value={opt.id}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="studio-field">
                        <label htmlFor="director-resolution-select" className="studio-label">
                          Resolution
                        </label>
                        <select
                          id="director-resolution-select"
                          className="studio-input"
                          value={form.resolution || "720p"}
                          onChange={(e) =>
                            setForm((prev) => ({
                              ...prev,
                              resolution: e.target.value as "720p" | "1080p",
                            }))
                          }
                        >
                          {RESOLUTION_OPTIONS.map((opt) => (
                            <option key={opt.id} value={opt.id}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>

                  <div className="studio-control-block">
                    <div className="studio-duo-row">
                      <div className="studio-field">
                        <label htmlFor="director-fps-select" className="studio-label">
                          Frame Rate (FPS)
                        </label>
                        <select
                          id="director-fps-select"
                          className="studio-input"
                          value={form.fps || 30}
                          onChange={(e) =>
                            setForm((prev) => ({
                              ...prev,
                              fps: Number(e.target.value) || 30,
                            }))
                          }
                        >
                          {FPS_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="studio-field">
                        <label htmlFor="director-tts-provider-select" className="studio-label">
                          TTS Provider
                        </label>
                        <select
                          id="director-tts-provider-select"
                          className="studio-input"
                          value={form.ttsProvider || ""}
                          onChange={(e) =>
                            setForm((prev) => ({
                              ...prev,
                              ttsProvider: e.target.value,
                            }))
                          }
                        >
                          <option value="">Auto (Active Backend Default)</option>
                          {(ttsProviders.length > 0
                            ? ttsProviders
                            : [
                                { id: "kokoro", name: "Kokoro-82M (Local)", available: true },
                                { id: "fish_audio", name: "Fish Audio", available: true },
                                { id: "google", name: "Google Cloud TTS", available: true },
                              ]
                          ).map((prov) => (
                            <option key={prov.id} value={prov.id}>
                              {prov.name}
                              {prov.available === false ? " (Unavailable)" : ""}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>

                  <div className="studio-control-block">
                    <div className="studio-duo-row">
                      <div className="studio-field">
                        <label htmlFor="director-template-select" className="studio-label">
                          Video Template
                        </label>
                        <select
                          id="director-template-select"
                          className="studio-input"
                          value={form.templateId || "kids-story"}
                          onChange={(e) => {
                            const nextTemplate = e.target.value as VideoTemplateId;
                            setForm((prev) => ({
                              ...prev,
                              templateId: nextTemplate,
                              subtitleTheme: hasCustomSubtitleTheme
                                ? prev.subtitleTheme
                                : getDefaultSubtitleThemeForTemplate(nextTemplate),
                            }));
                          }}
                        >
                          {VIDEO_TEMPLATE_OPTIONS.map((opt) => (
                            <option key={opt.id} value={opt.id}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="studio-field">
                        <label htmlFor="director-subtitle-theme-select" className="studio-label">
                          Subtitle Style
                        </label>
                        <select
                          id="director-subtitle-theme-select"
                          className="studio-input"
                          value={form.subtitleTheme || "speech-bubble"}
                          onChange={(e) => {
                            setHasCustomSubtitleTheme(true);
                            setForm((prev) => ({
                              ...prev,
                              subtitleTheme: e.target.value as SubtitleThemeId,
                            }));
                          }}
                        >
                          {SUBTITLE_THEME_OPTIONS.map((opt) => (
                            <option key={opt.id} value={opt.id}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>

                  <div className="studio-control-block">
                    <div className="studio-duo-row">
                      <div className="studio-field">
                        <label htmlFor="director-music-select" className="studio-label">
                          Background Music (Optional)
                        </label>
                        <select
                          id="director-music-select"
                          className="studio-input"
                          value={form.backgroundMusic ?? "gentle-storybook"}
                          onChange={(e) =>
                            setForm((prev) => ({
                              ...prev,
                              backgroundMusic: e.target.value,
                            }))
                          }
                        >
                          {(musicTracks.length > 0
                            ? musicTracks
                            : [
                                { id: "gentle-storybook", label: "Gentle Storybook" },
                                { id: "playful-adventure", label: "Playful Adventure" },
                                { id: "whimsical-forest", label: "Whimsical Forest" },
                                { id: "soft-piano-calm", label: "Soft Piano (Calm)" },
                                { id: "none", label: "None (Voice Only)" },
                              ]
                          ).map((track) => (
                            <option key={track.id} value={track.id}>
                              {track.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="studio-field">
                        <label htmlFor="director-music-volume" className="studio-label">
                          Music Volume ({Math.round((form.musicVolume ?? 0.2) * 100)}%)
                        </label>
                        <input
                          id="director-music-volume"
                          type="range"
                          min={0}
                          max={1}
                          step={0.05}
                          value={form.musicVolume ?? 0.2}
                          disabled={form.backgroundMusic === "none"}
                          onChange={(e) =>
                            setForm((prev) => ({
                              ...prev,
                              musicVolume: Number(e.target.value),
                            }))
                          }
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {/* Production Launch Bar */}
                <div className="studio-production-card">
                  <div className="production-info-line">
                    <span className="prod-badge">
                      {studioMode === "director" ? "AI DIRECTOR" : "DRAFT"}
                    </span>
                    <span className="prod-text">
                      {studioMode === "director" ? (
                        <>
                          Full MP4 ({form.format || "16:9"} • {form.resolution || "720p"} •{" "}
                          {form.fps || 30}fps • {form.subtitleTheme || "speech-bubble"})
                        </>
                      ) : (
                        <>
                          Generates <strong>~{estimatedScenes} scenes</strong> •{" "}
                          {form.desiredDurationSeconds === 0
                            ? "Adaptive Duration (No Limit)"
                            : `${form.desiredDurationSeconds}s`}{" "}
                          • {form.ageGroup} • {form.visualStyle}
                        </>
                      )}
                    </span>
                  </div>

                  {studioMode === "director" ? (
                    <div className="director-launch-stack">
                      <button
                        type="button"
                        className="studio-generate-btn"
                        onClick={handleDirectorLaunch}
                        disabled={loading}
                      >
                        {loading ? (
                          <>
                            <span className="studio-spinner" aria-hidden="true" />
                            <span>Starting AI Director...</span>
                          </>
                        ) : (
                          <>
                            <FilmIcon size={16} />
                            <span>Create Complete Video with AI Director</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={handleGenerate}
                        disabled={loading}
                      >
                        Generate Story Draft Instead
                      </button>
                    </div>
                  ) : (
                    <div className="director-launch-stack">
                      <button
                        type="button"
                        className="studio-generate-btn"
                        onClick={handleGenerate}
                        disabled={loading}
                      >
                        {loading ? (
                          <>
                            <span className="studio-spinner" aria-hidden="true" />
                            <span>Crafting Animated Story...</span>
                          </>
                        ) : (
                          <>
                            <SparklesIcon size={16} />
                            <span>Generate Story</span>
                          </>
                        )}
                      </button>
                      {onLaunchDirector && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={handleDirectorLaunch}
                          disabled={loading}
                        >
                          <FilmIcon size={14} />
                          <span>Create Complete Video with AI Director</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </>
      )}

      {/* Modal for browsing character library */}
      <CharacterPickerModal
        isOpen={isPickerOpen}
        characters={characters.map((c) => ({
          ...c,
          description: c.visualDescription,
        }))}
        selectedIds={form.characterIds}
        onToggle={handleToggleCharacter}
        onClose={() => setIsPickerOpen(false)}
        onConfirm={() => setIsPickerOpen(false)}
      />
    </div>
  );
}
