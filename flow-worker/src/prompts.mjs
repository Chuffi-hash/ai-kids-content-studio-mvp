export const FLOW_HOME_URL = "https://labs.google/fx/tools/flow";

export const CHARACTER_VIEW_LABELS = Object.freeze({
  front: "straight-on front view, with the face and entire body facing the camera (0 degrees)",
  "front-left": "front-left three-quarter view, with the nose and chest pointing toward the LEFT EDGE OF THE IMAGE (approximately 45 degrees)",
  "front-right": "front-right three-quarter view, with the nose and chest pointing toward the RIGHT EDGE OF THE IMAGE (approximately 45 degrees)",
  left: "left side profile (true 90-degree left-facing profile), with the nose, chest and feet pointing toward the LEFT EDGE OF THE IMAGE",
  right: "right side profile (true 90-degree right-facing profile), with the nose, chest and feet pointing toward the RIGHT EDGE OF THE IMAGE",
  "back-left": "back-left three-quarter view, showing the rear of the head and outfit turned toward the LEFT EDGE OF THE IMAGE (approximately 135 degrees)",
  "back-right": "back-right three-quarter view, showing the rear of the head and outfit turned toward the RIGHT EDGE OF THE IMAGE (approximately 135 degrees)",
  back: "direct full rear view, with the back of the head and outfit facing the camera (180 degrees)"
});

export const CHARACTER_VIEW_ORIENTATION_RULES = Object.freeze({
  front: "Camera yaw 0 degrees. Face, shoulders, chest, hips, knees and feet point straight toward the camera.",
  "front-left": "Rotate the complete character 45 degrees toward image-left. The nose and chest point diagonally to the LEFT EDGE OF THE IMAGE. Both eyes remain visible.",
  "front-right": "Rotate the complete character 45 degrees toward image-right. The nose and chest point diagonally to the RIGHT EDGE OF THE IMAGE. Both eyes remain visible.",
  left: "Rotate the complete character 90 degrees. Nose, chest and feet point directly to the LEFT EDGE OF THE IMAGE. Show a true side profile, not a three-quarter view.",
  right: "Rotate the complete character 90 degrees in the opposite direction. Nose, chest and feet point directly to the RIGHT EDGE OF THE IMAGE. This must be the opposite profile from left.",
  "back-left": "Rotate the complete character 135 degrees away from the front toward image-left. Show the back of the head and outfit with the left rear side visible. Do not show eyes, nose or mouth.",
  "back-right": "Rotate the complete character 135 degrees away from the front toward image-right. Show the back of the head and outfit with the right rear side visible. Do not show eyes, nose or mouth.",
  back: "Rotate the complete character 180 degrees. Show only the rear of the head and outfit; no face, eyes, nose or mouth."
});


export function buildCanonicalCharacterMasterPrompt({
  description = "",
  isExistingFlowCharacter = false,
} = {}) {
  const identityDescription = String(description || "").trim();
  return [
    isExistingFlowCharacter
      ? "Update the already-saved Google Flow Character using the newly approved canonical master reference image attached to this request. This is an identity refresh of the same character, not creation of a new character. The existing saved Google Flow Character is only the update target; its old displayed image, pose and camera orientation must not override the newly attached master."
      : "Create and save exactly one Google Flow Character using the attached approved canonical master image.",
    "IDENTITY SOURCE OF TRUTH: The attached approved image defines the character identity. Preserve the same species, apparent age, gender presentation, face and head shape, eyes, hair or feathers, skin/fur colours, body proportions, silhouette, outfit, clothing details, footwear, accessories and distinctive features. Do not reinterpret, modernize, beautify, de-age, humanize an animal, or redesign the subject.",
    identityDescription ? "CANONICAL CHARACTER DESCRIPTION:\n" + identityDescription : "",
    "CAMERA ORIENTATION LOCK: Generate one straight-on full-body FRONT view. Camera yaw is 0 degrees and camera pitch is 0 degrees. The face, head, shoulders, chest, hips, knees and feet all face directly toward the camera. Both eyes must be visible. The attached reference defines identity only, NOT its camera angle. Reconstruct the same character from the front even when the attached reference shows a side profile or three-quarter view. Do not copy the source image's orientation.",
    "POSE AND COMPOSITION: Natural balanced neutral standing pose, arms slightly away from the torso, both hands and both feet completely visible. Center one complete character from the top of the head to the bottom of both feet. Keep the entire silhouette inside the frame.",
    "BACKGROUND AND STYLE: Plain light-neutral studio background, clean and uncluttered, soft even lighting. Preserve the reference illustration style and line/texture treatment.",
    "STRICT EXCLUSIONS: No second character, no scenery, no props, no text, no captions, no labels, no watermark, no border, no grid, no panels, no collage and no multi-view turnaround sheet.",
    "This image is the canonical Front master (view 1 of 8). All seven directional views must be generated separately from this approved identity master."
  ].filter(Boolean).join("\n\n");
}

const ALLOWED_FLOW_HOSTS = new Set(["labs.google", "flow.google.com"]);

export function assertAllowedFlowUrl(value) {
  const parsed = new URL(value || FLOW_HOME_URL);

  if (parsed.protocol !== "https:" || !ALLOWED_FLOW_HOSTS.has(parsed.hostname)) {
    throw new Error("Only HTTPS Google Flow URLs are allowed.");
  }

  return parsed.toString();
}

export function buildCharacterViewPrompt({
  characterName,
  view,
  additionalInstructions = ""
}) {
  const name = String(characterName || "").trim();
  const label = CHARACTER_VIEW_LABELS[view];

  if (!name) {
    throw new Error("characterName is required.");
  }

  if (!label) {
    throw new Error("Unsupported character view: " + String(view));
  }

  const parts = [
    "Use the approved canonical master for the saved Google Flow character named @" + name + " as the immutable identity source. The saved character name identifies the subject; its previous image orientation must not override the requested view.",
    "Create ONE standalone, full-body character artwork in a " + label + ".",
    CHARACTER_VIEW_ORIENTATION_RULES[view],
    "Preserve the exact same character identity, face shape, eye design, colours, clothing, accessories, body proportions, silhouette, and illustration style. Change only the camera/view orientation.",
    "Show the complete character from head to feet with the entire silhouette inside the frame.",
    "Use a clean, plain, uncluttered background suitable for importing as a reusable character asset.",
    "Do not redesign the character, add extra characters, add text, add labels, add a collage, or create a multi-view turnaround sheet.",
    "This must be a genuine authored view of the character, not a horizontally flipped or rotated copy of another view."
  ];

  const extra = String(additionalInstructions || "").trim();
  if (extra) parts.push("Additional direction: " + extra);

  return parts.join("\n\n");
}
