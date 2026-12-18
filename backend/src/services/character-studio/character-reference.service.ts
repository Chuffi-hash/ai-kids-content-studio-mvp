import {
  CharacterAssetRecord,
  GenerationCategory,
  BodyPoseAction,
  LocomotionAction,
  isLocomotionAction,
} from './character-studio.types.js';
import {
  getCharacterById,
  updateCharacter,
} from '../database/database.service.js';
import { effectiveWalkStatus } from '../animation/walk-sequences.js';

export type MappedAnimationAction = 'idle' | 'walk' | 'wave' | 'jump' | 'point';

export class CharacterReferenceService {
  /**
   * Maps a generated body pose action to the native vector animation rig action.
   */
  public mapActionToRigAction(action?: string): MappedAnimationAction {
    if (!action) return 'idle';
    const normalized = action.toLowerCase().trim();

    if (normalized.includes('walk') || normalized.includes('run') || normalized.includes('fly') || normalized.includes('fall')) {
      return 'walk';
    }
    if (normalized.includes('wav') || normalized.includes('danc')) {
      return 'wave';
    }
    if (normalized.includes('jump')) {
      return 'jump';
    }
    if (normalized.includes('point')) {
      return 'point';
    }
    return 'idle';
  }

  /**
   * Retrieves all asset variations stored for a character.
   */
  public async getCharacterAssets(characterId: string): Promise<CharacterAssetRecord[]> {
    const character = await getCharacterById(characterId);
    if (!character) {
      throw new Error(`Character ${characterId} not found`);
    }

    const canonical =
      typeof character.canonicalAppearance === 'object' && character.canonicalAppearance !== null
        ? (character.canonicalAppearance as any)
        : {};

    const assets: CharacterAssetRecord[] = Array.isArray(canonical.assets) ? canonical.assets : [];

    // If master reference exists on the character record but not yet in assets array, synthesize it
    if (character.referenceImageUrl && !assets.some((a) => a.url === character.referenceImageUrl)) {
      assets.unshift({
        id: `master-${characterId}`,
        characterId,
        assetType: 'main',
        prompt: character.referenceImagePrompt || 'Master Reference Image',
        provider: 'native',
        model: 'canonical',
        url: character.referenceImageUrl,
        isMasterReference: true,
        createdAt: character.createdAt.toISOString(),
      });
    }

    return assets;
  }

