import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyCharacterTransform, calculateResponsiveCharacterPlacement as editorPlacement } from '../../frontend/src/utils/characterPlacementEngine';
import { calculateResponsiveCharacterPlacement as videoPlacement } from '../../remotion/src/characters/placement-engine';

const picture = (instanceId: string, x: number) => ({
  instanceId, characterId: instanceId, name: instanceId, characterType: 'raster',
  imageUrl: '/a.png', x, y: 470, scale: 1, rotation: 0, zIndex: 1,
});
const scene: any = { characterInstances: [picture('a', 460), picture('b', 820)], animationClips: [] };

for (const format of ['9:16', '1:1', '4:5'] as const) {
  test(`dragging in ${format} moves one character without resizing or moving anything else`, () => {
    const before = editorPlacement({ instances: scene.characterInstances, format });
    const dragged = applyCharacterTransform({ animationData: scene, instanceId: 'a', updates: { x: 200, y: 600 }, format });
    const after = editorPlacement({ instances: dragged.characterInstances, format, formatVariants: dragged.formatVariants });
    assert.deepEqual([after[0].x, after[0].y, after[0].scale], [200, 600, before[0].scale]);
    assert.deepEqual([after[1].x, after[1].y, after[1].scale], [before[1].x, before[1].y, before[1].scale]);
  });
}

test('a vector rig attached to a picture character does not change its size in the video', () => {
  const withRig = scene.characterInstances.map((i: any) => ({ ...i, customRig: { baseWidth: 140, baseHeight: 210, parts: {} } }));
  const video = videoPlacement({ instances: withRig, format: '9:16' });
  const editor = editorPlacement({ instances: scene.characterInstances, format: '9:16' });
  assert.deepEqual(video.map((i) => [i.x, i.y, i.scale]), editor.map((i) => [i.x, i.y, i.scale]));
});
