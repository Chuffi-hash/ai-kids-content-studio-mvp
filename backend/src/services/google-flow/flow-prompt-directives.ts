import type { CharacterFacingDirection } from '../character-studio/character-studio.types.js';

/**
 * Prompt building blocks shared by the character and background prompts sent to Google
 * Flow (and Gemini). They make generated assets consistent with each other and usable by
 * the animation engine:
 *
 * - every character image (master, directional views, walk-cycle frames) uses the same
 *   framing, so a character keeps the same size, head height and foot line in every view;
 * - walk cycles are drawn for the direction the character actually travels, with the leg
 *   movement that direction shows, instead of reusing one side view;
 * - backgrounds leave the ground, horizon and space the scene's characters need.
 */

/**
 * Same framing for every character image. The editor draws each image in the same box,
 * so a view framed differently makes the character jump in size and puts the mouth and
 * feet in the wrong place.
 */
export const CHARACTER_FRAMING_LOCK =
  // Short on purpose: Flow prompts must stay under ~1600 characters.
  'FRAMING LOCK: ~80% of image height, feet on one ground line, same scale in every view and frame.';

export type WalkGait = 'walk' | 'run' | 'tiptoe' | 'march';

export const SUPPORTED_GAITS: WalkGait[] = ['walk', 'run', 'tiptoe', 'march'];

interface DirectionMotion {
  label: string;
  /** Where the body faces and travels in the image. */
  travel: string;
  /** How a stride reads from this camera angle. */
  stride: string;
  faceVisible: boolean;
}

/** Perspective-specific walking for each facing direction (camera stays fixed at eye level). */
export const WALK_DIRECTION_MOTION: Record<CharacterFacingDirection, DirectionMotion> = {
  front: {
    label: 'walking toward the camera',
    travel: 'The character faces the camera and walks straight toward the viewer.',
    stride: 'Seen from the front: the stepping foot comes forward toward the viewer and reads slightly lower and larger; the stride shows as knee bend and foot lift, not as a sideways leg swing. Feet stay about hip-width apart, the body shifts its weight from side to side and bobs gently.',
    faceVisible: true,
  },
  back: {
    label: 'walking away from the camera',
    travel: 'The character is seen from directly behind, walking straight away from the viewer.',
    stride: 'Seen from behind: the rear foot lifts its heel so the sole shows, the front foot moves away into the scene and reads slightly higher and smaller; arms swing beside the body; the weight shifts from side to side. No face, eyes, nose or mouth are visible.',
    faceVisible: false,
  },
  left: {
    label: 'walking toward image-left in true side profile',
    travel: 'True 90-degree side profile; the nose, chest and toes point at the LEFT EDGE of the image and the character travels toward image-left.',
    stride: 'Classic side-view stride: the full leg and arm swing is visible, the near leg and arm overlap the far ones, the far limbs sit slightly behind. Only the near eye is visible.',
    faceVisible: true,
  },
  right: {
    label: 'walking toward image-right in true side profile',
    travel: 'True 90-degree side profile; the nose, chest and toes point at the RIGHT EDGE of the image and the character travels toward image-right.',
    stride: 'Classic side-view stride: the full leg and arm swing is visible, the near leg and arm overlap the far ones, the far limbs sit slightly behind. Only the near eye is visible. Draw this side properly; never mirror the left profile.',
    faceVisible: true,
  },
  'front-left': {
    label: 'walking diagonally toward the camera and image-left',
    travel: 'Three-quarter front view at about 45 degrees: the body faces and travels diagonally toward the viewer and the LEFT edge of the image. Both eyes are visible.',
    stride: 'Diagonal stride: legs swing along the 45-degree travel line, the leading foot lands slightly lower and toward image-left, the near leg reads larger than the far leg.',
    faceVisible: true,
  },
  'front-right': {
    label: 'walking diagonally toward the camera and image-right',
    travel: 'Three-quarter front view at about 45 degrees: the body faces and travels diagonally toward the viewer and the RIGHT edge of the image. Both eyes are visible.',
    stride: 'Diagonal stride: legs swing along the 45-degree travel line, the leading foot lands slightly lower and toward image-right, the near leg reads larger than the far leg.',
    faceVisible: true,
  },
  'back-left': {
    label: 'walking diagonally away from the camera toward image-left',
    travel: 'Three-quarter back view at about 135 degrees: the character turns away from the viewer and travels diagonally into the scene toward the LEFT edge of the image. The back of the head shows; no eyes, nose or mouth.',
    stride: 'Diagonal stride away from the viewer: the leading foot moves into the scene slightly higher and toward image-left, the rear heel lifts, the near leg reads larger than the far leg.',
    faceVisible: false,
  },
  'back-right': {
    label: 'walking diagonally away from the camera toward image-right',
    travel: 'Three-quarter back view at about 135 degrees: the character turns away from the viewer and travels diagonally into the scene toward the RIGHT edge of the image. The back of the head shows; no eyes, nose or mouth.',
    stride: 'Diagonal stride away from the viewer: the leading foot moves into the scene slightly higher and toward image-right, the rear heel lifts, the near leg reads larger than the far leg.',
    faceVisible: false,
  },
};

