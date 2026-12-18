import express, { Router, type RequestHandler } from "express";
import { z } from "zod";
import {
  OverlayError,
  createOverlayFolder,
  deleteOverlayAsset,
  deleteOverlayFolder,
  duplicateOverlayAsset,
  getOverlayAsset,
  importOverlay,
  linkOverlayToStory,
  listOverlayAssets,
  listOverlayFolders,
  reprocessOverlay,
  restoreOverlayAsset,
  seedDefaultOverlayFolders,
  unlinkOverlayFromStory,
  updateOverlayAsset,
  updateOverlayFolder,
} from "../services/overlays/overlay-asset.service.js";
import {
  generateOverlayPrompt,
  getAvailableOverlayPromptProviders,
} from "../services/overlays/overlay-prompt.service.js";
import {
  cancelOverlayFlowJob,
  getOverlayFlowConfig,
  getOverlayFlowJob,
  importFromFlowWorker,
  regenerateOverlayFromAsset,
  startOverlayFlowGeneration,
  updateOverlayFlowConfig,
} from "../services/overlays/overlay-flow.service.js";
import { GeminiImageProvider } from "../services/image-generation/providers/gemini-image.provider.js";
import { suggestOverlaysForScene } from "../services/overlays/overlay-director.service.js";

export const overlayRouter = Router();

const shortText = z.string().trim().max(120);
const folderName = z.string().trim().min(1).max(64);

const metadataSchema = z.object({
  name: shortText.min(1).optional(),
  description: z.string().max(2000).nullable().optional(),
  category: shortText.nullable().optional(),
  subcategory: shortText.nullable().optional(),
  tags: z.array(z.string().max(40)).max(30).optional(),
  folderId: z.string().nullable().optional(),
  loop: z.boolean().optional(),
  animationType: shortText.nullable().optional(),
  anchorPoint: z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) }).optional(),
  defaultTransform: z
    .object({ scale: z.number().min(0.01).max(20), rotation: z.number().min(-3600).max(3600), opacity: z.number().min(0).max(1) })
    .optional(),
});

