import { Router } from "express";
import {
  createStoryAssetFolder,
  deleteStoryAssetFolder,
  deleteStoryAssets,
  getCharactersByStoryId,
  getImagesBySceneId,
  getStoryByStoryId,
  getScenesByStoryId,
  listStoryAssetFolders,
  setStoryAssetFolderItem,
  setStoryAssetFolderItems,
  updateStoryAssetFolder,
} from "../services/database/database.service.js";

export const assetFoldersRouter = Router();

const ASSET_TYPES = new Set(["character", "scene", "image", "background", "video", "audio"]);

async function assetBelongsToStory(storyId: string, assetType: string, assetId: string): Promise<boolean> {
  const scenes = assetType === "character"
    ? []
    : await getScenesByStoryId(storyId, true);

  switch (assetType) {
    case "character": {
      const characters = await getCharactersByStoryId(storyId);
      return characters.some((character: any) => character.id === assetId);
    }
    case "scene": {
      return scenes.some((scene: any) => scene.sceneId === assetId && !scene.deletedAt);
    }
    case "background":
    case "video": {
      const scene = scenes.find((item: any) => item.sceneId === assetId && !item.deletedAt);
      if (!scene) return false;
      if (assetType === "video") return Boolean(scene.videoUrl);
      const animationBackground = (scene.animationData as any)?.background?.imageUrl;
      const sceneImages = await getImagesBySceneId(scene.sceneId);
      return Boolean(
        scene.imageUrl ||
        animationBackground ||
        (scene.versions || []).some((version: any) => version.imageUrl) ||
        sceneImages.some((image: any) => image.imageUrl),
      );
    }
    case "audio": {
      if (assetId.startsWith("dialogue:")) {
        const [, sceneId, dialogueId] = assetId.split(":");
        if (!sceneId || !dialogueId) return false;
        const scene = scenes.find((item: any) => item.sceneId === sceneId && !item.deletedAt);
        const dialogueLines = (scene?.animationData as any)?.dialogueLines;
        return Array.isArray(dialogueLines) && dialogueLines.some(
          (line: any) => line.id === dialogueId && Boolean(line.audioUrl),
        );
      }
      const scene = scenes.find((item: any) => item.sceneId === assetId && !item.deletedAt);
      return Boolean(scene?.audioUrl);
    }
    case "image": {
      const [kind, sceneId, assetRef] = assetId.split(":");
      if (!sceneId || !assetRef) return false;
      const scene = scenes.find((item: any) => item.sceneId === sceneId && !item.deletedAt);
      if (!scene) return false;
      if (kind === "scene-image") {
        const images = await getImagesBySceneId(sceneId);
        return images.some((image: any) => image.id === assetRef && Boolean(image.imageUrl));
      }
      if (kind === "background-version") {
        return (scene.backgroundVersions || []).some(
          (version: any) => String(version.version) === assetRef && Boolean(version.imageUrl),
        );
      }
      return false;
    }
    default:
      return false;
  }
}

function sendError(res: any, error: any, fallback: string) {
  const message = error?.message || fallback;
  const status = /not found/i.test(message) ? 404 : 400;
  return res.status(status).json({ message });
}

assetFoldersRouter.get("/stories/:storyId/folders", async (req, res) => {
  try {
    const { storyId } = req.params;
    const story = await getStoryByStoryId(storyId);
    if (!story) return res.status(404).json({ message: "Story not found" });
    return res.json(await listStoryAssetFolders(storyId));
  } catch (error: any) {
    console.error("[AssetFolders] Failed to load folders:", error);
    return res.status(500).json({ message: error.message || "Failed to load folders" });
  }
});

assetFoldersRouter.post("/stories/:storyId/folders", async (req, res) => {
  try {
    const { storyId } = req.params;
    const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
    const parentId = req.body?.parentId == null ? null : String(req.body.parentId);
    if (!name || name.length > 64) {
      return res.status(400).json({ message: "Folder name must contain between 1 and 64 characters" });
    }
    const story = await getStoryByStoryId(storyId);
    if (!story) return res.status(404).json({ message: "Story not found" });
    const folder = await createStoryAssetFolder(storyId, name, parentId);
    return res.status(201).json(folder);
  } catch (error: any) {
    return sendError(res, error, "Failed to create folder");
  }
});

