import React, { useEffect, useState } from "react";
import "./ProductionGuideModal.css";

export type ProductionGuideMode = "flow" | "editor";

interface ProductionGuideModalProps {
  isOpen: boolean;
  mode: ProductionGuideMode;
  onClose: () => void;
  onNavigate?: (target: string) => void;
}

type GuideStep = { title: string; description: string; action: string; target?: string };
type GuideAction = { name: string; purpose: string; next?: string };

const FLOW_STEPS: GuideStep[] = [
  {
    title: "Choose the story and connect Flow",
    description: "Select the Active Story. In Project, connect its Google Flow project. Confirm the Flow Worker is paired and the visible browser is signed in.",
    action: "Project Management → Flow Project URL → Connect to Story",
    target: "flow-project-connect",
  },
  {
    title: "Create the canonical master",
    description: "Generate one clean, front-facing full-body character reference. This image is the identity anchor for the other directions and for the video editor.",
    action: "Character card → Generate Ref",
    target: "character-generate-master",
  },
  {
    title: "Review before approval",
    description: "Open Review Master and compare the face, age, species, outfit, colours and accessories with the character profile. Reject / Regenerate if anything is wrong. Approve only an accurate image.",
    action: "Character card → Review Master → Approve Master",
    target: "character-review-master",
  },
  {
    title: "Sync the exact approved master",
    description: "Sync to Flow creates the saved Google Flow Character. Resync Flow updates that saved character when the approved master changes. The mapping must point to the current master image.",
    action: "Character card → Sync to Flow / Resync Flow",
    target: "character-sync",
  },
  {
    title: "Build the eight-view set",
    description: "The approved master is the canonical Front view. Generate 8 Views fills whichever of the other seven directions are missing: front-left, front-right, left, right, back-left, back-right and back. Existing directional images are kept; the complete set is eight views including the master.",
    action: "Character card → Generate 8 Views",
    target: "character-generate-views",
  },
  {
    title: "Create scene backgrounds separately",
    description: "Use Background Studio to generate environment-only plates. Character images are added later in the editor as separate layers; do not bake characters into the background.",
    action: "Background Studio tab → Generate Plate",
    target: "background-tab",
  },
  {
    title: "Open the video editor",
    description: "Use Studio on a character card or a scene chip to open the story editor. Add Story AI Characters to individual scenes, arrange them, set actions and dialogue, preview, then export.",
    action: "Character card → Studio ↗",
    target: "character-open-studio",
  },
];

const FLOW_ACTIONS: GuideAction[] = [
  { name: "Generate Ref / Redo Ref", purpose: "Create or replace the character's canonical front-facing master image.", next: "A new master must be reviewed again." },
  { name: "Review Master", purpose: "Inspect the actual image, canonical identity fields and saved generation prompt.", next: "Opening the review does not approve the image." },
  { name: "Approve Master", purpose: "Approve the exact master image currently displayed after visual inspection.", next: "Approval is required before Flow sync and directional generation." },
  { name: "Reject / Regenerate", purpose: "Reject an inaccurate master and request a replacement from the current character profile.", next: "The replacement starts in Needs Review." },
  { name: "Sync to Flow / Resync Flow", purpose: "Create or update the saved Google Flow Character using the currently approved master.", next: "For Google Flow view generation, the mapping must match the current master." },
  { name: "Generate 8 Views", purpose: "Fill the missing directional slots. The canonical master is Front; existing views are kept and only missing directions are generated.", next: "Google Flow requires a current Flow sync. Gemini generation does not require a Flow mapping." },
  { name: "Studio ↗", purpose: "Open this story in the editor so its AI characters can be placed in scenes." },
  { name: "Generate Plate / Directives", purpose: "Generate a character-free environment background or inspect and customize its scene prompt." },
];

