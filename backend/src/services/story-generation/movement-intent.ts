/**
 * Reads how a character moves from a script beat ("runs toward the camera", "tiptoes
 * off to the left", "दबे पाँव बाईं ओर जाती है") or from the schema fields (gait,
 * travelDirection, startPosition, endPosition), and turns it into a motion path.
 *
 * Screen convention: x grows to the right, y grows downwards. Walking towards the camera
 * moves the character down the screen and makes it bigger; walking away moves it up and
 * makes it smaller.
 */
export type Gait = 'walk' | 'run' | 'tiptoe' | 'march';
export const GAITS: Gait[] = ['walk', 'run', 'tiptoe', 'march'];

export type TravelDirection =
  | 'front'
  | 'front-left'
  | 'front-right'
  | 'left'
  | 'right'
  | 'back-left'
  | 'back-right'
  | 'back';
export const TRAVEL_DIRECTIONS: TravelDirection[] = [
  'front', 'front-left', 'front-right', 'left', 'right', 'back-left', 'back-right', 'back',
];

export type StagePosition = 'left' | 'center' | 'right' | 'offscreen-left' | 'offscreen-right';

/** Playback speed of the walk cycle and travel per gait. */
export const GAIT_SPEED: Record<Gait, number> = { walk: 1, run: 1.7, tiptoe: 0.6, march: 0.9 };
/** Sideways distance (px in a 1280-wide frame) when the script names a direction but no positions. */
const GAIT_SIDE_DISTANCE: Record<Gait, number> = { walk: 120, run: 260, tiptoe: 90, march: 140 };

export interface MovementIntent {
  gait: Gait;
  /** Direction of travel, null when the beat names none. */
  direction: TravelDirection | null;
  depth: 'toward' | 'away' | null;
  side: 'left' | 'right' | null;
  startPosition?: StagePosition;
  endPosition?: StagePosition;
}

export interface MotionPathPlan {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  /** Size multipliers along the path: below 1 is further from the camera. */
  startScale?: number;
  endScale?: number;
  easing: 'linear' | 'easeInOut';
}

const RUN = /\b(run|runs|ran|running|race|races|raced|racing|dash|dashes|dashed|dashing|sprint|sprints|sprinted|sprinting|rush|rushes|rushed|rushing|hurry|hurries|hurried|hurrying|chase|chases|chased|chasing|zoom|zooms|zoomed)\b|दौड़|भाग(?:ता|ती|ते|ा|ी|े|कर|ो)/iu;
const TIPTOE = /\b(tiptoe|tiptoes|tiptoed|tiptoeing|tip-toe|sneak|sneaks|sneaked|snuck|sneaking|creep|creeps|crept|creeping|tread softly|quietly walks?)\b|पंजों के बल|दबे (?:पाँव|पांव)|चुपके से/iu;
const MARCH = /\b(march|marches|marched|marching|parade|parades|paraded|parading|stomp|stomps|stomped|stomping)\b|कदमताल|मार्च/iu;
const TOWARD = /\b(towards? (?:the )?(?:camera|viewer|audience|us|screen|foreground)|comes? (?:closer|forward|nearer)|coming (?:closer|forward)|approach(?:es|ed|ing)? (?:the )?(?:camera|viewer)|walks? forward|steps? forward|to the foreground)\b|(?:कैमरे|दर्शकों) की (?:ओर|तरफ़?)|पास आ|आगे आ/iu;
/** Always away from the camera. */
const AWAY = /\b(away from (?:the )?(?:camera|viewer|us)|into the (?:distance|background|horizon)|towards? the (?:horizon|background|distance)|heads? off into|disappears? into|deeper into)\b|पीछे की (?:ओर|तरफ़?) (?:जा|चल)/iu;
/** "runs away": away from the camera unless the beat also names a side (then it leaves sideways). */
const AWAY_LEAVING = /\b(walks? away|walked away|runs? away|ran away|goes? away|went away|moves? away)\b|दूर (?:जा|चल|भाग)/iu;
const LEFT = /\b(left|leftward|leftwards|to the left|west)\b|बाएं|बाईं|बायीं|बाँए/iu;
const RIGHT = /\b(right|rightward|rightwards|to the right|east)\b|दाएं|दाईं|दायीं|दाँए/iu;

const POSITION = '(offscreen-left|offscreen-right|off-screen left|off-screen right|left|center|centre|middle|right)';
const FROM_TO = new RegExp(`from (?:the )?${POSITION}[^;,.]*?\\bto (?:the )?${POSITION}`, 'i');

