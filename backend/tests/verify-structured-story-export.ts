import dotenv from 'dotenv';
import path from 'path';
dotenv.config({ path: path.resolve(process.cwd(), '.env') });

import fs from 'fs';
import assert from 'node:assert/strict';
import {
  deleteStory,
  deleteCharacter,
  getScenesByStoryId,
} from '../src/services/database/database.service.js';
import { StoryGenerationService } from '../src/services/story-generation/story-generation.service.js';
import { StoryProviderFactory } from '../src/services/story-generation/providers/story-provider.factory.js';
import { DeterministicStoryProvider } from '../src/services/story-generation/providers/deterministic-story.provider.js';
import { VideoAssemblyService } from '../src/services/video-assembly/video-assembly.service.js';
// @ts-ignore
import ffprobeStatic from '@ffprobe-installer/ffprobe';
import { execFile } from 'child_process';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);
StoryProviderFactory.setMockProvider(new DeterministicStoryProvider());

async function verifyStructuredStoryExport() {
  console.log('=== E2E: Family story -> speaker attribution -> animation -> MP4 export ===');
  let testStoryId: string | null = null;
  const createdCharIds: string[] = [];
  let videoFullPath: string | null = null;

  try {
    const result = await StoryGenerationService.generateAndPersistStory({
      topic: 'Pip the Bear and Sammy explore an enchanted forest, help a lost friend cross a sparkling stream, and discover that kindness and teamwork make every adventure brighter.',
      title: "Pip and Sammy's Enchanted Forest Adventure",
      ageGroup: 'Family',
      audience: 'All ages',
      desiredDurationSeconds: 30,
      sceneCount: 3,
      language: 'en',
      genre: 'Family Adventure',
      lesson: 'Kindness grows when we help one another.',
    });

    testStoryId = result.story.storyId;
    for (const character of result.characters) {
      if (!character.isExisting && character.id) createdCharIds.push(character.id);
    }

    assert.ok(testStoryId, 'Story generation must return a persisted story ID');
    assert.equal(result.story.title, "Pip and Sammy's Enchanted Forest Adventure");
    assert.ok(result.characters.length >= 2, 'The story should resolve both main characters');
    assert.ok(result.scenes.length >= 3, 'The story should contain at least three scenes');

    const dbScenes = await getScenesByStoryId(testStoryId);
    assert.equal(dbScenes.length, result.scenes.length, 'All generated scenes must persist');

    let previousEndMs = 0;
    let totalDialogueLines = 0;
    let totalAnimationClips = 0;

    for (const [index, scene] of dbScenes.entries()) {
      assert.ok(scene.title?.trim(), `Scene ${index + 1} needs a title`);
      assert.ok(scene.visualPrompt?.trim(), `Scene ${index + 1} needs a visual prompt`);
      assert.ok(scene.narration?.trim(), `Scene ${index + 1} needs narration`);
      const sceneDialogueText = ((scene.animationData as any)?.dialogueLines || []).map((line: any) => line.text).join(' ');
      assert.notEqual(scene.narration.trim(), sceneDialogueText.trim(), `Scene ${index + 1} narration must remain separate from character dialogue`);
      assert.ok(scene.startMs >= previousEndMs, `Scene ${index + 1} timeline must not overlap the previous scene`);
      if (index > 0) assert.equal(scene.startMs, previousEndMs, 'Scene timeline must be contiguous');
      previousEndMs = scene.endMs;

      const animation = scene.animationData as any;
      assert.ok(animation, `Scene ${index + 1} must persist animation data`);
      assert.ok(animation.characterInstances?.length >= 1, `Scene ${index + 1} must contain a character instance`);
      assert.ok(animation.animationClips?.length >= 1, `Scene ${index + 1} must contain animation clips`);
      assert.ok(animation.dialogueLines?.length >= 1, `Scene ${index + 1} must contain character dialogue`);
      totalAnimationClips += animation.animationClips.length;
      totalDialogueLines += animation.dialogueLines.length;

      const instances = animation.characterInstances as any[];
      for (const line of animation.dialogueLines as any[]) {
        assert.ok(line.text?.trim(), 'Dialogue text must not be empty');
        assert.ok(line.characterName?.trim(), 'Dialogue must have an explicit speaker');
        assert.notEqual(line.characterName.toLowerCase(), 'narrator', 'Character dialogue must not be silently attributed to Narrator');
        assert.ok(line.characterInstanceId, `Dialogue speaker ${line.characterName} must resolve to a specific scene instance`);
        const target = instances.find((instance) => instance.instanceId === line.characterInstanceId);
        assert.ok(target, `Dialogue target ${line.characterInstanceId} must exist in its scene`);
        assert.equal(
          target.name.toLowerCase(),
          line.characterName.toLowerCase(),
          'Dialogue speaker name must match its targeted character instance'
        );
        if (line.provider === 'rhubarb_lip_sync' || line.lipSyncMeta?.provider === 'rhubarb_lip_sync') {
          assert.equal(line.lipSyncMeta?.isPhonemeAligned, false, 'Rhubarb cues must not be mislabeled as phoneme forced-alignment');
        }
      }
    }

    assert.ok(totalDialogueLines >= 3, 'The complete story must contain multiple character dialogue lines');
    assert.ok(totalAnimationClips >= 3, 'The complete story must contain character animation clips');

    console.log(`Story persisted: ${result.story.title}; scenes=${dbScenes.length}; dialogueLines=${totalDialogueLines}; animationClips=${totalAnimationClips}`);

    const assemblyService = new VideoAssemblyService();
    const job = assemblyService.startExportJob({
      storyId: testStoryId,
      resolution: '720p',
      fps: 15,
      backgroundMusic: 'gentle-storybook',
      musicVolume: 0.15,
    });

    let completedJob: any = null;
    for (let attempt = 0; attempt < 240; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      const current = assemblyService.getJob(job.id);
      assert.ok(current, 'Export job must remain available until completion');
      if (current.status === 'completed') {
        completedJob = current;
        break;
      }
      if (current.status === 'failed') throw new Error(`MP4 export failed: ${current.error}`);
      if (attempt % 10 === 9) console.log(`Export progress: ${current.progress}% (${current.stage || 'processing'})`);
    }
    assert.ok(completedJob, 'MP4 export must finish within four minutes');

    const videoRelative = (completedJob.downloadUrl || completedJob.outputPath || '').replace(/^\//, '');
    assert.ok(videoRelative, 'Export job must return an output path');
    videoFullPath = path.resolve(process.cwd(), videoRelative);
    assert.ok(fs.existsSync(videoFullPath), `MP4 must exist on disk: ${videoFullPath}`);

    const stats = fs.statSync(videoFullPath);
    assert.ok(stats.size > 10_000, `MP4 must contain rendered media, got only ${stats.size} bytes`);

    const { stdout } = await execFileAsync(ffprobeStatic.path, [
      '-v', 'error',
      '-print_format', 'json',
      '-show_format',
      '-show_streams',
      videoFullPath,
    ]);
    const probe = JSON.parse(stdout);
    const video = probe.streams?.find((stream: any) => stream.codec_type === 'video');
    const audio = probe.streams?.find((stream: any) => stream.codec_type === 'audio');
    assert.ok(video, 'MP4 must contain a video stream');
    assert.equal(video.codec_name, 'h264', 'MP4 video must be H.264');
    assert.equal(video.width, 1280, 'MP4 width must be 1280 for 720p landscape');
    assert.equal(video.height, 720, 'MP4 height must be 720 for 720p landscape');
    assert.ok(audio, 'MP4 must contain an audio stream');
    assert.equal(audio.codec_name, 'aac', 'MP4 audio must be AAC');
    assert.ok(Number(probe.format?.duration) > 5, 'MP4 duration must be greater than five seconds');

    console.log(`PASS: ${stats.size} bytes; ${probe.format.duration}s; H.264 1280x720 + AAC; ${totalDialogueLines} attributed dialogue lines.`);
  } finally {
    if (videoFullPath && fs.existsSync(videoFullPath)) {
      await fs.promises.unlink(videoFullPath).catch(() => undefined);
    }
    if (testStoryId) await deleteStory(testStoryId).catch(() => undefined);
    for (const characterId of createdCharIds) {
      await deleteCharacter(characterId).catch(() => undefined);
    }
  }
}

verifyStructuredStoryExport()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error('STORY-TO-MP4 E2E FAILED:', error);
    process.exit(1);
  });
