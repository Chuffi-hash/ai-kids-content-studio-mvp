import { Router } from 'express';
import { SceneDirectorService } from '../services/scene-director/scene-director.service.js';
import { planSceneTransitions } from '../services/scene-director/transition-planner.js';
import {
  getStoryByStoryId,
  getScenesByStoryId,
  updateScene,
  getCharactersByStoryId,
} from '../services/database/database.service.js';

export const sceneDirectorRouter = Router();
const sceneDirector = new SceneDirectorService();

// POST auto-direct all scenes in a story
sceneDirectorRouter.post('/auto-direct/:storyId', async (req, res) => {
  try {
    const { storyId } = req.params;
    const { format = '16:9' } = req.body;

    let story: any;
    let scenes: any[] = [];
    let allChars: any[] = [];

    try {
      story = await getStoryByStoryId(storyId);
      scenes = await getScenesByStoryId(storyId);
      allChars = await getCharactersByStoryId(storyId);
    } catch {
      // Offline / standalone fallback
      scenes = req.body.scenes || [];
      allChars = req.body.characters || [];
    }

    if (!scenes || scenes.length === 0) {
      return res.status(400).json({ message: 'No scenes found for story' });
    }

    const directedScenes: any[] = [];

    // Plan every scene's entry transition up front so neighbours (location change,
    // slide streak limit) can be compared. User-set transitions are kept as they are.
    const transitionPlan = planSceneTransitions(
      scenes.map((s: any) => ({
        sceneId: s.sceneId || s.id,
        title: s.title,
        visualPrompt: s.visualPrompt,
        narration: s.narration,
        existing: s.animationData?.transition,
      })),
      { format, transitionsEnabled: req.body.transitionsEnabled !== false }
    );

    for (let i = 0; i < scenes.length; i++) {
      const scene = scenes[i];
      const sceneNum = scene.number || i + 1;
      const animData = scene.animationData || {};

      // Match characters for this scene — only the ones already in it, not the whole DB.
      let sceneCharIds: string[] = [];
      if (Array.isArray(animData.characterInstances) && animData.characterInstances.length > 0) {
        sceneCharIds = animData.characterInstances.map((ci: any) => ci.characterId).filter(Boolean);
      } else {
        try {
          const parsed = scene.characterIds ? JSON.parse(scene.characterIds) : [];
          sceneCharIds = Array.isArray(parsed) ? parsed : [parsed];
        } catch { /* ignore parse failure */ }
      }
      const sceneChars = sceneCharIds.length > 0
        ? allChars.filter((c: any) => sceneCharIds.includes(c.id))
        : [];

      const rawDialogues = Array.isArray(animData.dialogueLines)
        ? animData.dialogueLines
        : (Array.isArray(animData.dialogues) ? animData.dialogues : []);

      const direction = sceneDirector.directScene({
        sceneId: scene.sceneId || scene.id,
        sceneNumber: sceneNum,
        totalScenes: scenes.length,
        format,
        characters: sceneChars.map((c: any) => ({
          id: c.id,
          name: c.name,
          visualDescription: c.visualDescription,
        })),
        dialogueLines: rawDialogues,
        narration: scene.narration,
        existingBackgroundUrl: animData.background?.imageUrl || scene.imageUrl,
        transition: transitionPlan[i]?.transition,
      });

      const updatedAnimData = sceneDirector.applyDirectionToAnimationData(direction, animData);

      try {
        await updateScene(scene.sceneId || scene.id, {
          animationData: updatedAnimData,
        });
      } catch {
        // standalone test
      }

      directedScenes.push({
        sceneId: scene.sceneId || scene.id,
        sceneNumber: sceneNum,
        direction,
        animationData: updatedAnimData,
      });
    }

    res.json({
      success: true,
      storyId,
      format,
      scenes: directedScenes,
    });
  } catch (err: any) {
    console.error('[SceneDirector] Auto-direct failed:', err);
    res.status(500).json({ message: err.message || 'Auto-direct failed' });
  }
});

// POST apply direction to a single scene
sceneDirectorRouter.post('/apply/:sceneId', async (req, res) => {
  try {
    const { sceneId } = req.params;
    const { direction, existingAnimationData } = req.body;

    if (!direction) {
      return res.status(400).json({ message: 'direction object is required' });
    }

    const updatedAnimData = sceneDirector.applyDirectionToAnimationData(direction, existingAnimationData || {});

    try {
      await updateScene(sceneId, {
        animationData: updatedAnimData,
      });
    } catch {
      // offline/test
    }

    res.json({
      success: true,
      sceneId,
      animationData: updatedAnimData,
    });
  } catch (err: any) {
    console.error('[SceneDirector] Apply direction failed:', err);
    res.status(500).json({ message: err.message || 'Failed to apply scene direction' });
  }
});
