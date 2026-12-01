import React from "react";
import "./ProductionGuideModal.css";

export type ProductionGuideMode = "flow" | "editor";

interface ProductionGuideModalProps {
  isOpen: boolean;
  mode: ProductionGuideMode;
  onClose: () => void;
}

type GuideStep = { title: string; description: string; action: string };
type GuideAction = { name: string; purpose: string; next?: string };

const FLOW_STEPS: GuideStep[] = [
  {
    title: "Choose the story and connect Flow",
    description: "Select the Active Story. In Project, connect its Google Flow project. Confirm the Flow Worker is paired and the visible browser is signed in.",
    action: "Active Story → Project → Connect to Story",
  },
  {
    title: "Create the canonical master",
    description: "Generate one clean, front-facing full-body character reference. This image is the identity anchor for the other directions and for the video editor.",
    action: "Generate Ref",
  },
  {
    title: "Review before approval",
    description: "Open Review Master and compare the face, age, species, outfit, colours and accessories with the character profile. Reject / Regenerate if anything is wrong. Approve only an accurate image.",
    action: "Review Master → Approve Master",
  },
  {
    title: "Sync the exact approved master",
    description: "Sync to Flow creates the saved Google Flow Character. Resync Flow updates that saved character when the approved master changes. The mapping must point to the current master image.",
    action: "Sync to Flow / Resync Flow",
  },
  {
    title: "Build the eight-view set",
    description: "The approved master is the canonical Front view. Generate 8 Views fills whichever of the other seven directions are missing: front-left, front-right, left, right, back-left, back-right and back. Existing directional images are kept; the complete set is eight views including the master.",
    action: "Generate 8 Views",
  },
  {
    title: "Create scene backgrounds separately",
    description: "Use Background Studio to generate environment-only plates. Character images are added later in the editor as separate layers; do not bake characters into the background.",
    action: "Background Studio → Generate Plate",
  },
  {
    title: "Open the video editor",
    description: "Use Studio on a character card or a scene chip to open the story editor. Add Story AI Characters to individual scenes, arrange them, set actions and dialogue, preview, then export.",
    action: "Studio ↗ / Scene chip",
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
}) => {
  if (!isOpen) return null;

  const isFlow = mode === "flow";
  const steps = isFlow ? FLOW_STEPS : EDITOR_STEPS;
  const actions = isFlow ? FLOW_ACTIONS : EDITOR_ACTIONS;

  return (
    <div className="production-guide-backdrop" onClick={onClose}>
      <section
        className="production-guide-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="production-guide-title"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="production-guide-header">
          <div>
            <span className="production-guide-eyebrow">AI KIDS CONTENT STUDIO · HELP CENTER</span>
            <h2 id="production-guide-title">
              {isFlow ? "Character & Background Production Guide" : "Story Editor & Video Production Guide"}
            </h2>
            <p>
              {isFlow
                ? "Follow this workflow to create consistent character references and prepare them for your video."
                : "A practical walkthrough for placing Story AI Characters into scenes, directing them and exporting your video."}
            </p>
          </div>
          <button type="button" className="production-guide-close" onClick={onClose} aria-label="Close guide">×</button>
        </header>

        <div className="production-guide-content">
          <section className="production-guide-callout">
            <strong>{isFlow ? "Recommended order" : "Important distinction"}</strong>
            <p>
              {isFlow
                ? "Master reference → visual review → approval → Flow sync (Google Flow only) → directional views → editor."
                : "Story AI Characters are image-based raster layers. They use the master and directional images; they are not automatically converted into fully articulated vector rigs."}
            </p>
          </section>

          <section className="production-guide-section">
            <div className="production-guide-section-title">
              <div><span className="production-guide-kicker">WORKFLOW</span><h3>{isFlow ? "From character profile to video-ready assets" : "From story assets to finished video"}</h3></div>
              <span className="production-guide-count">{steps.length} steps</span>
            </div>
            <div className="production-guide-steps">
              {steps.map((step, index) => (
                <article className="production-guide-step" key={step.title}>
                  <span className="production-guide-step-number">{String(index + 1).padStart(2, "0")}</span>
                  <div className="production-guide-step-body">
                    <h4>{step.title}</h4>
                    <p>{step.description}</p>
                    <span className="production-guide-action-path">{step.action}</span>
                  </div>
                </article>
              ))}
            </div>
          </section>

          <section className="production-guide-section">
            <div className="production-guide-section-title">
              <div><span className="production-guide-kicker">BUTTON REFERENCE</span><h3>What each button does</h3></div>
            </div>
            <div className="production-guide-actions">
              {actions.map((item) => (
                <article className="production-guide-action" key={item.name}>
                  <h4>{item.name}</h4>
                  <p>{item.purpose}</p>
                  {item.next && <small>{item.next}</small>}
                </article>
              ))}
            </div>
          </section>

          {isFlow ? (
            <section className="production-guide-section production-guide-troubleshooting">
              <span className="production-guide-kicker">TROUBLESHOOTING</span>
              <h3>Why is “Generate 8 Views” disabled?</h3>
              <ul>
                <li>The master image must exist and be explicitly approved.</li>
                <li>When Google Flow is selected, the Flow Character must have a saved ID and URL and be synced to the current approved master.</li>
                <li>If the Flow badge says “Resync needed”, click Resync Flow, wait for it to finish, then refresh the story context. If it says “Project needed”, connect the story to a Google Flow project first.</li>
                <li>If Gemini is selected, a Google Flow mapping is not required; the approved master is still required.</li>
                <li>Wait for any current generation on that character to finish before starting another batch.</li>
              </ul>
            </section>
          ) : (
            <section className="production-guide-section production-guide-troubleshooting">
              <span className="production-guide-kicker">CHARACTER RENDERING NOTES</span>
              <h3>What works with Story AI Characters?</h3>
              <ul>
                <li>Add to Scene requires the current canonical master to be explicitly approved. Use Review in Flow ↗ from the character card when approval is still pending.</li>
                <li>The approved master is the Front image. Saved directional views are used for matching facing directions; missing directions fall back to the closest available view.</li>
                <li>Position, scale, rotation, opacity and scene timing are editable. The renderer selects a matching saved view for Front, left/right and back-facing directions; if that view is absent it uses the closest available view and may fall back to Front.</li>
                <li>Raster characters are whole-image layers: position, scale, rotation, movement paths and directional-view switching are supported. Their speaking mouth is drawn as a viseme-driven overlay; this is not pixel-level facial animation or a deformable face rig.</li>
                <li>Use Remove Background to save a transparent PNG cutout when the source character has a plain, uniform backdrop. Original images are preserved.</li>
                <li>Vector-rig characters use the separate articulated body and facial-expression controls.</li>
                <li>Use Remotion export to render the scene character instances and their available animation data.</li>
              </ul>
            </section>
          )}
        </div>

        <footer className="production-guide-footer">
          <span>Tip: Hover over individual controls for a short explanation. Open this guide whenever you need the full workflow.</span>
          <button type="button" className="production-guide-done" onClick={onClose}>Got it</button>
        </footer>
      </section>
    </div>
  );
};
