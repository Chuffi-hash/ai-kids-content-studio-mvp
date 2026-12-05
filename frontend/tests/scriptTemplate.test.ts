import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildAiScriptTemplate } from '../src/utils/scriptTemplates';

const dir = path.resolve('public/script-templates');

test('the single AI template has every rule, the movement guide and the complete example filled in', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string) => {
    const file = String(url).split('/').pop() as string;
    return new Response(fs.readFileSync(path.join(dir, file), 'utf8'), { status: 200 });
  }) as any;
  try {
    const text = await buildAiScriptTemplate({ language: 'Hindi', targetDurationSeconds: 90, aspectRatio: '9:16', storyIdea: 'a shy firefly' });
    assert.doesNotMatch(text, /\{\{[A-Z_]+\}\}/, 'no placeholder is left');
    assert.match(text, /Story idea: a shy firefly/);
    assert.match(text, /Target total duration: 90 seconds/);
    assert.match(text, /Aspect ratio: 9:16/);
    for (const section of ['## 2a. Movement', 'Precautions', '## 6. Final validation checklist', '## 8. Complete example']) {
      assert.ok(text.includes(section), section);
    }
    const example = fs.readFileSync(path.join(dir, 'story-script.example.json'), 'utf8').trim();
    assert.ok(text.includes(example), 'the example is embedded whole');
    assert.match(text, /"travelDirection": "right"/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