  /**
   * Saves a newly generated asset record against a character.
   */
  public async saveAssetToCharacter(
    characterId: string,
    asset: Omit<CharacterAssetRecord, 'characterId'>
  ): Promise<{ character: any; asset: CharacterAssetRecord }> {
    const character = await getCharacterById(characterId);
    if (!character) {
      throw new Error(`Character ${characterId} not found`);
    }

    const canonical =
      typeof character.canonicalAppearance === 'object' && character.canonicalAppearance !== null
        ? (character.canonicalAppearance as any)
        : {};

    const existingAssets: CharacterAssetRecord[] = Array.isArray(canonical.assets)
      ? [...canonical.assets]
      : [];

    const fullAsset: CharacterAssetRecord = {
      ...asset,
      characterId,
      // Saved files still need visual identity/orientation review unless a
      // separate validator explicitly marked them as validated.
      validationStatus: asset.validationStatus || 'needs_review',
    };

    // If marked as master reference, demote any previous master flag
    if (asset.isMasterReference) {
      for (const a of existingAssets) {
        a.isMasterReference = false;
      }
    }

    // Prepend or update existing asset by ID (idempotent registration)
    const existingIndex = existingAssets.findIndex((a) => a.id === fullAsset.id);
    if (existingIndex >= 0) {
      existingAssets[existingIndex] = {
        ...existingAssets[existingIndex],
        ...fullAsset,
      };
    } else {
      existingAssets.unshift(fullAsset);
    }

    // Prepare updated canonicalAppearance object
    const existingRefs = canonical.references || {};
    const updatedRefs = {
      ...existingRefs,
    };

    const isMasterAsset = Boolean(asset.isMasterReference || asset.assetType === 'main');
    if (isMasterAsset) {
      updatedRefs.mainUrl = asset.url;
    } else if (asset.assetType === 'turnaround') {
      updatedRefs.turnaroundUrl = asset.url;
    } else if (asset.assetType === 'expression') {
      updatedRefs.expressionUrl = asset.url;
    } else if (asset.assetType === 'pose') {
      updatedRefs.poseUrl = asset.url;
    }

    const directionAliases: Record<string, string> = {
      three_quarter_left: 'front-left',
      front_three_quarter_left: 'front-left',
      three_quarter_right: 'front-right',
      front_three_quarter_right: 'front-right',
      left_profile: 'left',
      right_profile: 'right',
      back_three_quarter_left: 'back-left',
      back_three_quarter_right: 'back-right',
      front_view: 'front',
      back_view: 'back',
    };
    const rawDir = String(asset.direction || '').trim().toLowerCase();
    const normalizedDirection = directionAliases[rawDir] || rawDir;
    if (normalizedDirection) {
      fullAsset.direction = normalizedDirection;
    }

    // Keep individually imported Google Flow views discoverable without requiring
    // a full turnaround sheet. Only authored view keys are registered here.
    const supportedDirections = new Set([
      'front',
      'front-left',
      'front-right',
      'left',
      'right',
      'back-left',
      'back-right',
      'back',
    ]);
    if (normalizedDirection && supportedDirections.has(normalizedDirection)) {
      const directionalViews = {
        ...(existingRefs.directionalViews || {}),
      };
      const directionalViewMetadata = {
        ...(existingRefs.directionalViewMetadata || {}),
      };

      if (!isMasterAsset) {
        // Only non-master assets may occupy a directional slot. A canonical
        // front reference is the identity anchor, not a generated turntable view.
        directionalViews[normalizedDirection] = fullAsset.url;
        directionalViewMetadata[normalizedDirection] = {
          assetId: fullAsset.id,
          direction: normalizedDirection,
          url: fullAsset.url,
          jobId: fullAsset.jobId || null,
          sourceCanonicalReferenceId: fullAsset.sourceCanonicalReferenceId || null,
          validationStatus: fullAsset.validationStatus || 'needs_review',
          validationDetails: fullAsset.validationDetails || null,
          prompt: fullAsset.prompt,
          updatedAt: fullAsset.createdAt,
        };
      } else {
        // Repair legacy data where a previous master image was accidentally
        // recorded as the directional front view. Preserve a genuine separate
        // front-turnaround asset if one already exists.
        const existingUrl = directionalViews[normalizedDirection];
        const existingMeta = directionalViewMetadata[normalizedDirection] || {};
        const mappedAsset = existingAssets.find(
          (candidate) =>
            candidate.direction === normalizedDirection &&
            ((existingMeta.assetId && candidate.id === existingMeta.assetId) ||
              (existingUrl && candidate.url === existingUrl)),
        );
        if (mappedAsset && (mappedAsset.assetType === 'main' || mappedAsset.isMasterReference)) {
          const replacement = existingAssets.find(
            (candidate) =>
              candidate.direction === normalizedDirection &&
              candidate.url &&
              candidate.assetType !== 'main' &&
              !candidate.isMasterReference,
          );
          if (replacement) {
            directionalViews[normalizedDirection] = replacement.url;
            directionalViewMetadata[normalizedDirection] = {
              assetId: replacement.id,
              direction: normalizedDirection,
              url: replacement.url,
              jobId: replacement.jobId || null,
              sourceCanonicalReferenceId: replacement.sourceCanonicalReferenceId || null,
              validationStatus: replacement.validationStatus || 'needs_review',
              validationDetails: replacement.validationDetails || null,
              prompt: replacement.prompt,
              updatedAt: replacement.createdAt,
            };
          } else {
            delete directionalViews[normalizedDirection];
            delete directionalViewMetadata[normalizedDirection];
          }
        }
      }

      updatedRefs.directionalViews = directionalViews;
      updatedRefs.directionalViewMetadata = directionalViewMetadata;
    }

    if (isLocomotionAction(fullAsset.animationAction)) {
      // walk, run, tiptoe and march each keep their own cycle per direction.
      const action = fullAsset.animationAction;
      const direction = fullAsset.animationDirection || 'front';
      const frameIndex = Number(fullAsset.frameIndex);
      const frameCount = Number(fullAsset.frameCount);
      if (
        !Number.isInteger(frameIndex) ||
        !Number.isInteger(frameCount) ||
        frameIndex < 0 ||
        frameCount < 4 ||
        frameCount > 12 ||
        frameIndex >= frameCount
      ) {
        throw new Error('Invalid walk-cycle frame metadata.');
      }

      const animations = { ...(existingRefs.animationSequences || {}) };
      const actionSequences = { ...(animations[action] || {}) };
      const existingSequence = actionSequences[direction] || {};
      const frames = Array.isArray(existingSequence.frames)
        ? [...existingSequence.frames]
        : new Array(frameCount).fill(null);
      while (frames.length < frameCount) frames.push(null);
      frames[frameIndex] = {
        assetId: fullAsset.id,
        url: fullAsset.url,
        frameIndex,
        frameCount,
        validationStatus: fullAsset.validationStatus || 'needs_review',
        validationDetails: fullAsset.validationDetails || null,
        prompt: fullAsset.prompt,
        updatedAt: fullAsset.createdAt,
      };

      const complete = frames.slice(0, frameCount).every((frame: any) => Boolean(frame?.url));
      const masterIsValidated = updatedRefs.masterValidationStatus === 'validated';
      const approved = complete && (
        masterIsValidated ||
        frames.slice(0, frameCount).every((frame: any) => frame.validationStatus === 'validated')
      );
      actionSequences[direction] = {
        ...existingSequence,
        action,
        direction,
        frameCount,
        frameDurationMs: existingSequence.frameDurationMs || 125,
        loop: true,
        frames: frames.slice(0, frameCount),
        isComplete: complete,
        validationStatus: approved ? 'validated' : 'needs_review',
      };
      animations[action] = actionSequences;
      updatedRefs.animationSequences = animations;
    }

    if (isMasterAsset) {
      updatedRefs.masterAssetId = fullAsset.id;
      updatedRefs.masterValidationStatus = fullAsset.validationStatus || 'needs_review';
      updatedRefs.masterApprovedAt =
        fullAsset.validationStatus === 'validated'
          ? updatedRefs.masterApprovedAt || new Date().toISOString()
          : null;
      updatedRefs.masterApprovedReferenceUrl =
        fullAsset.validationStatus === 'validated' ? asset.url : null;
    }

    const updatedCanonical = {
      ...canonical,
      references: updatedRefs,
      assets: existingAssets,
    };

    const updatePayload: any = {
      canonicalAppearance: updatedCanonical,
    };

    if (asset.isMasterReference || (!character.referenceImageUrl && asset.assetType === 'main')) {
      updatePayload.referenceImageUrl = asset.url;
      updatePayload.referenceImagePrompt = asset.prompt;
    }

    const updatedCharacter = await updateCharacter(characterId, updatePayload);

    return {
      character: updatedCharacter,
      asset: fullAsset,
    };
  }

