/**
 * Preview synthesized prompts for all 12 scenes of अधूरी कहानी
 * Adds delay between calls to avoid Gemini rate limits.
 */
import { StoryContextService } from './services/google-flow/story-context.service.js';
import { PromptSynthesizerService } from './services/google-flow/prompt-synthesizer.service.js';

const STORY_ID = 'story-1797496240542-e643ecc1';
const context = await StoryContextService.resolveStoryContext(STORY_ID);
console.log('\n=== Synthesized prompts for:', context.story.title, '===');
console.log('Visual style:', context.story.visualStyle, '| Genre:', context.story.genre, '\n');

for (const scene of context.scenes.sort((a, b) => a.number - b.number)) {
  const overlayTypes = Array.isArray(scene.animationData?.overlays)
    ? (scene.animationData!.overlays as any[]).map((o: any) => String(o?.type || '')).filter(Boolean)
    : [];

  const result = await PromptSynthesizerService.synthesizeBackground({
    storyTitle: context.story.title,
    visualStyle: context.story.visualStyle,
    genre: context.story.genre,
    logline: context.story.logline,
    sceneNumber: scene.number,
    sceneTitle: scene.title,
    narration: scene.narration,
    declaredLocation: scene.location,
    declaredTimeOfDay: scene.timeOfDay,
    declaredWeather: scene.weather,
    declaredVisualEffects: overlayTypes,
    characterNames: context.characters.map((c) => c.name),
  });

  console.log(`Scene ${scene.number}: ${scene.title}`);
  if (result) {
    console.log(`  [${result.provider}/${result.model}]`);
    console.log(`  Setting: ${result.setting} | ${result.timeOfDay} | ${result.weather}`);
    console.log(`  Prompt: ${result.finalPrompt}`);
    if (result.corrections.length > 0) console.log(`  Corrections: ${result.corrections.join('; ')}`);
  } else {
    console.log('  (no AI result — provider unavailable)');
  }
  console.log();

  // 2-second delay between calls to stay within Gemini rate limits
  await new Promise((r) => setTimeout(r, 2000));
}
console.log('Done. No images were generated.');