/** Key poses of one full cycle (both steps); each gait describes its own timing feel. */
const GAIT_PHASES: Record<WalkGait, { name: string; feel: string; phases: string[] }> = {
  walk: {
    name: 'walk cycle',
    feel: 'relaxed natural walk, one foot always on the ground, arms swing opposite to the legs',
    phases: [
      'Contact (left foot leads): the left heel touches the ground in front, the right leg trails behind with the toes on the ground, the right arm swings forward.',
      'Down (left): the weight drops onto the bent left leg, the body is at its lowest point, the right foot lifts off.',
      'Passing (left supports): the left leg straightens under the hips, the right leg passes beside it with the knee bent and foot lifted, the body is at its highest point, arms pass the hips.',
      'Contact (right foot leads): the right heel touches the ground in front, the left leg trails behind with the toes on the ground, the left arm swings forward.',
      'Down (right): the weight drops onto the bent right leg, the body is at its lowest point, the left foot lifts off.',
      'Passing (right supports): the right leg straightens under the hips, the left leg passes beside it with the knee bent and foot lifted, the body is at its highest point, arms pass the hips.',
    ],
  },
  run: {
    name: 'run cycle',
    feel: 'energetic run with a forward lean, bent elbows and a short moment where both feet leave the ground',
    phases: [
      'Contact (left): the left foot lands under the body with a bent knee, the right leg is behind, arms pump with bent elbows.',
      'Push off (left): the left leg drives the body forward and up, the right knee swings forward and high.',
      'Flight: both feet are off the ground, legs split front and back, the body leans forward.',
      'Contact (right): the right foot lands under the body with a bent knee, the left leg is behind, arms pump with bent elbows.',
      'Push off (right): the right leg drives the body forward and up, the left knee swings forward and high.',
      'Flight: both feet are off the ground, legs split the other way, the body leans forward.',
    ],
  },
  tiptoe: {
    name: 'tiptoe sneak cycle',
    feel: 'careful quiet tiptoe walk on the balls of the feet, knees bent, arms held up and slightly out for balance',
    phases: [
      'Reach (left): the left foot reaches forward on its toes, the right foot stays planted on its toes, the body is low and careful.',
      'Settle (left): the weight moves gently onto the left toes, the knees stay bent.',
      'Lift (right): the right foot lifts high and slowly with a bent knee, the body balances on the left toes.',
      'Reach (right): the right foot reaches forward on its toes, the left foot stays planted on its toes, the body is low and careful.',
      'Settle (right): the weight moves gently onto the right toes, the knees stay bent.',
      'Lift (left): the left foot lifts high and slowly with a bent knee, the body balances on the right toes.',
    ],
  },
  march: {
    name: 'march cycle',
    feel: 'proud upright march, high knee lift, straight back, arms swinging strongly',
    phases: [
      'Left knee high: the left knee lifts to hip height, the right leg is straight, the right arm swings forward strongly.',
      'Left step down: the left foot comes down flat in front, the body stays upright.',
      'Change (left supports): the weight is on the left leg, the right foot starts to lift.',
      'Right knee high: the right knee lifts to hip height, the left leg is straight, the left arm swings forward strongly.',
      'Right step down: the right foot comes down flat in front, the body stays upright.',
      'Change (right supports): the weight is on the right leg, the left foot starts to lift.',
    ],
  },
};