  /**
   * Points a canonical animation frame or directional view at its processed
   * transparent cutout while preserving the original source asset and identity.
   */
  public async replaceProcessedAssetUrl(
    characterId: string,
    sourceAssetId: string,
    processedUrl: string,
    processedAssetId?: string,
  ): Promise<any> {
    if (!sourceAssetId || !processedUrl) {
      throw new Error('A source asset ID and processed image URL are required.');
    }
    const character = await getCharacterById(characterId);
    if (!character) throw new Error(`Character ${characterId} not found`);

    const canonical =
      typeof character.canonicalAppearance === 'object' && character.canonicalAppearance !== null
        ? (character.canonicalAppearance as any)
        : {};
    const references = { ...(canonical.references || {}) };
    const assets: CharacterAssetRecord[] = Array.isArray(canonical.assets)
      ? [...canonical.assets]
      : [];
    const sourceAsset = assets.find((asset) => asset.id === sourceAssetId);
    if (!sourceAsset) throw new Error(`Source character asset ${sourceAssetId} was not found.`);

    let updatedSequence = false;
    const animations = { ...(references.animationSequences || {}) };
    for (const [action, directionalSequences] of Object.entries(animations) as Array<[string, any]>) {
      const nextDirectionalSequences = { ...(directionalSequences || {}) };
      for (const [direction, sequence] of Object.entries(nextDirectionalSequences) as Array<[string, any]>) {
        if (!Array.isArray(sequence?.frames)) continue;
        const nextFrames = sequence.frames.map((frame: any) => {
          if (frame?.assetId !== sourceAssetId) return frame;
          updatedSequence = true;
          return {
            ...frame,
            url: processedUrl,
            cutoutAssetId: processedAssetId || undefined,
            backgroundRemoved: true,
          };
        });
        if (nextFrames.some((frame: any, index: number) => frame !== sequence.frames[index])) {
          nextDirectionalSequences[direction] = { ...sequence, frames: nextFrames };
        }
      }
      animations[action] = nextDirectionalSequences;
    }

    if (updatedSequence) {
      references.animationSequences = animations;
    } else if (sourceAsset.isMasterReference || sourceAsset.assetType === 'main') {
      // The canonical master remains untouched for future identity-conditioned
      // generation. Only the compositor-facing cutout pointer is updated.
      references.masterCutoutUrl = processedUrl;
      references.masterCutoutAssetId = processedAssetId || null;
      references.masterCutoutSourceAssetId = sourceAssetId;
    } else if (sourceAsset.direction) {
      const direction = String(sourceAsset.direction);
      const supportedDirections = new Set([
        'front', 'front-left', 'front-right', 'left', 'right',
        'back-left', 'back-right', 'back',
      ]);
      if (supportedDirections.has(direction)) {
        references.directionalViews = {
          ...(references.directionalViews || {}),
          [direction]: processedUrl,
        };
        references.directionalViewMetadata = {
          ...(references.directionalViewMetadata || {}),
          [direction]: {
            ...(references.directionalViewMetadata?.[direction] || {}),
            assetId: sourceAssetId,
            direction,
            url: processedUrl,
            cutoutAssetId: processedAssetId || null,
            backgroundRemoved: true,
          },
        };
      } else {
        throw new Error(`Asset ${sourceAssetId} is neither an animation frame nor a supported directional view.`);
      }
    } else {
      throw new Error(`Asset ${sourceAssetId} is not linked to a character view or animation frame.`);
    }

    const updatedCharacter = await updateCharacter(characterId, {
      canonicalAppearance: {
        ...canonical,
        references,
      },
    });
    return updatedCharacter;
  }

