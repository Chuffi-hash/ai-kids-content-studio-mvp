import test from "node:test";
import assert from "node:assert/strict";
import { resolveMasterReferenceApproval } from "../src/services/google-flow/story-context.service.js";

test("master reference approval is tied to the exact current master URL", async (t) => {
  await t.test("missing master image is never approved", () => {
    assert.deepEqual(
      resolveMasterReferenceApproval({ references: {} }, null),
      { status: "needs_review", approved: false, assetId: null },
    );
  });

  await t.test("imported master defaults to needs_review", () => {
    const result = resolveMasterReferenceApproval(
      {
        references: { mainUrl: "/storage/owl-master.png" },
        assets: [{
          id: "owl-master-1",
          url: "/storage/owl-master.png",
          assetType: "main",
          isMasterReference: true,
        }],
      },
      "/storage/owl-master.png",
    );
    assert.equal(result.status, "needs_review");
    assert.equal(result.approved, false);
    assert.equal(result.assetId, "owl-master-1");
  });

  await t.test("approval for an old URL does not approve a replaced master", () => {
    const result = resolveMasterReferenceApproval(
      {
        references: {
          mainUrl: "/storage/owl-master-v2.png",
          masterValidationStatus: "validated",
          masterApprovedReferenceUrl: "/storage/owl-master-v1.png",
        },
        assets: [{
          id: "owl-master-v2",
          url: "/storage/owl-master-v2.png",
          assetType: "main",
          isMasterReference: true,
          validationStatus: "validated",
        }],
      },
      "/storage/owl-master-v2.png",
    );
    assert.equal(result.status, "validated");
    assert.equal(result.approved, false);
  });

  await t.test("only a validated asset explicitly approved for the current URL passes", () => {
    const result = resolveMasterReferenceApproval(
      {
        references: {
          mainUrl: "/storage/owl-master-v2.png",
          masterValidationStatus: "validated",
          masterApprovedReferenceUrl: "/storage/owl-master-v2.png",
          masterAssetId: "owl-master-v2",
        },
        assets: [{
          id: "owl-master-v2",
          url: "/storage/owl-master-v2.png",
          assetType: "main",
          isMasterReference: true,
          validationStatus: "validated",
        }],
      },
      "/storage/owl-master-v2.png",
    );
    assert.deepEqual(result, {
      status: "validated",
      approved: true,
      assetId: "owl-master-v2",
    });
  });

  await t.test("failed image validation always blocks approval", () => {
    const result = resolveMasterReferenceApproval(
      {
        references: {
          masterApprovedReferenceUrl: "/storage/owl-master.png",
          masterValidationStatus: "validated",
        },
        assets: [{
          id: "owl-master",
          url: "/storage/owl-master.png",
          assetType: "main",
          isMasterReference: true,
          validationStatus: "failed",
        }],
      },
      "/storage/owl-master.png",
    );
    assert.equal(result.status, "failed");
    assert.equal(result.approved, false);
  });
});