const processingSchema = z
  .object({
    background: z.enum(["auto", "color", "glow", "keep"]),
    color: z.string().regex(/^#[0-9a-f]{6}$/i, "The background colour must look like #00FF00").optional(),
    tolerance: z.number().min(0).max(100).optional(),
    softness: z.number().min(0).max(100).optional(),
  })
  .refine((value) => value.background !== "color" || value.color, "Choose the background colour to remove");

const importSchema = metadataSchema.extend({
  storyId: z.string().optional(),
  sourceAssetId: z.string().optional(),
  processing: processingSchema.optional(),
});

const listSchema = z.object({
  q: z.string().trim().max(120).optional(),
  folderId: z.string().optional(),
  storyId: z.string().optional(),
  status: z.string().optional(),
  format: z.string().optional(),
  category: z.string().optional(),
  hasTransparency: z.enum(["true", "false"]).optional(),
  archived: z.enum(["true", "false"]).optional(),
});

const handle = (run: RequestHandler<Record<string, string>>): RequestHandler<Record<string, string>> => async (req, res, next) => {
  try {
    await run(req, res, next);
  } catch (error: any) {
    if (error instanceof z.ZodError) return void res.status(400).json({ message: error.issues[0]?.message || "Invalid request" });
    if (error instanceof OverlayError) return void res.status(error.status).json({ message: error.message });
    console.error("[Overlays] Request failed:", error);
    res.status(500).json({ message: "The overlay request failed" });
  }
};

overlayRouter.get("/folders", handle(async (_req, res) => {
  res.json({ folders: await listOverlayFolders() });
}));

overlayRouter.post("/folders/seed-defaults", handle(async (_req, res) => {
  res.json({ folders: await seedDefaultOverlayFolders() });
}));

overlayRouter.post("/folders", handle(async (req, res) => {
  const body = z.object({ name: folderName, parentId: z.string().nullable().optional() }).parse(req.body);
  res.status(201).json(await createOverlayFolder(body.name, body.parentId ?? null));
}));

overlayRouter.patch("/folders/:folderId", handle(async (req, res) => {
  const body = z.object({ name: folderName.optional(), parentId: z.string().nullable().optional() }).parse(req.body);
  res.json(await updateOverlayFolder(req.params.folderId, body));
}));

overlayRouter.delete("/folders/:folderId", handle(async (req, res) => {
  await deleteOverlayFolder(req.params.folderId);
  res.json({ success: true });
}));

overlayRouter.get("/prompt-providers", handle(async (_req, res) => {
  res.json({ providers: getAvailableOverlayPromptProviders() });
}));

overlayRouter.get("/flow/config", handle(async (_req, res) => {
  res.json(await getOverlayFlowConfig());
}));

overlayRouter.put("/flow/config", handle(async (req, res) => {
  const body = z.object({ overlayProjectUrl: z.string().nullable().optional() }).parse(req.body || {});
  res.json(await updateOverlayFlowConfig(body));
}));

overlayRouter.post("/flow-import", handle(async (req, res) => {
  const asset = await importFromFlowWorker(req.body || {});
  res.status(202).json({ success: true, asset });
}));

const generateFlowSchema = z.object({
  flowPrompt: z.string().trim().min(5).max(3000),
  userPrompt: z.string().trim().max(2000).optional(),
  description: z.string().trim().max(2000).optional(),
  name: shortText.optional(),
  kind: z.enum(['still', 'animated']).default('still'),
  aspectRatio: z.enum(['1:1', '16:9', '9:16', '4:3', '3:4', '4:5']).default('1:1'),
  loop: z.boolean().optional(),
  durationSeconds: z.number().min(1).max(60).optional(),
  category: shortText.optional(),
  subcategory: shortText.optional(),
  tags: z.array(z.string().max(40)).max(30).optional(),
  folderId: z.string().optional(),
  storyId: z.string().optional(),
  projectUrl: z.string().optional(),
  processing: processingSchema.optional(),
  prepareOnly: z.boolean().optional(),
});

overlayRouter.post("/generate/flow", handle(async (req, res) => {
  const body = generateFlowSchema.parse(req.body);
  const job = await startOverlayFlowGeneration(body);
  res.status(202).json({ success: true, job });
}));

overlayRouter.get("/generate/flow/:jobId", handle(async (req, res) => {
  const job = await getOverlayFlowJob(req.params.jobId);
  if (!job) throw new OverlayError("Overlay generation job not found", 404);
  res.json({ success: true, job });
}));

overlayRouter.delete("/generate/flow/:jobId", handle(async (req, res) => {
  const job = await cancelOverlayFlowJob(req.params.jobId);
  if (!job) throw new OverlayError("Overlay generation job not found", 404);
  res.json({ success: true, job });
}));

overlayRouter.get("/", handle(async (req, res) => {
  const { archived, hasTransparency, ...filter } = listSchema.parse(req.query);
  res.json({
    assets: await listOverlayAssets({
      ...filter,
      hasTransparency: hasTransparency === undefined ? undefined : hasTransparency === "true",
      archived: archived === "true",
    }),
  });
}));

// The body is the file itself (application/octet-stream); its details travel as JSON in ?meta=.
overlayRouter.post("/import", express.raw({ type: "application/octet-stream", limit: "200mb" }), handle(async (req, res) => {
  if (!Buffer.isBuffer(req.body) || req.body.length === 0) throw new OverlayError("Send the file as application/octet-stream");
  let meta: unknown = {};
  try {
    if (req.query.meta) meta = JSON.parse(String(req.query.meta));
  } catch {
    throw new OverlayError("The overlay details are not valid JSON");
  }
  res.status(202).json(await importOverlay({ ...importSchema.parse(meta), data: req.body }));
}));

overlayRouter.get("/:id", handle(async (req, res) => {
  res.json(await getOverlayAsset(req.params.id));
}));

overlayRouter.patch("/:id", handle(async (req, res) => {
  res.json(await updateOverlayAsset(req.params.id, metadataSchema.parse(req.body)));
}));

overlayRouter.delete("/:id", handle(async (req, res) => {
  res.json(await deleteOverlayAsset(req.params.id));
}));

overlayRouter.post("/:id/restore", handle(async (req, res) => {
  res.json(await restoreOverlayAsset(req.params.id));
}));

overlayRouter.post("/:id/duplicate", handle(async (req, res) => {
  res.status(201).json(await duplicateOverlayAsset(req.params.id));
}));

// Without a body this retries with the previous settings.
overlayRouter.post("/:id/process", handle(async (req, res) => {
  const hasBody = req.body && Object.keys(req.body).length > 0;
  res.status(202).json(await reprocessOverlay(req.params.id, hasBody ? processingSchema.parse(req.body) : undefined));
}));

overlayRouter.put("/:id/stories/:storyId", handle(async (req, res) => {
  await linkOverlayToStory(req.params.id, req.params.storyId);
  res.json({ success: true });
}));

overlayRouter.post("/:id/link-story", handle(async (req, res) => {
  const { storyId } = z.object({ storyId: z.string().min(1) }).parse(req.body);
  await linkOverlayToStory(req.params.id, storyId);
  res.json({ success: true });
}));

overlayRouter.delete("/:id/stories/:storyId", handle(async (req, res) => {
  await unlinkOverlayFromStory(req.params.id, req.params.storyId);
  res.json({ success: true });
}));

overlayRouter.post("/:id/unlink-story", handle(async (req, res) => {
  const { storyId } = z.object({ storyId: z.string().min(1) }).parse(req.body);
  await unlinkOverlayFromStory(req.params.id, storyId);
  res.json({ success: true });
}));

overlayRouter.post("/:id/regenerate", handle(async (req, res) => {
  const body = z.object({
    provider: z.enum(['google_flow', 'gemini']).optional(),
    flowPrompt: z.string().trim().min(5).max(3000).optional(),
    aspectRatio: z.enum(['1:1', '16:9', '9:16', '4:3', '3:4', '4:5']).optional(),
    kind: z.enum(['still', 'animated']).optional(),
    processing: processingSchema.optional(),
    storyId: z.string().optional(),
  }).parse(req.body || {});
  res.status(202).json(await regenerateOverlayFromAsset(req.params.id, body));
}));

// -----------------------------------------------------------------
// AI Prompt Generation
// -----------------------------------------------------------------

const generatePromptSchema = z.object({
  description: z.string().trim().min(3).max(500),
  kind: z.enum(['still', 'animated']).default('still'),
  loop: z.boolean().optional(),
  durationSeconds: z.number().min(1).max(60).optional(),
  style: z.string().trim().max(80).optional(),
  provider: z.enum(['auto', 'gemini', 'openai', 'claude', 'pollinations', 'ollama']).optional(),
  backgroundHint: z.enum(['auto', 'green', 'black']).optional(),
});

overlayRouter.post("/generate/prompt", handle(async (req, res) => {
  const input = generatePromptSchema.parse(req.body);
  const result = await generateOverlayPrompt(input);
  res.json(result);
}));

// -----------------------------------------------------------------
// Still overlay via Gemini (auto-import)
// -----------------------------------------------------------------

const generateStillSchema = z.object({
  flowPrompt: z.string().trim().min(5).max(3000),
  userPrompt: z.string().trim().max(2000).optional(),
  name: z.string().trim().min(1).max(120).optional(),
  storyId: z.string().optional(),
  folderId: z.string().optional(),
  category: shortText.optional(),
  subcategory: shortText.optional(),
  tags: z.array(z.string().max(40)).max(30).optional(),
  aspectRatio: z.enum(['1:1', '16:9', '9:16', '4:3', '3:4', '4:5']).default('1:1'),
  processing: processingSchema.optional(),
});

overlayRouter.post("/generate/still", handle(async (req, res) => {
  const { flowPrompt, userPrompt, name, storyId, folderId, category, subcategory, tags, aspectRatio, processing } = generateStillSchema.parse(req.body);
  const provider = new GeminiImageProvider();
  if (!provider.isConfigured()) {
    throw new OverlayError('GEMINI_API_KEY is not configured — set it to generate with Gemini or switch to Google Flow', 503);
  }
  const { imageBuffer } = await provider.generateImage({ prompt: flowPrompt, aspectRatio });
  const asset = await importOverlay({
    data: imageBuffer,
    name: name || 'Generated overlay',
    description: userPrompt || undefined,
    category: category || undefined,
    subcategory: subcategory || undefined,
    tags: tags && tags.length > 0 ? tags : ['ai-generated', 'gemini'],
    folderId: folderId || undefined,
    storyId,
    processing: processing || { background: 'auto' },
    generation: {
      provider: 'gemini',
      model: provider.getModel(),
      originalPrompt: userPrompt || '',
      generatedPrompt: flowPrompt,
      aspectRatio,
    } as any,
  });
  res.status(201).json(asset);
}));

// -----------------------------------------------------------------
// AI Director — overlay suggestions for a scene
// -----------------------------------------------------------------

const suggestSchema = z.object({
  sceneId: z.string().min(1),
  title: z.string().optional(),
  narration: z.string().optional(),
  durationMs: z.number().int().min(0).optional(),
  storyId: z.string().optional(),
  dialogueLines: z
    .array(
      z.object({
        characterName: z.string().optional(),
        text: z.string().optional(),
        emotion: z.string().optional(),
        startMs: z.number().optional(),
        durationMs: z.number().optional(),
      })
    )
    .optional(),
});

overlayRouter.post("/suggest", handle(async (req, res) => {
  const input = suggestSchema.parse(req.body);
  const suggestions = await suggestOverlaysForScene(input);
  res.json({ suggestions });
}));
