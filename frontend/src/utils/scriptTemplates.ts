/**
 * The story-script template kit served from public/script-templates: a prompt to give
 * another AI (ChatGPT, Claude, Gemini), the JSON schema the parser validates against, and
 * a complete example. Shared by the Create Story import page and the editor import dialog.
 */
export const SCRIPT_TEMPLATE_FILES = {
  prompt: 'ai-story-script-template.md',
  schema: 'story-script.schema.json',
  example: 'story-script.example.json',
} as const;

export async function fetchScriptTemplateFile(fileName: string): Promise<string> {
  const base = (import.meta as any).env?.BASE_URL || '/';
  const response = await fetch(`${base}script-templates/${fileName}`);
  if (!response.ok) throw new Error(`Could not load ${fileName} (HTTP ${response.status}).`);
  return response.text();
}

export interface ScriptTemplateValues {
  language: string;
  targetDurationSeconds: number;
  aspectRatio: string;
  storyIdea?: string;
}

/** Fills the template placeholders with the user's choices. */
export function fillScriptTemplate(markdown: string, values: ScriptTemplateValues): string {
  const duration = values.targetDurationSeconds > 0 ? values.targetDurationSeconds : 60;
  const sceneHint = Math.max(2, Math.round(duration / 15));
  const idea = values.storyIdea?.trim() || 'Write an original, kind story suitable for young children.';
  return markdown
    .split('{{LANGUAGE}}').join(values.language)
    .split('{{TARGET_DURATION_SECONDS}}').join(String(duration))
    .split('{{SCENE_COUNT_HINT}}').join(String(sceneHint))
    .split('{{ASPECT_RATIO}}').join(values.aspectRatio)
    .split('{{AUDIENCE}}').join('All ages')
    .split('{{STORY_IDEA}}').join(idea);
}

/**
 * The one template to give an AI: rules, JSON shape, checklist and a complete example,
 * with the user's choices filled in.
 */
export async function buildAiScriptTemplate(values: ScriptTemplateValues): Promise<string> {
  const [template, example] = await Promise.all([
    fetchScriptTemplateFile(SCRIPT_TEMPLATE_FILES.prompt),
    fetchScriptTemplateFile(SCRIPT_TEMPLATE_FILES.example),
  ]);
  const filled = fillScriptTemplate(template, values);
  return filled.includes('{{EXAMPLE_JSON}}')
    ? filled.split('{{EXAMPLE_JSON}}').join(example.trim())
    : [filled, '## Complete example', '```json', example.trim(), '```', ''].join('\n');
}

export function downloadTextFile(fileName: string, text: string, mimeType: string): void {
  const blob = new Blob([text], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}
