import React, { useState } from "react";
import {
  SCRIPT_TEMPLATE_FILES,
  buildAiScriptTemplate,
  downloadTextFile,
  fetchScriptTemplateFile,
} from "../../utils/scriptTemplates";
import "./script-template-wizard.css";

interface ScriptTemplateWizardProps {
  language: string;
  targetDurationSeconds: number;
  aspectRatio: string;
  /** Puts the ready example script into the script box. */
  onLoadExample?: (scriptText: string) => void;
  /** Tighter layout for the editor dialog. */
  compact?: boolean;
}

const COVERED = [
  ["👥", "Characters", "look, outfit, voice"],
  ["🎬", "Scenes", "place, time, background"],
  ["💬", "Dialogue", "emotion & expression"],
  ["🚶", "Movement", "walk · run · tiptoe · march, 8 directions"],
  ["🎥", "Camera", "shots & transitions"],
  ["✨", "Extras", "effects, music, end screen"],
  ["⚠️", "Precautions", "keeps lip-sync & animation working"],
] as const;

/**
 * One template, three steps: describe the idea, give the template to any AI, paste its reply.
 * The template file holds every rule and a complete example, so nothing else is needed.
 */
export const ScriptTemplateWizard: React.FC<ScriptTemplateWizardProps> = ({
  language,
  targetDurationSeconds,
  aspectRatio,
  onLoadExample,
  compact = false,
}) => {
  const [idea, setIdea] = useState("");
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const values = () => ({ language, targetDurationSeconds, aspectRatio, storyIdea: idea });

  const run = async (action: () => Promise<string>) => {
    setStatus(null);
    try {
      setStatus({ ok: true, text: await action() });
    } catch (error: any) {
      setStatus({ ok: false, text: error?.message || "The template could not be loaded." });
    }
  };

  const copy = () => run(async () => {
    const text = await buildAiScriptTemplate(values());
    if (!navigator.clipboard?.writeText) throw new Error("Clipboard is unavailable here: use Download instead.");
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
    return "Copied. Paste it into ChatGPT, Claude or Gemini, then paste the reply into the script box.";
  });

  const download = () => run(async () => {
    downloadTextFile("ai-story-script-template.md", await buildAiScriptTemplate(values()), "text/markdown;charset=utf-8");
    return "Downloaded. Attach or paste it into any AI, then paste the reply into the script box.";
  });

  const loadExample = () => run(async () => {
    onLoadExample?.(await fetchScriptTemplateFile(SCRIPT_TEMPLATE_FILES.example));
    return "Example loaded into the script box: parse it to see how everything is detected.";
  });

  return (
    <section className={`stw${compact ? " stw--compact" : ""}`} data-testid="script-template-kit" aria-label="AI script template">
      <header className="stw-head">
        <span className="stw-badge">✦ One template</span>
        <h4>Get a perfect script from any AI</h4>
        <p>
          A single file with every rule and a full example. The AI's reply imports with characters, voices,
          movement and backgrounds already set up.
        </p>
      </header>

      <ol className="stw-steps">
        <li className="stw-step">
          <span className="stw-step-num">1</span>
          <div className="stw-step-body">
            <strong>Your idea</strong>
            <input
              type="text"
              className="stw-input"
              value={idea}
              onChange={(event) => setIdea(event.target.value)}
              placeholder="e.g. a little firefly who is afraid of the dark (optional)"
              aria-label="Story idea"
            />
            <span className="stw-hint">
              Uses {language}, {targetDurationSeconds > 0 ? `${targetDurationSeconds}s` : "~60s"}, {aspectRatio}
            </span>
          </div>
        </li>
        <li className="stw-step">
          <span className="stw-step-num">2</span>
          <div className="stw-step-body">
            <strong>Give the template to an AI</strong>
            <div className="stw-actions">
              <button type="button" className="stw-btn stw-btn--primary" onClick={copy} data-testid="copy-script-template">
                {copied ? "✓ Copied" : "📋 Copy template"}
              </button>
              <button type="button" className="stw-btn" onClick={download} data-testid="download-script-template">
                ⬇ Download .md
              </button>
            </div>
            <span className="stw-hint">ChatGPT · Claude · Gemini · any agent</span>
          </div>
        </li>
        <li className="stw-step">
          <span className="stw-step-num">3</span>
          <div className="stw-step-body">
            <strong>Paste its reply below</strong>
            <span className="stw-hint">Then press Parse / Import. Plain screenplay text works too.</span>
            {onLoadExample && (
              <button type="button" className="stw-link" onClick={loadExample}>
                or try a ready example →
              </button>
            )}
          </div>
        </li>
      </ol>

      <details className="stw-covers">
        <summary>What the template covers</summary>
        <ul>
          {COVERED.map(([icon, title, detail]) => (
            <li key={title}>
              <span aria-hidden="true">{icon}</span> <strong>{title}</strong> <em>{detail}</em>
            </li>
          ))}
        </ul>
      </details>

      {status && (
        <div role="status" className={status.ok ? "stw-status" : "stw-status stw-status--error"}>
          {status.text}
        </div>
      )}
    </section>
  );
};
