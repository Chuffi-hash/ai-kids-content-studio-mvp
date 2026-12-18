/**
 * One-time repair for अधूरी कहानी story:
 * 1. Approve मीरा and कबीर walk sequences (they're complete but needs_review)
 * 2. Fix Scene 9: remove the spurious body-turn clip from कबीर
 * 3. Fix Scene 10: correct मीरा's walk direction from right → left
 *
 * Run from backend/: node_modules/.bin/tsx src/scripts/repair-adhuri-kahani.ts
 */
import 'dotenv/config';
import { getCharacterById, updateCharacter, prisma } from '../services/database/database.service.js';

const STORY_ID = 'story-1797496240542-e643ecc1';
const MEERA_ID = 'd6996eff-bb54-4727-98f0-d7f8449856d9';
const KABIR_ID = 'b2d630a3-61af-467c-934e-1323ad20bf30';

async function approveWalks(charId: string, name: string) {
  const char = await getCharacterById(charId);
  if (!char) { console.log(`${name}: not found`); return; }

  const canonical = (char as any).canonicalAppearance || {};
  const refs = { ...(canonical.references || {}) };
  const animations: Record<string, any> = { ...(refs.animationSequences || {}) };

  for (const gait of Object.keys(animations)) {
    const byDir = animations[gait];
    if (!byDir || typeof byDir !== 'object') continue;
    for (const direction of Object.keys(byDir)) {
      const seq = byDir[direction];
      if (!seq || typeof seq !== 'object') continue;
      const frames: any[] = seq.frames || [];
      const frameCount = Number(seq.frameCount) || frames.length;
      const complete = frames.slice(0, frameCount).every((f: any) => Boolean(f?.url));
      if (!complete) {
        console.log(`  ${gait}/${direction}: incomplete, skipping`);
        continue;
      }
      if (seq.validationStatus === 'validated') {
        console.log(`  ${gait}/${direction}: already validated`);
        continue;
      }
      const approvedAt = new Date().toISOString();
      byDir[direction] = {
        ...seq,
        frames: frames.map((f: any) => ({ ...f, validationStatus: 'validated', approvedAt })),
        validationStatus: 'validated',
        isComplete: true,
        approvedAt,
      };
      console.log(`  ${gait}/${direction}: approved (${frameCount} frames)`);
    }
  }

  refs.animationSequences = animations;
  await updateCharacter(charId, { canonicalAppearance: { ...canonical, references: refs } });
  console.log(`${name}: saved`);
}

async function repairScenes() {
  const scenes: any[] = await (prisma as any).scene.findMany({
    where: { storyId: STORY_ID },
    orderBy: { order: 'asc' },
  });
  console.log(`\nFound ${scenes.length} scenes`);

  for (const scene of scenes) {
    const num = scene.number || scene.order;
    const anim: any = scene.animationData;
    if (!anim || typeof anim !== 'object') continue;

    let changed = false;

    // Scene 9: remove कबीर's turn clip
    if (num === 9 && Array.isArray(anim.animationClips)) {
      const kabirInst = (anim.characterInstances || []).find((ci: any) => ci.characterId === KABIR_ID);
      if (kabirInst) {
        const before = anim.animationClips.length;
        anim.animationClips = anim.animationClips.filter(
          (clip: any) => !(clip.instanceId === kabirInst.instanceId && clip.action === 'turn')
        );
        if (anim.animationClips.length < before) {
          console.log(`Scene 9: removed ${before - anim.animationClips.length} turn clip(s) from कबीर`);
          const hasAny = anim.animationClips.some((c: any) => c.instanceId === kabirInst.instanceId);
          if (!hasAny) {
            const dur = ((scene.endMs || 5000) - (scene.startMs || 0)) || 5000;
            anim.animationClips.push({
              clipId: `clip-${kabirInst.instanceId}-idle-repair`,
              instanceId: kabirInst.instanceId,
              action: 'idle',
              startMs: 0,
              durationMs: dur,
              loop: true,
            });
            console.log(`Scene 9: added idle clip for कबीर`);
          }
          changed = true;
        }
      }
    }

    // Scene 10: flip मीरा's walk from right → left
    if (num === 10 && Array.isArray(anim.animationClips)) {
      const meeraInst = (anim.characterInstances || []).find((ci: any) => ci.characterId === MEERA_ID);
      if (meeraInst) {
        for (const clip of anim.animationClips) {
          if (clip.instanceId === meeraInst.instanceId && clip.action === 'walk') {
            const goingRight = clip.facingDirection === 'right' ||
              (clip.motionPath && clip.motionPath.endX > clip.motionPath.startX);
            if (goingRight) {
              if (clip.motionPath) {
                const { startX, endX, startY, endY } = clip.motionPath;
                // Mirror around center point so the walk goes in the opposite X direction
                const cx = (startX + endX) / 2;
                clip.motionPath = { ...clip.motionPath, startX: cx + (cx - endX), endX: cx + (cx - startX), startY, endY };
              }
              clip.facingDirection = 'left';
              console.log(`Scene 10: flipped मीरा walk direction to left`);
              changed = true;
            } else {
              console.log(`Scene 10: मीरा walk already going left`);
            }
          }
        }
        if (meeraInst.facingDirection !== 'left') {
          meeraInst.facingDirection = 'left';
          meeraInst.flipX = false;
          changed = true;
          console.log(`Scene 10: set मीरा instance facing to left`);
        }
      }
    }

    if (changed) {
      await (prisma as any).scene.update({ where: { id: scene.id }, data: { animationData: anim } });
      console.log(`Scene ${num}: saved`);
    }
  }
}

async function main() {
  console.log('=== Approving walks ===');
  await approveWalks(MEERA_ID, 'मीरा');
  await approveWalks(KABIR_ID, 'कबीर');
  console.log('\n=== Repairing scenes ===');
  await repairScenes();
  await (prisma as any).$disconnect();
  console.log('\nDone.');
}

main().catch(e => { console.error(e); process.exit(1); });
