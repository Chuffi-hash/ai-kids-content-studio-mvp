CREATE TABLE "AssetFolder" (
  "id" TEXT NOT NULL,
  "storyId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "parentId" TEXT,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AssetFolder_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AssetFolderItem" (
  "id" TEXT NOT NULL,
  "storyId" TEXT NOT NULL,
  "folderId" TEXT NOT NULL,
  "assetType" TEXT NOT NULL,
  "assetId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AssetFolderItem_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AssetFolder_storyId_parentId_sortOrder_idx"
  ON "AssetFolder"("storyId", "parentId", "sortOrder");

CREATE UNIQUE INDEX "AssetFolderItem_storyId_assetType_assetId_key"
  ON "AssetFolderItem"("storyId", "assetType", "assetId");

CREATE INDEX "AssetFolderItem_folderId_idx"
  ON "AssetFolderItem"("folderId");

ALTER TABLE "AssetFolder"
  ADD CONSTRAINT "AssetFolder_storyId_fkey"
  FOREIGN KEY ("storyId") REFERENCES "Story"("storyId")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AssetFolder"
  ADD CONSTRAINT "AssetFolder_parentId_fkey"
  FOREIGN KEY ("parentId") REFERENCES "AssetFolder"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AssetFolderItem"
  ADD CONSTRAINT "AssetFolderItem_storyId_fkey"
  FOREIGN KEY ("storyId") REFERENCES "Story"("storyId")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AssetFolderItem"
  ADD CONSTRAINT "AssetFolderItem_folderId_fkey"
  FOREIGN KEY ("folderId") REFERENCES "AssetFolder"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