  /**
   * Approves a complete, reviewed raster animation sequence.
   * Every stored frame must exist before the sequence can be activated.
   */
  public async approveAnimationSequence(
    characterId: string,
    action: LocomotionAction,
    direction: string = 'front',
  ): Promise<{ character: any; sequence: any }> {
    const character = await getCharacterById(characterId);
    if (!character) throw new Error(`Character ${characterId} not found`);

    const canonical =
      typeof character.canonicalAppearance === 'object' && character.canonicalAppearance !== null
        ? (character.canonicalAppearance as any)
        : {};
    const references = { ...(canonical.references || {}) };
    const animations = { ...(references.animationSequences || {}) };
    const actionSequences = { ...(animations[action] || {}) };
    const sequence = actionSequences[direction];

    if (!sequence || !Array.isArray(sequence.frames) || sequence.frames.length < 4) {
      throw new Error('A walk cycle requires at least four generated frames.');
    }
    if (sequence.frames.some((frame: any) => !frame?.url || !frame?.assetId)) {
      throw new Error('The walk cycle is incomplete. Generate every frame before approving.');
    }

    const assets: CharacterAssetRecord[] = Array.isArray(canonical.assets)
      ? [...canonical.assets]
      : [];
    const frameIds = new Set(sequence.frames.map((frame: any) => frame.assetId));
    for (const frame of sequence.frames) {
      const asset = assets.find((item) => item.id === frame.assetId);
      if (!asset || asset.assetType !== 'pose' || asset.animationAction !== action) {
        throw new Error(`Walk frame asset ${frame.assetId} is missing or has the wrong asset type.`);
      }
    }

    const approvedAt = new Date().toISOString();
    const updatedAssets = assets.map((asset) =>
      frameIds.has(asset.id)
        ? {
            ...asset,
            validationStatus: 'validated' as const,
            validationDetails: 'Walk-cycle frame reviewed and approved by the user.',
          }
        : asset,
    );
    const approvedFrames = sequence.frames.map((frame: any) => ({
      ...frame,
      validationStatus: 'validated',
      validationDetails: 'Walk-cycle frame reviewed and approved by the user.',
      approvedAt,
    }));
    const approvedSequence = {
      ...sequence,
      frames: approvedFrames,
      isComplete: true,
      validationStatus: 'validated',
      approvedAt,
    };

    actionSequences[direction] = approvedSequence;
    animations[action] = actionSequences;
    references.animationSequences = animations;

    const updatedCharacter = await updateCharacter(characterId, {
      canonicalAppearance: {
        ...canonical,
        references,
        assets: updatedAssets,
      },
    });

    return { character: updatedCharacter, sequence: approvedSequence };
  }

