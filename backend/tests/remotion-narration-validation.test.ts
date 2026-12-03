import test from 'node:test';
import assert from 'node:assert/strict';
import { RemotionManifestAdapter } from '../src/services/video-assembly/remotion-manifest.adapter.js';
import { calculateAuthoritativeSpeechSchedule } from '../src/services/audio-generation/speech-schedule.types.js';

test('Remotion Narration Data Contract & Validation Suite', async (t) => {
  const adapter = new RemotionManifestAdapter();

  const mockStory = {
    storyId: 'story-narration-test',
    title: 'Narration Contract Story',
    targetLanguage: 'hi',
  };

  await t.test('1. Valid English narration string is adapted correctly', async () => {
    const scene = {
      sceneId: 'scene-en',
      number: 1,
      title: 'English Scene',
      narration: 'Deep in the enchanted forest, Pip and Sammy discovered a glowing flower.',
      audioUrl: '/storage/audio/test-en.mp3',
      actualAudioDurationMs: 2500,
    };

    const manifest = await adapter.buildManifest(mockStory as any, [scene as any], {
      format: '16:9',
      resolution: '720p',
    });

    assert.equal(manifest.scenes.length, 1);
    assert.equal(manifest.scenes[0].caption, scene.narration);
    assert.equal(manifest.scenes[0].narration?.text, scene.narration);
    assert.equal(manifest.scenes[0].narration?.durationMs, 2500);
  });

  await t.test('2. Valid Hindi Devanagari narration string is preserved exactly without corruption', async () => {
    const hindiText = 'नमस्ते, यह हमारी प्यारी पृथ्वी की सुंदर और अनोखी कहानी है।';
    const scene = {
      sceneId: 'scene-hi',
      number: 1,
      title: 'Hindi Scene',
      narration: hindiText,
      audioUrl: '/storage/audio/test-hi.mp3',
      actualAudioDurationMs: 3000,
    };

    const manifest = await adapter.buildManifest(mockStory as any, [scene as any], {
      format: '16:9',
      resolution: '720p',
    });

    assert.equal(manifest.scenes[0].caption, hindiText);
    assert.equal(manifest.scenes[0].narration?.text, hindiText);
    assert.equal(manifest.scenes[0].narration?.durationMs, 3000);
  });

  await t.test('3. Missing / undefined narration is handled safely without throwing', async () => {
    const scene = {
      sceneId: 'scene-no-narration',
      number: 1,
      title: 'Dialogue Only Scene',
      // narration is undefined
      animationData: {
        dialogues: [
          { id: 'd1', characterName: 'Pip', text: 'Hello!', durationMs: 1200 },
        ],
      },
    };

    const manifest = await adapter.buildManifest(mockStory as any, [scene as any], {
      format: '16:9',
      resolution: '720p',
    });

    assert.equal(manifest.scenes.length, 1);
    assert.equal(manifest.scenes[0].caption, '');
    assert.equal(manifest.scenes[0].narration, undefined);
  });

  await t.test('4. Null narration is handled safely as empty narration', async () => {
    const scene = {
      sceneId: 'scene-null-narration',
      number: 1,
      title: 'Null Narration Scene',
      narration: null,
    };

    const manifest = await adapter.buildManifest(mockStory as any, [scene as any], {
      format: '16:9',
      resolution: '720p',
    });

    assert.equal(manifest.scenes.length, 1);
    assert.equal(manifest.scenes[0].caption, '');
    assert.equal(manifest.scenes[0].narration, undefined);
  });

  await t.test('5. Malformed narration object throws descriptive TypeError rather than silent coercion', async () => {
    const malformedScene = {
      sceneId: 'scene-malformed',
      number: 1,
      title: 'Malformed Object Scene',
      narration: { text: 'Object narration violates Prisma schema', audioUrl: '/audio.mp3' },
    };

    await assert.rejects(
      async () => {
        await adapter.buildManifest(mockStory as any, [malformedScene as any], {
          format: '16:9',
          resolution: '720p',
        });
      },
      (err: any) => {
        assert.ok(err instanceof TypeError, 'Must throw TypeError for non-string narration');
        assert.ok(err.message.includes('Invalid scene narration for scene'), 'Error message must identify invalid scene narration');
        assert.ok(err.message.includes('expected string, received object'), 'Error message must state expected string received object');
        return true;
      }
    );
  });

  await t.test('6. Malformed narration number/boolean throws descriptive TypeError', async () => {
    const numberScene = {
      sceneId: 'scene-number',
      number: 1,
      narration: 12345,
    };

    await assert.rejects(
      async () => {
        await adapter.buildManifest(mockStory as any, [numberScene as any], { format: '16:9' });
      },
      /expected string, received number/
    );
  });

  await t.test('7. calculateAuthoritativeSpeechSchedule rejects malformed narration text shape', () => {
    assert.throws(
      () => {
        calculateAuthoritativeSpeechSchedule({
          narration: {
            text: { invalid: true } as any,
          },
          dialogues: [],
        });
      },
      (err: any) => {
        assert.ok(err instanceof TypeError);
        assert.ok(err.message.includes('CalculateScheduleInput.narration.text must be a string'));
        return true;
      }
    );
  });

  await t.test('8. Forced-aligned narration uses exact spoken text and provider word timings', async () => {
    const spokenText = 'नमस्ते बच्चों यह हमारी कहानी है';
    const timings = [
      { text: 'नमस्ते', startMs: 100, endMs: 480 },
      { text: 'बच्चों', startMs: 510, endMs: 820 },
      { text: 'यह', startMs: 850, endMs: 980 },
      { text: 'हमारी', startMs: 1010, endMs: 1310 },
      { text: 'कहानी', startMs: 1340, endMs: 1690 },
      { text: 'है', startMs: 1720, endMs: 1840 },
    ];
    const manifest = await adapter.buildManifest(
      mockStory as any,
      [{
        sceneId: 'scene-forced-narration',
        number: 1,
        title: 'Forced Alignment Scene',
        narration: 'नमस्ते बच्चों। [production note removed before TTS]',
        audioUrl: '/storage/audio/forced-narration.wav',
        actualAudioDurationMs: 2000,
        animationData: {
          narrationSourceText: 'नमस्ते बच्चों। [production note removed before TTS]',
          narrationSpokenText: spokenText,
          narrationWordTimings: timings,
          narrationWordTimingSource: 'forced_aligner',
          narrationWordTimingIsApproximate: false,
        },
      }] as any,
      { format: '16:9', resolution: '720p' }
    );

    const scene = manifest.scenes[0];
    assert.equal(scene.caption, spokenText);
    assert.equal(scene.narration?.text, spokenText);
    assert.deepEqual(scene.narration?.wordTimings, timings);
    assert.equal(scene.narration?.wordTimingSource, 'forced_aligner');
    assert.equal(scene.narration?.wordTimingIsApproximate, false);
    assert.equal(
      (manifest.validationWarnings || []).some((warning: any) => warning.code === 'APPROXIMATE_WORD_TIMING'),
      false
    );
  });

  await t.test('9. Estimated narration timing is explicitly marked and warned', async () => {
    const manifest = await adapter.buildManifest(
      mockStory as any,
      [{
        sceneId: 'scene-estimated-narration',
        number: 1,
        title: 'Estimated Alignment Scene',
        narration: 'This narration has no forced alignment.',
        audioUrl: '/storage/audio/estimated-narration.wav',
        actualAudioDurationMs: 2400,
        animationData: {
          narrationSourceText: 'This narration has no forced alignment.',
          narrationSpokenText: 'This narration has no forced alignment.',
          narrationWordTimingSource: 'estimated',
          narrationWordTimingIsApproximate: true,
          narrationWordTimingWarning: 'WhisperX is disabled for this test.',
        },
      }] as any,
      { format: '16:9', resolution: '720p' }
    );

    const scene = manifest.scenes[0];
    assert.equal(scene.narration?.wordTimingSource, 'estimated');
    assert.equal(scene.narration?.wordTimingIsApproximate, true);
    assert.ok(scene.narration?.wordTimingWarning?.includes('WhisperX is disabled'));
    assert.ok(
      (manifest.validationWarnings || []).some((warning: any) => warning.code === 'APPROXIMATE_WORD_TIMING')
    );
  });

  await t.test('10. Stale narration timestamps are discarded after the narration script changes', async () => {
    const manifest = await adapter.buildManifest(
      mockStory as any,
      [{
        sceneId: 'scene-stale-narration',
        number: 1,
        title: 'Stale Alignment Scene',
        narration: 'Updated narration that does not match the old voice audio.',
        audioUrl: '/storage/audio/old-narration.wav',
        actualAudioDurationMs: 2400,
        animationData: {
          narrationSourceText: 'Old narration that produced the stored voice audio.',
          narrationSpokenText: 'Old narration that produced the stored voice audio.',
          narrationWordTimings: [{ text: 'Old', startMs: 0, endMs: 300 }],
          narrationWordTimingSource: 'forced_aligner',
          narrationWordTimingIsApproximate: false,
        },
      }] as any,
      { format: '16:9', resolution: '720p' }
    );

    const scene = manifest.scenes[0];
    assert.equal(scene.narration?.wordTimingSource, 'estimated');
    assert.equal(scene.narration?.wordTimingIsApproximate, true);
    assert.ok(scene.narration?.wordTimingWarning?.includes('text changed'));
    assert.equal(scene.narration?.text, 'Updated narration that does not match the old voice audio.');
    assert.ok(scene.narration?.wordTimings?.length);
  });
});