export function normalizeGait(raw?: string | null): WalkGait {
  const value = String(raw || '').trim().toLowerCase();
  return (SUPPORTED_GAITS as string[]).includes(value) ? (value as WalkGait) : 'walk';
}

/**
 * Prompt parts for one key pose of a walk (or other gait) cycle seen from `direction`.
 * `variation` describes the pose; `promptOverride` carries the cycle rules. Identity,
 * style, framing and background rules come from the character prompt builder it feeds.
 * Six frames is the supported count; other counts sample the six key poses evenly.
 */
export function buildWalkCycleFramePrompt(options: {
  direction: CharacterFacingDirection;
  frameIndex: number;
  frameCount: number;
  gait?: WalkGait;
  /** Free-form additions (props carried, mood, style notes). Never replace identity or direction. */
  extraDirectives?: string[];
}): { variation: string; promptOverride: string } {
  const gait = GAIT_PHASES[options.gait || 'walk'];
  const motion = WALK_DIRECTION_MOTION[options.direction];
  const count = Math.max(1, options.frameCount);
  const phaseIndex = Math.min(gait.phases.length - 1, Math.floor((options.frameIndex / count) * gait.phases.length));
  const phase = gait.phases[phaseIndex];

  const variation = `A single full-body ${gait.name} key pose, frame ${options.frameIndex + 1} of ${count}, ${motion.label}. ${phase}`;
  const extras = (options.extraDirectives || []).map((item) => String(item || '').trim()).filter(Boolean);
  const promptOverride = [
    `Create exactly one full-body animation key pose of the existing canonical character: frame ${options.frameIndex + 1} of a ${count}-frame seamless ${gait.name} (${gait.feel}), not a character sheet or collage.`,
    `DIRECTION (same in every frame of this cycle): ${motion.travel}`,
    `PERSPECTIVE: ${motion.stride}`,
    `THIS FRAME: ${phase}`,
    'Draw the pose for this camera angle. Do not mirror, flip or rotate an image of another direction, and do not turn the character between frames.',
    'Keep the camera, lens, camera height, distance, character scale and ground line identical across all frames, so the frames play back without jumping.',
    'Show both legs, both feet and both arms completely, with natural foot contact on the ground line: no floating, sliding, duplicated limbs or extra joints. Shift the body weight naturally over the supporting foot.',
    motion.faceVisible
      ? 'Keep the face, expression and eyes consistent with the canonical character.'
      : 'The face is hidden in this view: show the back of the head and hair only.',
    'Change only the leg, foot, arm and small torso pose required by this key pose.',
    extras.length ? `ADDITIONAL DIRECTION (must not change identity, direction or framing): ${extras.join('; ')}.` : '',
  ].filter(Boolean).join(' ');

  return { variation, promptOverride };
}

// ---------------------------------------------------------------------------
// Backgrounds
// ---------------------------------------------------------------------------

interface StagingClip {
  instanceId?: string;
  action?: string;
  motionMode?: string;
  motionPath?: { startX: number; startY: number; endX: number; endY: number };
  startX?: number;
  endX?: number;
  startY?: number;
  endY?: number;
}

export interface SceneStagingNeeds {
  characterCount: number;
  /** Characters cross the frame sideways. */
  horizontalTravel: boolean;
  /** Characters walk toward or away from the camera (or diagonally into the scene). */
  depthTravel: boolean;
  facingAwayOrTowardCamera: boolean;
}

/**
 * What the background must leave room for, read from the scene's animation: how many
 * characters stand in it and whether they walk across the frame or toward/away from the
 * camera.
 */