  /**
   * Sets or replaces the master reference image for a character.
   */
  public async setMasterReference(
    characterId: string,
    assetId: string
  ): Promise<{ character: any; masterAsset: CharacterAssetRecord }> {
    const character = await getCharacterById(characterId);
    if (!character) {
      throw new Error(`Character ${characterId} not found`);
    }

    const canonical =
      typeof character.canonicalAppearance === 'object' && character.canonicalAppearance !== null
        ? (character.canonicalAppearance as any)
        : {};

    const assets: CharacterAssetRecord[] = Array.isArray(canonical.assets)
      ? [...canonical.assets]
      : [];

    const target = assets.find((a) => a.id === assetId);
    if (!target) {
      throw new Error(`Asset ${assetId} not found on character ${characterId}`);
    }

    // Demote all other assets and mark target as master
    for (const a of assets) {
      a.isMasterReference = a.id === assetId;
    }

    const previousMainUrl = character.referenceImageUrl || canonical.references?.mainUrl || null;
    const isNewMaster =
      previousMainUrl !== target.url ||
      canonical.references?.masterAssetId !== target.id;
    if (isNewMaster) {
      target.validationStatus = 'needs_review';
      target.validationDetails = 'Selected as the canonical master. Visual identity approval is still required.';
    }

    const updatedCanonical = {
      ...canonical,
      references: {
        ...(canonical.references || {}),
        mainUrl: target.url,
        masterAssetId: target.id,
        masterValidationStatus: isNewMaster
          ? 'needs_review'
          : target.validationStatus || 'needs_review',
        masterApprovedAt: isNewMaster
          ? null
          : target.validationStatus === 'validated'
            ? canonical.references?.masterApprovedAt || new Date().toISOString()
            : null,
        masterApprovedReferenceUrl: isNewMaster
          ? null
          : canonical.references?.masterApprovedReferenceUrl || null,
      },
      assets,
    };

    const updated = await updateCharacter(characterId, {
      referenceImageUrl: target.url,
      referenceImagePrompt: target.prompt,
      canonicalAppearance: updatedCanonical,
    });

    return {
      character: updated,
      masterAsset: target,
    };
  }