const EDITOR_STEPS: GuideStep[] = [
  {
    title: "Prepare the story characters",
    description: "Open Flow Workspace from the editor toolbar. For each AI character, generate a master, review and approve it, sync it when using Google Flow, and build the directional view set.",
    action: "Flow Workspace ↗",
  },
  {
    title: "Add an AI character to the active scene",
    description: "Open the left asset drawer, choose Characters, find the character under Story AI Characters and click Add to Scene. Only a character with a current approved master can be placed. If the master is awaiting approval, click Review in Flow, inspect it, approve it and return to the editor. The editor inserts the master as a raster image layer and attaches its available directional views.",
    action: "Left panel → Characters → Story AI Characters → Add to Scene",
  },
  {
    title: "Position and direct the character",
    description: "Select the character on the canvas. Use Remove Background to create a non-destructive transparent PNG from a clean, flat background. Adjust Mouth X/Y/Size to place the viseme-driven speaking-mouth overlay. Raster characters switch between saved directions and move as whole images; limb-by-limb skeletal animation and pixel-level facial expression changes remain vector-rig features.",
    action: "Select character → Properties Inspector",
  },
  {
    title: "Add background, narration and dialogue",
    description: "Set a scene background separately. Add narration and dialogue in the inspector, assign the speaking character and voice, then generate the corresponding audio. Keep character dialogue associated with the correct character.",
    action: "Background / Narration / Dialogue sections",
  },
  {
    title: "Arrange scenes and preview both formats",
    description: "Use the timeline to adjust scene timing and character clips. Preview the composition in 16:9 and 9:16, and reposition subjects so faces and full bodies stay inside the safe area.",
    action: "Timeline + Preview aspect-ratio selector",
  },
  {
    title: "Render the final video",
    description: "Open Export Video, select Remotion when rendering scene character layers and animation, choose the target format and resolution, then render and download the MP4.",
    action: "Export Video → Remotion → Render & Export MP4",
  },
];

const EDITOR_ACTIONS: GuideAction[] = [
  { name: "Flow Workspace ↗", purpose: "Open the story-aware Google Flow workspace to create, review, approve, sync and generate character views." },
  { name: "Characters → Add to Scene", purpose: "Insert the approved master as a raster character layer and link its available directional images. The button stays disabled until the current master is approved." },
  { name: "Review in Flow ↗", purpose: "Open the selected character in the Flow workspace. Inspect the canonical master and approve it there before adding the character to a scene." },
  { name: "Remove Background", purpose: "Create and save a transparent PNG cutout from the currently selected character direction. The source image is kept; this works best with a uniform white or light-grey backdrop." },
  { name: "Mouth X / Y / Size", purpose: "Align the small viseme-driven mouth overlay to the character's face. The mouth shape follows the generated dialogue timing in the editor preview and Remotion export." },
  { name: "Properties Inspector", purpose: "Edit character placement, scale, direction, layer order, mouth-overlay alignment and voice/dialogue settings." },
  { name: "Timeline", purpose: "Control scene duration, character animation clips, dialogue, overlays and their timing." },
  { name: "Preview aspect ratio", purpose: "Change the preview viewport between landscape and portrait to inspect framing. This is a preview control, not an automatic re-layout of every scene." },
  { name: "Export Video", purpose: "Choose renderer, aspect ratio, resolution, template, subtitles and export scope before rendering the MP4." },
];