assetFoldersRouter.patch("/stories/:storyId/folders/:folderId", async (req, res) => {
  try {
    const { storyId, folderId } = req.params;
    const updates: { name?: string; parentId?: string | null } = {};
    if (req.body?.name !== undefined) {
      if (typeof req.body.name !== "string" || !req.body.name.trim() || req.body.name.trim().length > 64) {
        return res.status(400).json({ message: "Folder name must contain between 1 and 64 characters" });
      }
      updates.name = req.body.name.trim();
    }
    if (Object.prototype.hasOwnProperty.call(req.body || {}, "parentId")) {
      updates.parentId = req.body.parentId == null ? null : String(req.body.parentId);
    }
    if (updates.name === undefined && updates.parentId === undefined) {
      return res.status(400).json({ message: "Provide a folder name or parentId to update" });
    }
    const folder = await updateStoryAssetFolder(storyId, folderId, updates);
    return res.json(folder);
  } catch (error: any) {
    return sendError(res, error, "Failed to update folder");
  }
});

assetFoldersRouter.delete("/stories/:storyId/folders/:folderId", async (req, res) => {
  try {
    const result = await deleteStoryAssetFolder(req.params.storyId, req.params.folderId);
    return res.json(result);
  } catch (error: any) {
    return sendError(res, error, "Failed to delete folder");
  }
});

assetFoldersRouter.delete("/stories/:storyId/assets", async (req, res) => {
  try {
    const { storyId } = req.params;
    const assets = req.body?.assets;
    if (!Array.isArray(assets) || assets.length === 0 || assets.length > 200) {
      return res.status(400).json({ message: "assets must contain between 1 and 200 selected assets" });
    }
    if (assets.some((asset: any) =>
      !asset ||
      !["character", "scene", "image", "background", "video", "audio"].includes(asset.assetType) ||
      typeof asset.assetId !== "string" ||
      !asset.assetId.trim()
    )) {
      return res.status(400).json({ message: "Every selected asset must have a supported assetType and non-empty assetId" });
    }

    const result = await deleteStoryAssets(storyId, assets);
    return res.json({ success: true, ...result });
  } catch (error: any) {
    return sendError(res, error, "Failed to remove selected project assets");
  }
});

assetFoldersRouter.put("/stories/:storyId/folder-items", async (req, res) => {
  try {
    const { storyId } = req.params;
    const folderId = req.body?.folderId == null ? null : String(req.body.folderId);
    const submittedItems = Array.isArray(req.body?.items)
      ? req.body.items
      : [{ assetType: req.body?.assetType, assetId: req.body?.assetId }];
    if (submittedItems.length === 0 || submittedItems.length > 200) {
      return res.status(400).json({ message: "Select between 1 and 200 assets to move" });
    }
    const items = submittedItems.map((item: any) => ({
      assetType: String(item?.assetType || ""),
      assetId: String(item?.assetId || "").trim(),
    }));
    if (items.some((item: any) => !ASSET_TYPES.has(item.assetType) || !item.assetId)) {
      return res.status(400).json({ message: "Every item must have a valid assetType and assetId" });
    }

    const story = await getStoryByStoryId(storyId);
    if (!story) return res.status(404).json({ message: "Story not found" });
    for (const item of items) {
      if (!(await assetBelongsToStory(storyId, item.assetType, item.assetId))) {
        return res.status(404).json({ message: `The selected ${item.assetType} asset does not belong to this story` });
      }
    }

    const result = await setStoryAssetFolderItems(storyId, items, folderId);
    return res.json({ success: true, ...result });
  } catch (error: any) {
    return sendError(res, error, "Failed to move assets");
  }
});
