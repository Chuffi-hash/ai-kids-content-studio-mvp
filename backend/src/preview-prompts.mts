/**
 * Preview synthesized prompts for all 12 scenes of अधूरी कहानी
 * WITHOUT generating any images.
 */
import { prisma } from './services/database/database.service.js';
import { StoryContextService } from './services/google-flow/story-context.service.js';
import { PromptSynthesizerService } from './services/google-flow/prompt-synthesizer.service.js';

const STORY_ID = 'story-1797496240542-e643ecc1';
const context = await StoryContextService.resolveStoryContext(STORY_ID);
console.log('\n=== Synthesized prompts for:', context.story.title, '===\n');
console.log('Visual style:', context.story.visualStyle);
console.log('Genre:', context.story.genre, '\n');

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

  console.log(`--- Scene ${scene.number}: ${scene.title} ---`);
  if (result) {
    console.log('Provider:', result.provider, '/', result.model);
    console.log('Setting:', result.setting, '|', result.timeOfDay, '|', result.weather);
    console.log('Prompt:', result.finalPrompt);
    if (result.corrections.length > 0) {
      console.log('Corrections:', result.corrections.join('; '));
    }
  } else {
    console.log('⚠️ No synthesizer result');
  }
  console.log();
}