function normalizePosition(raw?: string | null): StagePosition | undefined {
  const value = String(raw || '').trim().toLowerCase().replace(/\s+/g, '-');
  if (value === 'centre' || value === 'middle') return 'center';
  if (value === 'off-screen-left') return 'offscreen-left';
  if (value === 'off-screen-right') return 'offscreen-right';
  return (['left', 'center', 'right', 'offscreen-left', 'offscreen-right'] as string[]).includes(value)
    ? (value as StagePosition)
    : undefined;
}

export function normalizeGait(raw?: string | null): Gait | undefined {
  const value = String(raw || '').trim().toLowerCase();
  return (GAITS as string[]).includes(value) ? (value as Gait) : undefined;
}

export function normalizeTravelDirection(raw?: string | null): TravelDirection | undefined {
  const value = String(raw || '').trim().toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/^toward(?:s)?-(?:the-)?camera$/, 'front')
    .replace(/^away(?:-from-(?:the-)?camera)?$/, 'back');
  return (TRAVEL_DIRECTIONS as string[]).includes(value) ? (value as TravelDirection) : undefined;
}

export function detectGait(text: string): Gait {
  // Explicit "gait run" from structured scripts wins over wording.
  const explicit = /\bgait (walk|run|tiptoe|march)\b/i.exec(text);
  if (explicit) return explicit[1].toLowerCase() as Gait;
  if (TIPTOE.test(text)) return 'tiptoe';
  if (MARCH.test(text)) return 'march';
  if (RUN.test(text)) return 'run';
  return 'walk';
}

function combine(depth: MovementIntent['depth'], side: MovementIntent['side']): TravelDirection | null {
  if (depth && side) return `${depth === 'toward' ? 'front' : 'back'}-${side}` as TravelDirection;
  if (depth) return depth === 'toward' ? 'front' : 'back';
  return side;
}

/** Splits a direction into its depth and side parts. */
export function partsOf(direction: TravelDirection): Pick<MovementIntent, 'depth' | 'side'> {
  return {
    depth: direction.startsWith('front') ? 'toward' : direction.startsWith('back') ? 'away' : null,
    side: direction.endsWith('left') ? 'left' : direction.endsWith('right') ? 'right' : null,
  };
}

const POSITION_ORDER: Record<StagePosition, number> = {
  'offscreen-left': 0, left: 1, center: 2, right: 3, 'offscreen-right': 4,
};

export function interpretMovement(
  text: string,
  explicit: {
    gait?: string | null;
    travelDirection?: string | null;
    startPosition?: string | null;
    endPosition?: string | null;
  } = {},
): MovementIntent {
  const source = String(text || '');
  const gait = normalizeGait(explicit.gait) || detectGait(source);

  const fromTo = FROM_TO.exec(source);
  const startPosition = normalizePosition(explicit.startPosition) || normalizePosition(fromTo?.[1]);
  const endPosition = normalizePosition(explicit.endPosition) || normalizePosition(fromTo?.[2]);

  const explicitDirection =
    normalizeTravelDirection(explicit.travelDirection) ||
    normalizeTravelDirection(/\btravel ([a-z-]+)/i.exec(source)?.[1]);
  if (explicitDirection) {
    return { gait, direction: explicitDirection, ...partsOf(explicitDirection), startPosition, endPosition };
  }

  // Positions decide the side when both are given ("from left to center" walks right).
  let side: MovementIntent['side'] = null;
  if (startPosition && endPosition && startPosition !== endPosition) {
    side = POSITION_ORDER[endPosition] > POSITION_ORDER[startPosition] ? 'right' : 'left';
  } else {
    // "facing right" describes the pose, not the travel: ignore it when reading the side.
    const travelText = source.replace(/\bfacing\s+\w+(?:-\w+)?/gi, ' ');
    const leftAt = travelText.search(LEFT);
    const rightAt = travelText.search(RIGHT);
    if (leftAt >= 0 && (rightAt < 0 || leftAt < rightAt)) side = 'left';
    else if (rightAt >= 0) side = 'right';
  }
  const depth: MovementIntent['depth'] = TOWARD.test(source)
    ? 'toward'
    : AWAY.test(source) || (!side && AWAY_LEAVING.test(source))
      ? 'away'
      : null;
  return { gait, direction: combine(depth, side), depth, side, startPosition, endPosition };
}

/** Depth travel moves the character this share of the frame height up or down the screen. */
const DEPTH_TRAVEL_SHARE = 0.12;
/** Size at the far end of a depth walk. */
const FAR_SCALE = 0.78;