export const ProductionGuideModal: React.FC<ProductionGuideModalProps> = ({
  isOpen,
  mode,
  onClose,
  onNavigate,
}) => {
  const isFlow = mode === "flow";
  const steps = isFlow ? FLOW_STEPS : EDITOR_STEPS;
  const actions = isFlow ? FLOW_ACTIONS : EDITOR_ACTIONS;
  const [stepIndex, setStepIndex] = useState(0);
  const [spotlight, setSpotlight] = useState<{ top: number; left: number; width: number; height: number } | null>(null);
  const [progressLoadedFor, setProgressLoadedFor] = useState<string | null>(null);
  const [hasCompletedTour, setHasCompletedTour] = useState(false);
  const storageKey = `ai-kids-content-studio:production-tour:${mode}:v1`;

  const currentStep = steps[Math.min(stepIndex, Math.max(steps.length - 1, 0))];

  useEffect(() => {
    if (!isOpen) return;

    try {
      const saved = JSON.parse(window.localStorage.getItem(storageKey) || "{}");
      const completed = saved?.completed === true;
      const savedIndex = Number(saved?.stepIndex);
      setHasCompletedTour(completed);
      setStepIndex(
        completed || !Number.isInteger(savedIndex)
          ? 0
          : Math.max(0, Math.min(steps.length - 1, savedIndex)),
      );
    } catch {
      setHasCompletedTour(false);
      setStepIndex(0);
    }
    setProgressLoadedFor(storageKey);
  }, [isOpen, mode, storageKey, steps.length]);

  useEffect(() => {
    if (!isOpen || progressLoadedFor !== storageKey || hasCompletedTour) return;
    try {
      window.localStorage.setItem(
        storageKey,
        JSON.stringify({ stepIndex, completed: false, updatedAt: new Date().toISOString() }),
      );
    } catch {
      // The tour remains fully usable when browser storage is unavailable.
    }
  }, [isOpen, mode, progressLoadedFor, storageKey, stepIndex, hasCompletedTour]);

  const closeTour = (completed: boolean) => {
    try {
      window.localStorage.setItem(
        storageKey,
        JSON.stringify({
          stepIndex,
          completed,
          completedAt: completed ? new Date().toISOString() : null,
        }),
      );
    } catch {
      // Closing the tour must not depend on localStorage availability.
    }
    setHasCompletedTour(completed);
    onClose();
  };

  useEffect(() => {
    if (!isOpen || !currentStep?.target || typeof document === "undefined") {
      setSpotlight(null);
      return;
    }

    onNavigate?.(currentStep.target);
    let cancelled = false;
    let observer: ResizeObserver | null = null;

    const updateSpotlight = () => {
      if (cancelled) return;
      const target = document.querySelector<HTMLElement>(`[data-tour="${currentStep.target}"]`);
      if (!target) {
        setSpotlight(null);
        return;
      }

      const rect = target.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) {
        setSpotlight(null);
        return;
      }

      setSpotlight({
        top: Math.max(8, rect.top - 8),
        left: Math.max(8, rect.left - 8),
        width: Math.min(window.innerWidth - 16, rect.width + 16),
        height: Math.min(window.innerHeight - 16, rect.height + 16),
      });
    };

    const firstFrame = window.requestAnimationFrame(() => {
      const target = document.querySelector<HTMLElement>(`[data-tour="${currentStep.target}"]`);
      target?.scrollIntoView?.({ behavior: "smooth", block: "center", inline: "center" });
      window.setTimeout(updateSpotlight, 220);
    });

    window.addEventListener("resize", updateSpotlight);
    window.addEventListener("scroll", updateSpotlight, true);
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(updateSpotlight);
      observer.observe(document.body);
    }

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(firstFrame);
      window.removeEventListener("resize", updateSpotlight);
      window.removeEventListener("scroll", updateSpotlight, true);
      observer?.disconnect();
    };
  }, [isOpen, currentStep?.target, onNavigate]);

  if (!isOpen) return null;

  const isLastStep = stepIndex === steps.length - 1;
  const changeStep = (nextIndex: number) => {
    setSpotlight(null);
    setStepIndex(Math.max(0, Math.min(steps.length - 1, nextIndex)));
  };

  return (
    <div className="production-guide-backdrop" onClick={() => closeTour(false)}>
      {!spotlight && <div className="production-guide-dim" />}
      {spotlight && (
        <div
          className="production-guide-spotlight"
          aria-hidden="true"
          style={{
            top: spotlight.top,
            left: spotlight.left,
            width: spotlight.width,
            height: spotlight.height,
          }}
        />
      )}
      <section
        className="production-guide-modal production-guide-tour"
        role="dialog"
        aria-modal="true"
        aria-labelledby="production-guide-title"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="production-guide-header">
          <div>
            <span className="production-guide-eyebrow">AI KIDS CONTENT STUDIO · PRODUCT TOUR</span>
            <h2 id="production-guide-title">
              {isFlow ? "Character & Background Walkthrough" : "Story Editor Walkthrough"}
            </h2>
            <p>
              {isFlow
                ? "Follow the real controls in order to create consistent character assets and prepare them for your video."
                : "Follow the key editor controls to arrange characters, audio and scenes before exporting."}
            </p>
          </div>
          <button type="button" className="production-guide-close" onClick={() => closeTour(false)} aria-label="Close product tour">×</button>
        </header>

        <div className="production-guide-content production-guide-tour-content">
          <section className="production-guide-callout">
            <strong>{isFlow ? "Recommended production order" : "Important distinction"}</strong>
            <p>
              {isFlow
                ? "Canonical front master → visual approval → Flow sync → seven directional views → separate backgrounds → editor."
                : "Story AI Characters are raster layers driven by their approved master and saved directional images. They are not automatically converted into fully articulated vector rigs."}
            </p>
          </section>

          <div className="production-guide-progress" aria-label={`Step ${stepIndex + 1} of ${steps.length}`}>
            <div className="production-guide-progress-meta">
              <span>STEP {String(stepIndex + 1).padStart(2, "0")} / {String(steps.length).padStart(2, "0")}</span>
              <span>{Math.round(((stepIndex + 1) / steps.length) * 100)}% complete</span>
            </div>
            <div className="production-guide-progress-track">
              <span style={{ width: `${((stepIndex + 1) / steps.length) * 100}%` }} />
            </div>
          </div>

          {currentStep && (
            <article className="production-guide-active-step" aria-live="polite">
              <span className="production-guide-step-number">{String(stepIndex + 1).padStart(2, "0")}</span>
              <div className="production-guide-step-body">
                <span className="production-guide-kicker">GUIDED ACTION</span>
                <h3>{currentStep.title}</h3>
                <p>{currentStep.description}</p>
                <div className="production-guide-action-path">{currentStep.action}</div>
                {currentStep.target && !spotlight && (
                  <small className="production-guide-target-note">
                    The control is not currently visible. Switch to the indicated tab or choose a character card to continue.
                  </small>
                )}
              </div>
            </article>
          )}

          <section className="production-guide-reference">
            <details>
              <summary>Button reference and extra guidance</summary>
              <div className="production-guide-actions">
                {actions.map((item) => (
                  <article className="production-guide-action" key={item.name}>
                    <h4>{item.name}</h4>
                    <p>{item.purpose}</p>
                    {item.next && <small>{item.next}</small>}
                  </article>
                ))}
              </div>
              {isFlow ? (
                <div className="production-guide-troubleshooting">
                  <h3>Why is “Generate 8 Views” disabled?</h3>
                  <ul>
                    <li>The canonical master image must exist and be explicitly approved.</li>
                    <li>For Google Flow, the saved character mapping must point to the currently approved master.</li>
                    <li>If Flow says “Resync needed”, resync the approved master before generating directions.</li>
                    <li>Only missing directions should be generated; the approved Front master is view 1 of 8.</li>
                  </ul>
                </div>
              ) : (
                <div className="production-guide-troubleshooting">
                  <h3>Character rendering notes</h3>
                  <ul>
                    <li>Raster characters move as whole image layers and switch between their saved directional views.</li>
                    <li>The speaking mouth is a viseme-driven overlay, not a deformable facial rig.</li>
                    <li>Vector-rig characters use a separate articulated body and expression system.</li>
                  </ul>
                </div>
              )}
            </details>
          </section>
        </div>

        <footer className="production-guide-footer production-guide-tour-footer">
          <button type="button" className="production-guide-skip" onClick={() => closeTour(true)}>Skip tour</button>
          <div className="production-guide-tour-nav">
            <button
              type="button"
              className="production-guide-back"
              onClick={() => changeStep(stepIndex - 1)}
              disabled={stepIndex === 0}
            >Back</button>
            <button
              type="button"
              className="production-guide-done"
              onClick={() => isLastStep ? closeTour(true) : changeStep(stepIndex + 1)}
            >{isLastStep ? "Finish" : "Next"}</button>
          </div>
        </footer>
      </section>
    </div>
  );
};