  /**
   * Explicitly approves the currently selected canonical master after visual review.
   * Merely importing or selecting an image never marks it as approved.
   * Validates optional assetId and referenceUrl so a stale open review modal
   * cannot approve a newer or different image.
   */
  public async approveMasterReference(
    characterId: string,
    options?: { assetId?: string | null; referenceUrl?: string | null },
  ): Promise<{ character: any; masterAsset: CharacterAssetRecord }> {
    const character = await getCharacterById(characterId);
    if (!character) {
      throw new Error(`Character ${characterId} not found`);
    }

    const canonical =
      typeof character.canonicalAppearance === 'object' && character.canonicalAppearance !== null
        ? (character.canonicalAppearance as any)
        : {};
    const references = canonical.references || {};
    const masterUrl = character.referenceImageUrl || references.mainUrl || null;
    if (!masterUrl) {
      throw new Error('MASTER_REFERENCE_REQUIRED: Generate or upload a master image before approving it.');
    }

    if (options?.referenceUrl && options.referenceUrl !== masterUrl) {
      throw new Error(
        'STALE_MASTER_REFERENCE: The master image changed since the review modal was opened. Reload and review the current master image.',
      );
    }

    const assets: CharacterAssetRecord[] = Array.isArray(canonical.assets)
      ? [...canonical.assets]
      : [];
    let masterAsset = assets.find(
      (asset) =>
        asset.url === masterUrl &&
        (asset.isMasterReference || asset.assetType === 'main'),
    );

    const currentAssetId = masterAsset?.id || references.masterAssetId || null;
    if (options?.assetId && currentAssetId && options.assetId !== currentAssetId) {
      throw new Error(
        'STALE_MASTER_REFERENCE: The master asset ID changed since the review modal was opened. Reload and review the current master image.',
      );
    }

    if (masterAsset?.validationStatus === 'failed') {
      throw new Error('MASTER_REFERENCE_VALIDATION_FAILED: This master image failed validation. Regenerate or replace it before approval.');
    }

    if (!masterAsset) {
      masterAsset = {
        id: references.masterAssetId || `master-${characterId}`,
        characterId,
        assetType: 'main',
        prompt: character.referenceImagePrompt || 'Canonical master reference',
        provider: 'manual_upload',
        model: 'canonical',
        url: masterUrl,
        isMasterReference: true,
        validationStatus: 'needs_review',
        createdAt: character.updatedAt?.toISOString?.() || new Date().toISOString(),
      };
      assets.unshift(masterAsset);
    }

    for (const asset of assets) {
      asset.isMasterReference = asset.id === masterAsset.id;
    }
    masterAsset.validationStatus = 'validated';
    masterAsset.validationDetails =
      'User visually reviewed and approved this image as the canonical character identity.';
    const approvedAt = new Date().toISOString();

    const animationSequences: Record<string, any> = { ...(references.animationSequences || {}) };
    for (const [gait, byDirection] of Object.entries(animationSequences)) {
      if (!byDirection || typeof byDirection !== 'object') continue;
      const next: Record<string, any> = { ...byDirection };
      for (const [direction, sequence] of Object.entries(next)) {
        if (!sequence || typeof sequence !== 'object') continue;
        if (sequence.validationStatus === 'validated') continue;
        if (effectiveWalkStatus(sequence, true) !== 'validated') continue;
        next[direction] = {
          ...sequence,
          isComplete: true,
          validationStatus: 'validated',
          frames: sequence.frames.map((frame: any) =>
            frame && typeof frame === 'object' ? { ...frame, validationStatus: 'validated', approvedAt } : frame,
          ),
          approvedAt,
        };
      }
      animationSequences[gait] = next;
    }

    const updatedCanonical = {
      ...canonical,
      references: {
        ...references,
        ...(references.animationSequences ? { animationSequences } : {}),
        mainUrl: masterUrl,
        masterAssetId: masterAsset.id,
        masterValidationStatus: 'validated',
        masterApprovedAt: approvedAt,
        masterApprovedReferenceUrl: masterUrl,
      },
      assets,
    };
    const updated = await updateCharacter(characterId, {
      referenceImageUrl: masterUrl,
      canonicalAppearance: updatedCanonical,
    });

    return { character: updated, masterAsset };
  }

  /**
   * Explicitly rejects the currently selected canonical master after visual review.
   * Keeps the asset in history so the user can regenerate/replace it, while
   * clearing any approval so it cannot be synchronized to Google Flow.
   */
  public async rejectMasterReference(
    characterId: string,
    options?: { assetId?: string | null; referenceUrl?: string | null; reason?: string },
  ): Promise<{ character: any; masterAsset: CharacterAssetRecord | null }> {
    const character = await getCharacterById(characterId);
    if (!character) {
      throw new Error(`Character ${characterId} not found`);
    }

    const canonical =
      typeof character.canonicalAppearance === 'object' && character.canonicalAppearance !== null
        ? (character.canonicalAppearance as any)
        : {};
    const references = canonical.references || {};
    const masterUrl = character.referenceImageUrl || references.mainUrl || null;
    if (!masterUrl) {
      throw new Error('MASTER_REFERENCE_REQUIRED: No master image exists to reject.');
    }

    if (options?.referenceUrl && options.referenceUrl !== masterUrl) {
      throw new Error(
        'STALE_MASTER_REFERENCE: The master image changed since the review modal was opened.',
      );
    }

    const assets: CharacterAssetRecord[] = Array.isArray(canonical.assets)
      ? [...canonical.assets]
      : [];
    let masterAsset = assets.find(
      (asset) =>
        asset.url === masterUrl &&
        (asset.isMasterReference || asset.assetType === 'main'),
    );

    const currentAssetId = masterAsset?.id || references.masterAssetId || null;
    if (options?.assetId && currentAssetId && options.assetId !== currentAssetId) {
      throw new Error(
        'STALE_MASTER_REFERENCE: The master asset ID changed since the review modal was opened.',
      );
    }

    const rejectionReason =
      String(options?.reason || '').trim() ||
      'Rejected during visual review; regenerate or replace before Flow sync.';

    if (masterAsset) {
      masterAsset.validationStatus = 'rejected';
      masterAsset.validationDetails = rejectionReason;
    }

    const updatedCanonical = {
      ...canonical,
      references: {
        ...references,
        mainUrl: masterUrl,
        masterAssetId: masterAsset?.id || references.masterAssetId || null,
        masterValidationStatus: 'rejected',
        masterApprovedAt: null,
        masterApprovedReferenceUrl: null,
        masterRejectedAt: new Date().toISOString(),
        masterRejectionReason: rejectionReason,
      },
      assets,
    };

    const updated = await updateCharacter(characterId, {
      canonicalAppearance: updatedCanonical,
    });

    return { character: updated, masterAsset: masterAsset || null };
  }

