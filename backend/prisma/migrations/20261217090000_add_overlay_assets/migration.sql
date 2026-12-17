-- AlterTable
ALTER TABLE "AssetFolder" ADD COLUMN     "scope" TEXT NOT NULL DEFAULT 'story',
ALTER COLUMN "storyId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "OverlayAsset" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "category" TEXT,
    "subcategory" TEXT,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "status" TEXT NOT NULL DEFAULT 'processing',
    "statusReason" TEXT,
    "format" TEXT,
    "mimeType" TEXT,
    "codec" TEXT,
    "files" JSONB NOT NULL DEFAULT '{}',
    "hasTransparency" BOOLEAN NOT NULL DEFAULT false,
    "width" INTEGER,
    "height" INTEGER,
    "durationMs" INTEGER,
    "frameRate" DOUBLE PRECISION,
    "loop" BOOLEAN NOT NULL DEFAULT false,
    "animationType" TEXT,
    "anchorPoint" JSONB NOT NULL DEFAULT '{"x":0.5,"y":0.5}',
    "defaultTransform" JSONB NOT NULL DEFAULT '{"scale":1,"rotation":0,"opacity":1}',
    "processing" JSONB NOT NULL DEFAULT '{}',
    "generation" JSONB NOT NULL DEFAULT '{}',
    "folderId" TEXT,
    "sourceAssetId" TEXT,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OverlayAsset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StoryOverlayAsset" (
    "id" TEXT NOT NULL,
    "storyId" TEXT NOT NULL,
    "overlayAssetId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StoryOverlayAsset_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OverlayAsset_folderId_idx" ON "OverlayAsset"("folderId");

-- CreateIndex
CREATE INDEX "OverlayAsset_archivedAt_createdAt_idx" ON "OverlayAsset"("archivedAt", "createdAt");

-- CreateIndex
CREATE INDEX "StoryOverlayAsset_overlayAssetId_idx" ON "StoryOverlayAsset"("overlayAssetId");

-- CreateIndex
CREATE UNIQUE INDEX "StoryOverlayAsset_storyId_overlayAssetId_key" ON "StoryOverlayAsset"("storyId", "overlayAssetId");

-- CreateIndex
CREATE INDEX "AssetFolder_scope_idx" ON "AssetFolder"("scope");

-- AddForeignKey
ALTER TABLE "OverlayAsset" ADD CONSTRAINT "OverlayAsset_folderId_fkey" FOREIGN KEY ("folderId") REFERENCES "AssetFolder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OverlayAsset" ADD CONSTRAINT "OverlayAsset_sourceAssetId_fkey" FOREIGN KEY ("sourceAssetId") REFERENCES "OverlayAsset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StoryOverlayAsset" ADD CONSTRAINT "StoryOverlayAsset_storyId_fkey" FOREIGN KEY ("storyId") REFERENCES "Story"("storyId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StoryOverlayAsset" ADD CONSTRAINT "StoryOverlayAsset_overlayAssetId_fkey" FOREIGN KEY ("overlayAssetId") REFERENCES "OverlayAsset"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Starting folders; users can rename, move or delete them.
INSERT INTO "AssetFolder" ("id", "scope", "name", "parentId", "sortOrder", "updatedAt") VALUES
  ('overlay-folder-emotions', 'overlay', 'Emotions', NULL, 0, NOW()),
  ('overlay-folder-cartoon-effects', 'overlay', 'Cartoon Effects', NULL, 1, NOW()),
  ('overlay-folder-particles', 'overlay', 'Particles', NULL, 2, NOW()),
  ('overlay-folder-cinematic-vfx', 'overlay', 'Cinematic VFX', NULL, 3, NOW()),
  ('overlay-folder-symbols', 'overlay', 'Symbols', NULL, 4, NOW()),
  ('overlay-folder-transitions', 'overlay', 'Transitions', NULL, 5, NOW()),
  ('overlay-folder-decorative', 'overlay', 'Decorative', NULL, 6, NOW()),
  ('overlay-folder-custom', 'overlay', 'Custom', NULL, 7, NOW());

INSERT INTO "AssetFolder" ("id", "scope", "name", "parentId", "sortOrder", "updatedAt") VALUES
  ('overlay-folder-emotions-heartbreak', 'overlay', 'Heartbreak', 'overlay-folder-emotions', 0, NOW()),
  ('overlay-folder-emotions-love', 'overlay', 'Love', 'overlay-folder-emotions', 1, NOW()),
  ('overlay-folder-emotions-sadness', 'overlay', 'Sadness', 'overlay-folder-emotions', 2, NOW()),
  ('overlay-folder-emotions-anger', 'overlay', 'Anger', 'overlay-folder-emotions', 3, NOW()),
  ('overlay-folder-cartoon-effects-tears', 'overlay', 'Tears', 'overlay-folder-cartoon-effects', 0, NOW()),
  ('overlay-folder-cartoon-effects-sweat', 'overlay', 'Sweat', 'overlay-folder-cartoon-effects', 1, NOW()),
  ('overlay-folder-cartoon-effects-shock', 'overlay', 'Shock', 'overlay-folder-cartoon-effects', 2, NOW()),
  ('overlay-folder-cartoon-effects-stars', 'overlay', 'Stars', 'overlay-folder-cartoon-effects', 3, NOW()),
  ('overlay-folder-particles-sparks', 'overlay', 'Sparks', 'overlay-folder-particles', 0, NOW()),
  ('overlay-folder-particles-smoke', 'overlay', 'Smoke', 'overlay-folder-particles', 1, NOW()),
  ('overlay-folder-particles-snow', 'overlay', 'Snow', 'overlay-folder-particles', 2, NOW()),
  ('overlay-folder-particles-glitter', 'overlay', 'Glitter', 'overlay-folder-particles', 3, NOW()),
  ('overlay-folder-cinematic-vfx-fire', 'overlay', 'Fire', 'overlay-folder-cinematic-vfx', 0, NOW()),
  ('overlay-folder-cinematic-vfx-lightning', 'overlay', 'Lightning', 'overlay-folder-cinematic-vfx', 1, NOW()),
  ('overlay-folder-cinematic-vfx-explosions', 'overlay', 'Explosions', 'overlay-folder-cinematic-vfx', 2, NOW());
