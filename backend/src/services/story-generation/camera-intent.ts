/**
 * Camera wording from a script ("Medium shot, Slow push in") as the editor's camera settings.
 * Movements use the labels of the editor's Camera Movement menu, which the renderer understands.
 */
export type EditorCameraMovement =
  | 'Slow zoom in'
  | 'Slow zoom out'
  | 'Pan left'
  | 'Pan right'
  | 'Tilt up'
  | 'Tilt down';

export function cameraMovementFromDirection(text?: string | null): EditorCameraMovement | undefined {
  const clean = String(text || '').toLowerCase().replace(/[-_]+/g, ' ');
  if (/\b(push(?:es)? in|zoom(?:s)? in|dolly in|moves? closer|close in)\b/.test(clean)) return 'Slow zoom in';
  if (/\b(pull(?:s)? (?:out|back)|zoom(?:s)? out|dolly out|pulls? away)\b/.test(clean)) return 'Slow zoom out';
  if (/\bpan(?:s|ning)? (?:to the )?left\b/.test(clean)) return 'Pan left';
  if (/\bpan(?:s|ning)? (?:to the )?right\b/.test(clean)) return 'Pan right';
  if (/\btilt(?:s|ing)? up\b/.test(clean)) return 'Tilt up';
  if (/\btilt(?:s|ing)? down\b/.test(clean)) return 'Tilt down';
  return undefined;
}

/** Shot size in the renderer's terms (it frames close-ups, wide and over-the-shoulder shots). */
export function shotTypeFromDirection(text?: string | null): string | undefined {
  const clean = String(text || '').toLowerCase().replace(/[-_]+/g, ' ');
  if (/\bextreme close/.test(clean)) return 'extreme_close';
  if (/\bclose ?up\b|\bclose shot\b/.test(clean)) return 'closeup';
  if (/\bover the shoulder\b/.test(clean)) return 'over_the_shoulder';
  if (/\bextreme wide\b/.test(clean)) return 'extreme_wide';
  if (/\bmedium|\bmid shot\b|\btwo shot\b/.test(clean)) return 'medium';
  if (/\bwide|\bestablishing\b|\blong shot\b/.test(clean)) return 'wide_establishing';
  return undefined;
}