/**
 * A motion path that ends where the character stands in the scene (instance x/y) for
 * sideways and towards-camera walks, and starts there for walks away from the camera.
 */
export function motionPathForMovement(
  intent: MovementIntent,
  at: { x: number; y: number },
  viewport: { width: number; height: number } = { width: 1280, height: 720 },
): MotionPathPlan {
  const positionX = (position?: StagePosition) => {
    if (!position) return undefined;
    const share = { 'offscreen-left': -0.12, left: 0.22, center: 0.5, right: 0.78, 'offscreen-right': 1.12 }[position];
    return Math.round(viewport.width * share);
  };
  const sideStep = Math.round(GAIT_SIDE_DISTANCE[intent.gait] * (viewport.width / 1280));
  const depthStep = Math.round(viewport.height * DEPTH_TRAVEL_SHARE);

  let startX = positionX(intent.startPosition);
  let endX = positionX(intent.endPosition);
  if (startX === undefined && endX === undefined) {
    const sign = intent.side === 'left' ? -1 : intent.side === 'right' ? 1 : 0;
    // No side and no depth: keep the old behaviour (a short walk in from the left).
    const step = sign !== 0 ? sign * sideStep : intent.depth ? 0 : sideStep;
    if (intent.depth === 'away') {
      startX = at.x;
      endX = at.x + step;
    } else {
      startX = at.x - step;
      endX = at.x;
    }
  } else {
    startX = startX ?? at.x;
    endX = endX ?? at.x;
  }

  let startY = at.y;
  let endY = at.y;
  let startScale: number | undefined;
  let endScale: number | undefined;
  if (intent.depth === 'toward') {
    startY = at.y - depthStep;
    startScale = FAR_SCALE;
    endScale = 1;
  } else if (intent.depth === 'away') {
    endY = at.y - depthStep;
    startScale = 1;
    endScale = FAR_SCALE;
  }
  return {
    startX,
    startY,
    endX,
    endY,
    ...(startScale !== undefined ? { startScale, endScale } : {}),
    easing: intent.gait === 'run' ? 'linear' : 'easeInOut',
  };
}

/** Direction of travel on screen (same rule as the renderers' walkFacingForTravel). */
export function travelDirectionForPath(dx: number, dy: number): TravelDirection | null {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (ax < 1 && ay < 1) return null;
  const ratio = Math.tan(Math.PI / 8);
  const side = dx < 0 ? 'left' : 'right';
  if (ay <= ax * ratio) return side;
  if (ax <= ay * ratio) return dy > 0 ? 'front' : 'back';
  return `${dy > 0 ? 'front' : 'back'}-${side}` as TravelDirection;
}

export interface LocomotionNeed {
  characterId: string;
  gait: Gait;
  direction: TravelDirection;
  scenes: Array<{ sceneId: string; number: number; title: string }>;
}

/**
 * Which walk/run/tiptoe/march cycles, in which directions, the story's scenes use for
 * each character: the list the Flow page offers to generate.
 */
export function analyzeLocomotionNeeds(
  scenes: Array<{ sceneId: string; number: number; title?: string | null; animationData?: any }>,
): LocomotionNeed[] {
  const needs = new Map<string, LocomotionNeed>();
  for (const scene of scenes) {
    const data = scene.animationData || {};
    const instances: any[] = Array.isArray(data.characterInstances) ? data.characterInstances : [];
    const clips: any[] = Array.isArray(data.animationClips) ? data.animationClips : [];
    for (const clip of clips) {
      if (clip?.action !== 'walk') continue;
      const instance = instances.find((item) => item?.instanceId === clip.instanceId);
      if (!instance?.characterId) continue;
      const path = clip.motionPath;
      const direction =
        normalizeTravelDirection(clip.facingDirection) ||
        (path ? travelDirectionForPath(path.endX - path.startX, path.endY - path.startY) : null) ||
        normalizeTravelDirection(instance.facingDirection) ||
        'front';
      const gait = normalizeGait(clip.gait) || 'walk';
      const key = `${instance.characterId}|${gait}|${direction}`;
      const need: LocomotionNeed = needs.get(key) || { characterId: instance.characterId, gait, direction, scenes: [] };
      if (!need.scenes.some((item) => item.sceneId === scene.sceneId)) {
        need.scenes.push({ sceneId: scene.sceneId, number: scene.number, title: scene.title || `Scene ${scene.number}` });
      }
      needs.set(key, need);
    }
  }
  return [...needs.values()].sort((a, b) =>
    (a.scenes[0]?.number ?? 0) - (b.scenes[0]?.number ?? 0) || a.direction.localeCompare(b.direction));
}

