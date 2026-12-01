import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { RemotionManifestAdapter } from '../src/services/video-assembly/remotion-manifest.adapter.js';

test('Remotion image asset resolution detects SVG bytes and omits missing local storage files', async (t) => {
  const storageDir = 'storage';
  const fixtureId = randomUUID();
  const fixtureDir = path.resolve(process.cwd(), storageDir, 'temp', 'remotion-asset-mime', fixtureId);
  const svgWithPngExtension = path.join(fixtureDir, 'legacy-provider-output.png');
  await fs.mkdir(fixtureDir, { recursive: true });
  await fs.writeFile(
    svgWithPngExtension,
    '\uFEFF  <?xml version="1.0" encoding="UTF-8"?>\\n  <svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#0f172a"/></svg>',
    'utf8',
  );

  t.after(async () => {
    await fs.rm(fixtureDir, { recursive: true, force: true });
  });

  const adapter = new RemotionManifestAdapter({ storageDir });
  const encoded = adapter.convertLocalImageToDataUri(
    `/storage/temp/remotion-asset-mime/${fixtureId}/legacy-provider-output.png`,
  );

  assert.ok(encoded.startsWith('data:image/svg+xml;base64,'), 'SVG bytes must never be mislabeled as PNG');
  const decoded = Buffer.from(encoded.slice(encoded.indexOf(',') + 1), 'base64').toString('utf8');
  assert.match(decoded, /<svg\\b/i);

  const missingLocalStorageAsset = adapter.convertLocalImageToDataUri(
    `/storage/branding/missing-${fixtureId}.png`,
  );
  assert.equal(missingLocalStorageAsset, '', 'Missing optional local assets must not become unreachable localhost URLs');

  const remoteAsset = 'https://cdn.example.test/logo.png';
  assert.equal(adapter.convertLocalImageToDataUri(remoteAsset), remoteAsset, 'Remote image URLs must remain unchanged');
});
