/** Mirror of backend/src/services/animation/stage-image.ts.
 *
 * The front image a character shows on stage. A transparent cutout made with "Remove background"
 * wins over the original master, which keeps its opaque studio background (the master itself
 * stays the identity reference for generation).
 */
export function stageMasterImageUrl(character: { referenceImageUrl?: string | null; canonicalAppearance?: any }): string {
  const canonical = character.canonicalAppearance || {};
  const references = canonical.references || {};
  const original = character.referenceImageUrl || references.mainUrl || '';
  if (references.masterCutoutUrl) return String(references.masterCutoutUrl);
  const frontUrl = typeof references.directionalViews?.front === 'string'
    ? references.directionalViews.front
    : references.directionalViews?.front?.url;
  if (frontUrl && isCutout(frontUrl, references.directionalViewMetadata?.front, canonical.assets)) return String(frontUrl);
  return original;
}

function isCutout(url: string, metadata: any, assets: any): boolean {
  if (metadata?.backgroundRemoved) return true;
  const list: any[] = Array.isArray(assets) ? assets : [];
  const asset = list.find((item) => (metadata?.assetId && item?.id === metadata.assetId) || item?.url === url);
  return asset?.provider === 'local_background_removal' || /-cutout-[a-z0-9]+\.png$/i.test(url);
}