/**
 * Everything a walk clip needs from one script beat: path (with depth scale), facing, gait,
 * playback speed and a duration that fits `baseDurationMs` (running is quicker, tiptoe slower).
 */
export function planWalkClip(
  text: string,
  at: { x: number; y: number },
  viewport: { width: number; height: number },
  baseDurationMs: number,
  maxDurationMs: number,
  /** Fallback facing to use when the text names no travel direction. */
  defaultFacing?: TravelDirection | null,
): {
  motionPath: MotionPathPlan;
  facingDirection: TravelDirection;
  gait: Gait;
  speedMultiplier: number;
  durationMs: number;
} {
  const movement = interpretMovement(text);
  // When the script says nothing about direction, honour the character's current facing.
  if (!movement.direction && defaultFacing) {
    movement.direction = defaultFacing;
    const parts = partsOf(defaultFacing);
    movement.depth = parts.depth;
    movement.side = parts.side;
  }
  const motionPath = motionPathForMovement(movement, at, viewport);
  return {
    motionPath,
    facingDirection:
      movement.direction ||
      travelDirectionForPath(motionPath.endX - motionPath.startX, motionPath.endY - motionPath.startY) ||
      'right',
    gait: movement.gait,
    speedMultiplier: GAIT_SPEED[movement.gait],
    durationMs: Math.min(maxDurationMs, Math.max(600, Math.round(baseDurationMs / Math.sqrt(GAIT_SPEED[movement.gait])))),
  };
}

export function viewportForAspectRatio(aspectRatio?: string | null): { width: number; height: number } {
  if (aspectRatio === '9:16') return { width: 720, height: 1280 };
  if (aspectRatio === '1:1') return { width: 1080, height: 1080 };
  if (aspectRatio === '4:5') return { width: 1080, height: 1350 };
  return { width: 1280, height: 720 };
}

/**
 * The stance a beat asks for ("Sits on the branch - facing front-left"), as an 8-way facing.
 * Schema scripts write their facingDirection this way.
 */
export function facingFromText(text?: string | null): TravelDirection | undefined {
  const match = /\bfacing\s+(front-left|front-right|back-left|back-right|front|back|left|right|toward(?:s)?\s+the\s+camera|away)\b/i
    .exec(String(text || ''));
  return match ? normalizeTravelDirection(match[1]) : undefined;
}

export type GestureAction = 'jump' | 'wave' | 'point';

/** How long one gesture lasts. A jump is a single hop: stretching it over a scene makes it float. */
export const GESTURE_MS: Record<GestureAction, number> = { jump: 900, wave: 2400, point: 1800 };

const REPEATED_JUMP = /\b(twice|again|repeatedly|with joy|joyfully|happily|excitedly|up and down|hops?|bounces?)\b|(?:खुशी|उछल|कूद-कूद)/iu;

export interface GestureClipPlan {
  action: GestureAction | 'idle';
  startMs: number;
  durationMs: number;
  loop: boolean;
}

/**
 * Clips for a gesture beat at its natural length: one hop (two for joy) and then idle when it is
 * the character's last beat, or a wave/point (which loops, holding to the scene's end when last).
 */
export function planGestureClips(
  action: GestureAction,
  text: string,
  startMs: number,
  availableMs: number,
  restOfScene: boolean,
): GestureClipPlan[] {
  const plans: GestureClipPlan[] = [];
  let cursor = startMs;
  const end = startMs + Math.max(0, availableMs);
  if (action === 'jump') {
    const hops = REPEATED_JUMP.test(text) ? 2 : 1;
    for (let hop = 0; hop < hops && end - cursor >= 500; hop++) {
      const durationMs = Math.min(GESTURE_MS.jump, end - cursor);
      plans.push({ action, startMs: cursor, durationMs, loop: false });
      cursor += durationMs + 120;
    }
  } else if (end - cursor >= 500) {
    // Waving and pointing oscillate with time, so a looping clip keeps its natural speed;
    // as the last beat it holds as a looping end pose for the rest of the scene.
    const durationMs = restOfScene ? end - cursor : Math.min(GESTURE_MS[action], end - cursor);
    plans.push({ action, startMs: cursor, durationMs, loop: true });
    cursor += durationMs + 100;
  }
  if (plans.length === 0) plans.push({ action, startMs, durationMs: Math.max(100, availableMs), loop: false });
  if (restOfScene && end - cursor > 300) {
    plans.push({ action: 'idle', startMs: cursor, durationMs: end - cursor, loop: true });
  }
  return plans;
}