export function analyzeSceneStaging(animationData: Record<string, any> | null | undefined): SceneStagingNeeds {
  const instances: any[] = Array.isArray(animationData?.characterInstances) ? animationData!.characterInstances : [];
  const clips: StagingClip[] = Array.isArray(animationData?.animationClips) ? animationData!.animationClips : [];
  let horizontalTravel = false;
  let depthTravel = false;
  for (const clip of clips) {
    if (clip.action !== 'walk' && clip.action !== 'run') continue;
    const path = clip.motionPath;
    const dx = path ? path.endX - path.startX : (Number(clip.endX) || 0) - (Number(clip.startX) || 0);
    const dy = path ? path.endY - path.startY : (Number(clip.endY) || 0) - (Number(clip.startY) || 0);
    if (Math.abs(dx) >= 40) horizontalTravel = true;
    if (Math.abs(dy) >= 25) depthTravel = true;
    if (!path && Math.abs(dx) < 40 && Math.abs(dy) < 25) horizontalTravel = true;
  }
  const facingAwayOrTowardCamera = instances.some((instance) =>
    /^(?:back|back-left|back-right|front-left|front-right)$/.test(String(instance?.facingDirection || '')));
  if (facingAwayOrTowardCamera && clips.some((clip) => clip.action === 'walk')) depthTravel = true;
  return {
    characterCount: instances.length,
    horizontalTravel,
    depthTravel,
    facingAwayOrTowardCamera,
  };
}

/**
 * Background directions that make the plate usable for animated characters: an eye-level
 * camera and horizon that match the character art, a walkable ground where they walk, and
 * space for everyone in the scene.
 */
export function buildBackgroundStagingDirectives(
  staging: SceneStagingNeeds,
  options: { isPortrait: boolean },
): string[] {
  const directives: string[] = [
    'CAMERA & PERSPECTIVE: eye-level camera at a child\'s standing eye height with a straight, level horizon (no Dutch tilt, no top-down or worm\'s-eye view), so separately drawn full-body characters stand naturally on the ground. Keep one consistent vanishing point.',
    options.isPortrait
      ? 'GROUND: a clear, flat, walkable ground area across the lower third of the frame where characters\' feet will stand, in sharp focus and lit like the rest of the scene.'
      : 'GROUND: a clear, flat, walkable ground area across the lower third of the frame, wide enough for characters to stand side by side, in sharp focus and lit like the rest of the scene.',
  ];
  if (staging.horizontalTravel) {
    directives.push('MOVEMENT SPACE: characters walk across the frame, so keep an unobstructed path running from the left edge to the right edge at foot level, with no foreground objects blocking it.');
  }
  if (staging.depthTravel) {
    directives.push('DEPTH PATH: characters walk toward and away from the camera, so include a path or open ground that recedes from the foreground into the middle distance with clear, consistent perspective, getting narrower with distance, without obstacles along it.');
  }
  if (staging.characterCount >= 3) {
    directives.push(`STAGING SPACE: leave enough open ground in the middle of the frame for ${staging.characterCount} characters standing together.`);
  } else if (staging.characterCount > 0) {
    directives.push('STAGING SPACE: leave the central foreground and middle ground open for the characters.');
  }
  directives.push('Keep large dark or very busy areas away from the centre so characters stay readable against the background.');
  return directives;
}

/** Continuity across scenes that share a location: same landmarks, horizon and light. */
export function buildLocationContinuityDirective(location: string | undefined, otherSceneTitles: string[]): string {
  const where = String(location || '').trim();
  if (!where || otherSceneTitles.length === 0) return '';
  const list = otherSceneTitles.slice(0, 4).join('; ');
  return `CONTINUITY: ${where} also appears in other scenes of this story (${list}). Keep the same layout, landmarks, colours, horizon height and art style so the scenes cut together as one place; change only what this scene needs (time of day, weather, lighting).`;
}

/** Extra creative directions appended to a prompt, cleaned and labelled so they never override the locks. */
export function formatExtraDirectives(extra?: string[] | string | null): string {
  const items = (Array.isArray(extra) ? extra : extra ? [extra] : [])
    .map((item) => String(item || '').replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  if (items.length === 0) return '';
  return `ADDITIONAL DIRECTION (adds detail; never changes the rules above): ${items.join('; ')}.`;
}