  /**
   * Safely deletes an individual asset variation with protection for the master reference.
   */
  public async deleteAsset(
    characterId: string,
    assetId: string,
    force: boolean = false
  ): Promise<{ character: any; deletedAssetId: string }> {
    const character = await getCharacterById(characterId);
    if (!character) {
      throw new Error(`Character ${characterId} not found`);
    }

    const canonical =
      typeof character.canonicalAppearance === 'object' && character.canonicalAppearance !== null
        ? (character.canonicalAppearance as any)
        : {};

    const assets: CharacterAssetRecord[] = Array.isArray(canonical.assets)
      ? [...canonical.assets]
      : [];

    const target = assets.find((a) => a.id === assetId);
    if (!target) {
      throw new Error(`Asset ${assetId} not found on character ${characterId}`);
    }

    if (target.isMasterReference && !force) {
      throw new Error(
        `Asset ${assetId} is currently the master visual reference. Reassign another master reference first or set force=true.`
      );
    }

    const remaining = assets.filter((a) => a.id !== assetId);

    const existingRefs = canonical.references || {};
    const updatedDirectionalViews = { ...(existingRefs.directionalViews || {}) };
    const updatedDirectionalMeta = { ...(existingRefs.directionalViewMetadata || {}) };

    // Remove a directional pointer only when it still points to the deleted file.
    // If another asset for the same direction remains, use the newest remaining one.
    if (target.direction && updatedDirectionalViews[target.direction] === target.url) {
      const replacement = remaining.find((asset) => asset.direction === target.direction);
      if (replacement) {
        updatedDirectionalViews[target.direction] = replacement.url;
        updatedDirectionalMeta[target.direction] = {
          assetId: replacement.id,
          direction: target.direction,
          url: replacement.url,
          jobId: replacement.jobId || null,
          sourceCanonicalReferenceId: replacement.sourceCanonicalReferenceId || null,
          validationStatus: replacement.validationStatus || 'needs_review',
          validationDetails: replacement.validationDetails || null,
          updatedAt: replacement.createdAt,
        };
      } else {
        delete updatedDirectionalViews[target.direction];
        delete updatedDirectionalMeta[target.direction];
      }
    }

    const updatedRefs: Record<string, any> = {
      ...existingRefs,
      directionalViews: updatedDirectionalViews,
      directionalViewMetadata: updatedDirectionalMeta,
    };

    const updatePayload: any = {};

    // If master reference was forcefully deleted, clear referenceImageUrl & mainUrl or fallback to remaining asset
    if (target.isMasterReference) {
      const nextMaster = remaining[0];
      if (nextMaster) {
        nextMaster.isMasterReference = true;
        updatedRefs.mainUrl = nextMaster.url;
        updatePayload.referenceImageUrl = nextMaster.url;
        updatePayload.referenceImagePrompt = nextMaster.prompt;
      } else {
        delete updatedRefs.mainUrl;
        updatePayload.referenceImageUrl = null;
        updatePayload.referenceImagePrompt = null;
      }
    }

    const updatedCanonical = {
      ...canonical,
      references: updatedRefs,
      assets: remaining,
    };
    updatePayload.canonicalAppearance = updatedCanonical;

    const updated = await updateCharacter(characterId, updatePayload);

    return {
      character: updated,
      deletedAssetId: assetId,
    };
  }
}
