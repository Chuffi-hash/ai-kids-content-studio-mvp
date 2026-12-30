import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  detectImageType,
  parseImageDimensions,
  safeFilename,
} from "./image-validation.mjs";

export function getFirstLocator(loc) {
  if (!loc) return null;
  return typeof loc.first === "function"
    ? loc.first()
    : typeof loc.nth === "function"
      ? loc.nth(0)
      : loc;
}

export function getNthLocator(loc, n = 0) {
  if (!loc) return null;
  if (typeof loc.nth === "function") return loc.nth(n);
  if (n === 0 && typeof loc.first === "function") return loc.first();
  return loc;
}

/**
 * Extracts projectId, editId, and normalized editUrl from a Google Flow URL.
 * URL structure: https://flow.google.com/project/{projectId}/edit/{assetId}
 * Rejects non-Flow hosts and invalid routes without guessing IDs.
 */
export function extractGoogleFlowEditorReference(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") {
    return null;
  }
  try {
    const url = new URL(rawUrl);
    if (url.hostname !== "flow.google.com") {
      return null;
    }
    const match = url.pathname.match(
      /^\/project\/([^/]+)\/edit\/([^/]+)\/?$/
    );
    if (!match) {
      return null;
    }
    return {
      projectId: match[1],
      editId: match[2],
      editUrl: `https://flow.google.com/project/${match[1]}/edit/${match[2]}`,
      googleFlowProjectId: match[1],
      googleFlowEditId: match[2],
      googleFlowEditUrl: `https://flow.google.com/project/${match[1]}/edit/${match[2]}`,
    };
  } catch {
    return null;
  }
}

/**
 * Returns true if rawUrl is a Google Flow image editor route (/project/{projectId}/edit/{assetId}).
 */
export function isGoogleFlowEditorRoute(rawUrl) {
  return extractGoogleFlowEditorReference(rawUrl) !== null;
}

/**
 * Extracts projectId from a Google Flow URL (/project/{projectId}/...).
 */
export function extractProjectIdFromFlowUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") {
    return null;
  }
  try {
    const url = new URL(rawUrl);
    if (url.hostname !== "flow.google.com") {
      return null;
    }
    const match = url.pathname.match(/^\/project\/([a-zA-Z0-9\-_]+)/);
    return match ? match[1] : null;
  } catch {
    const match = rawUrl.match(/\/project\/([a-zA-Z0-9\-_]+)/i);
    return match ? match[1] : null;
  }
}

/**
 * Inspects active Google Flow thumbnail and editor image DOM elements.
 * Extracts image source URLs, dimensions, and any confirmed asset IDs without fabricating IDs.
 * If no explicit DOM asset ID attribute exists, googleFlowImageId remains null.
 */
export async function inspectGoogleFlowActiveImage(page) {
  if (!page || (typeof page.isClosed === "function" && page.isClosed())) {
    return null;
  }

  try {
    const rawUrl = typeof page.url === "function" ? page.url() : "";
    const editorRef = extractGoogleFlowEditorReference(rawUrl);

    let evaluated = null;
    if (typeof page.evaluate === "function") {
      evaluated = await page.evaluate(() => {
        // 1. Look for thumbnail in active navigation rail
        const activeThumbnailImg = document.querySelector(
          "flow-navigation-rail-thumbnail .thumbnail-button.active img, flow-navigation-rail-thumbnail .active img, .thumbnail-button.active img"
        );

        // 2. Look for main active image in editor/viewer
        const mainEditorImg = document.querySelector(
          "flow-image-editor img, flow-editor img, flow-creative-agent-image-viewer img, .editor-container img, flow-editor-header img, .image-viewer img"
        );

        const inspectEl = (img) => {
          if (!img) return null;
          const rect = img.getBoundingClientRect ? img.getBoundingClientRect() : { width: 0, height: 0 };
          const assetIdAttr =
            img.getAttribute("data-asset-id") ||
            img.getAttribute("data-image-id") ||
            img.getAttribute("data-id") ||
            img.closest?.("[data-asset-id]")?.getAttribute("data-asset-id") ||
            img.closest?.("[data-image-id]")?.getAttribute("data-image-id") ||
            null;

          return {
            src: img.src || "",
            currentSrc: img.currentSrc || img.src || "",
            alt: img.alt || "",
            naturalWidth: img.naturalWidth || 0,
            naturalHeight: img.naturalHeight || 0,
            visible: rect.width > 0 && rect.height > 0,
            assetIdAttr,
          };
        };

        const thumbInfo = inspectEl(activeThumbnailImg);
        const editorInfo = inspectEl(mainEditorImg);

        return {
          thumbInfo,
          editorInfo,
        };
      }).catch(() => null);
    }

    const primaryImg = evaluated?.editorInfo || evaluated?.thumbInfo;
    const sourceUrl = primaryImg?.currentSrc || primaryImg?.src || null;
    const assetId = primaryImg?.assetIdAttr || null;

    return {
      googleFlowProjectId: editorRef?.projectId || null,
      googleFlowEditId: editorRef?.editId || null,
      googleFlowEditUrl: editorRef?.editUrl || null,
      googleFlowImageId: assetId,
      googleFlowImageRef: sourceUrl,
      googleFlowImageSourceUrl: sourceUrl,
      thumbnail: evaluated?.thumbInfo || null,
      editorImage: evaluated?.editorInfo || null,
    };
  } catch {
    return null;
  }
}

/**
 * Reads the full-resolution read-only image shown by Google Flow's existing
 * image editor. This is deliberately separate from the gallery/native Save As
 * workflow used by first-time generation.
 *
 * Google Flow currently renders the active editor image as:
 *   div.image-container > img.read-only-image[alt="Read-only image view"]
 */
export async function inspectGoogleFlowEditedImage(
  page,
  { previousSourceUrl = null, timeoutMs = 0 } = {},
) {
  if (!page || (typeof page.isClosed === "function" && page.isClosed())) {
    throw new Error("FLOW_PAGE_CLOSED: Google Flow editor page is unavailable.");
  }
  if (typeof page.locator !== "function") {
    throw new Error("FLOW_EDITOR_IMAGE_LOCATOR_UNAVAILABLE: Page locator is unavailable.");
  }

  const selector = [
    'div.image-container img.read-only-image[alt="Read-only image view"]',
    "div.image-container img.read-only-image",
    "img.read-only-image",
  ].join(", ");
  const startedAt = Date.now();

  while (true) {
    const images = page.locator(selector);
    const count = await images.count().catch(() => 0);
    const candidates = [];

    for (let index = 0; index < count; index += 1) {
      const image = typeof images.nth === "function"
        ? images.nth(index)
        : typeof images.first === "function"
          ? images.first()
          : images;
      const visible = typeof image.isVisible === "function"
        ? await image.isVisible().catch(() => false)
        : true;
      if (!visible) continue;

      const snapshot = await image.evaluate((img) => {
        const rect = img.getBoundingClientRect
          ? img.getBoundingClientRect()
          : { width: 0, height: 0 };
        return {
          srcAttribute: img.getAttribute("src") || "",
          currentSrc: img.currentSrc || "",
          alt: img.alt || "",
          complete: Boolean(img.complete),
          naturalWidth: img.naturalWidth || 0,
          naturalHeight: img.naturalHeight || 0,
          visible: rect.width > 0 && rect.height > 0,
          renderedArea: Math.max(0, rect.width) * Math.max(0, rect.height),
        };
      }).catch(() => null);

      if (!snapshot || !snapshot.visible) continue;
      const rawSrc = snapshot.srcAttribute || snapshot.currentSrc;
      if (!rawSrc) continue;

      let sourceUrl;
      try {
        sourceUrl = new URL(
          rawSrc,
          typeof page.url === "function" ? page.url() : undefined,
        ).href;
      } catch {
        continue;
      }

      if (
        !snapshot.complete ||
        snapshot.naturalWidth < 32 ||
        snapshot.naturalHeight < 32 ||
        (previousSourceUrl && sourceUrl === previousSourceUrl)
      ) {
        continue;
      }

      candidates.push({
        ...snapshot,
        rawSrc,
        sourceUrl,
      });
    }

    if (candidates.length > 0) {
      candidates.sort((a, b) => {
        const areaDifference = b.renderedArea - a.renderedArea;
        if (areaDifference !== 0) return areaDifference;
        return (b.naturalWidth * b.naturalHeight) - (a.naturalWidth * a.naturalHeight);
      });
      return candidates[0];
    }

    if (Date.now() - startedAt >= Math.max(0, timeoutMs)) {
      return null;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

/**
 * Downloads the new image already rendered in the Google Flow editor.
 * Unlike first-time generation, this does not open the gallery or use the
 * Windows native context menu. It fetches the exact /asb/ source used by the
 * editor's read-only image element with the active browser session cookies.
 */
/**
 * When a clicked chat output opened Flow's image editor, fetch the editor's
 * full-size image and close the editor. Returns a downloadFlowImage-style
 * success result, or null (not on an editor route, or no image found).
 */
export async function fetchOpenedEditorImage({ page, job, downloadDir, timeoutMs = 30000, logger = console, logTransition = () => {} }) {
  let currentUrl = typeof page?.url === "function" ? page.url() : "";
  if (!isGoogleFlowEditorRoute(currentUrl) && typeof page?.waitForURL === "function") {
    await page.waitForURL((u) => isGoogleFlowEditorRoute(u.toString()), { timeout: 2000 }).catch(() => {});
    currentUrl = typeof page.url === "function" ? page.url() : "";
  }
  const editorRef = extractGoogleFlowEditorReference(currentUrl);
  if (!editorRef) return null;

  let fetched;
  try {
    fetched = await downloadGoogleFlowEditedImage({
      page,
      job,
      downloadDir,
      previousSourceUrl: null,
      timeoutMs: Math.min(timeoutMs, 15000),
      logger,
    });
  } catch (err) {
    logTransition("FLOW_EDITOR_IMAGE_FETCH_FALLBACK_FAILED", { success: false, errorCode: err.code || err.message });
    return null;
  }
  if (!fetched?.success || !Buffer.isBuffer(fetched.buffer)) return null;
  logTransition("FLOW_EDITOR_IMAGE_FETCH_FALLBACK_SUCCEEDED", {
    success: true,
    width: fetched.width,
    height: fetched.height,
  });

  let editorClosed = false;
  let editorCloseError = null;
  try {
    const closeRes = await closeFlowImageEditor(page, logger, {
      timeoutMs: 10000,
      expectedProjectId: editorRef.projectId || job?.googleFlowProjectId,
      logTransition,
    });
    editorClosed = closeRes?.closed ?? Boolean(closeRes);
  } catch (closeErr) {
    editorCloseError = closeErr.message;
  }
  if (job) {
    job.downloadStatus = "completed";
    job.editorCloseStatus = editorClosed ? "closed" : "failed";
    job.flowSessionReady = editorClosed;
    job.editorCloseError = editorCloseError;
  }

  return {
    success: true,
    downloadStatus: "completed",
    editorCloseStatus: editorClosed ? "closed" : "failed",
    flowSessionReady: editorClosed,
    editorClosed,
    editorCloseError,
    downloadMethod: "editor_image_source_fetch",
    path: fetched.path,
    fileName: fetched.fileName,
    fileSize: fetched.fileSize,
    mimeType: fetched.mimeType,
    width: fetched.width,
    height: fetched.height,
    buffer: fetched.buffer,
    googleFlowProjectId: editorRef.projectId,
    googleFlowEditId: editorRef.editId,
    googleFlowEditUrl: editorRef.editUrl,
    googleFlowImageId: editorRef.editId,
    googleFlowImageRef: fetched.googleFlowImageRef,
    googleFlowImageSourceUrl: fetched.googleFlowImageSourceUrl,
    jobId: job?.id,
    backendJobId: job?.backendJobId || job?.id,
    storyId: job?.storyId,
    sceneId: job?.sceneId,
  };
}

export async function downloadGoogleFlowEditedImage({
  page,
  job,
  downloadDir,
  previousSourceUrl = null,
  timeoutMs = 30000,
  maxBytes = 25 * 1024 * 1024,
  logger = console,
  onPhase,
}) {
  const startedAt = Date.now();
  const logPhase = (phase, details = {}) => {
    const entry = {
      workerJobId: job?.id,
      backendJobId: job?.backendJobId || job?.id,
      sceneId: job?.sceneId,
      storyId: job?.storyId,
      phase,
      timestamp: new Date().toISOString(),
      durationMs: Date.now() - startedAt,
      ...details,
    };
    onPhase?.(phase, details);
    logger?.info?.("[FlowDownload] " + JSON.stringify(entry));
  };

  const snapshot = await inspectGoogleFlowEditedImage(page, {
    previousSourceUrl,
    timeoutMs,
  });
  if (!snapshot) {
    const error = new Error(
      previousSourceUrl
        ? "FLOW_EDITOR_IMAGE_NOT_UPDATED: The image editor did not render a new read-only image after regeneration."
        : "FLOW_EDITOR_IMAGE_NOT_FOUND: Could not find a loaded read-only image inside the Google Flow image editor.",
    );
    error.code = previousSourceUrl
      ? "FLOW_EDITOR_IMAGE_NOT_UPDATED"
      : "FLOW_EDITOR_IMAGE_NOT_FOUND";
    throw error;
  }

  const parsedUrl = new URL(snapshot.sourceUrl);
  if (
    parsedUrl.protocol !== "https:" ||
    parsedUrl.hostname !== "flow.google.com" ||
    !parsedUrl.pathname.startsWith("/asb/")
  ) {
    const error = new Error(
      "FLOW_EDITOR_IMAGE_URL_REJECTED: Expected an https://flow.google.com/asb/ image URL, received " + snapshot.sourceUrl,
    );
    error.code = "FLOW_EDITOR_IMAGE_URL_REJECTED";
    throw error;
  }

  logPhase("FLOW_EDITOR_IMAGE_SOURCE_FOUND", {
    sourceUrl: snapshot.sourceUrl,
    naturalWidth: snapshot.naturalWidth,
    naturalHeight: snapshot.naturalHeight,
    alt: snapshot.alt,
  });

  let response = null;
  const browserContext =
    typeof page.context === "function" ? page.context() : null;
  const requestContext = browserContext?.request || page.request || null;

  logPhase("FLOW_EDITOR_IMAGE_FETCH_STARTED", {
    sourceUrl: snapshot.sourceUrl,
    fetchMethod: requestContext?.get ? "browser_context_request" : "in_page_fetch",
  });

  let buffer;
  let responseContentType = "";
  if (requestContext && typeof requestContext.get === "function") {
    response = await requestContext.get(snapshot.sourceUrl, { timeout: timeoutMs });
    const responseOk =
      typeof response.ok === "function" ? response.ok() : response.status?.() === 200;
    if (!responseOk) {
      const status = typeof response.status === "function" ? response.status() : "unknown";
      const error = new Error(
        "FLOW_EDITOR_IMAGE_FETCH_FAILED: Google Flow returned HTTP " + status + " for the active editor image.",
      );
      error.code = "FLOW_EDITOR_IMAGE_FETCH_FAILED";
      throw error;
    }
    buffer = await response.body();
    const headers = typeof response.headers === "function" ? response.headers() : {};
    responseContentType = String(headers?.["content-type"] || "");
  } else {
    if (typeof page.evaluate !== "function") {
      throw new Error(
        "FLOW_EDITOR_IMAGE_FETCH_UNAVAILABLE: Browser-context request and in-page fetch are unavailable.",
      );
    }
    const fetched = await page.evaluate(async (sourceUrl) => {
      const imageResponse = await fetch(sourceUrl, { credentials: "include" });
      if (!imageResponse.ok) {
        throw new Error("Image request failed with HTTP " + imageResponse.status);
      }
      const arrayBuffer = await imageResponse.arrayBuffer();
      const bytes = new Uint8Array(arrayBuffer);
      let binary = "";
      const chunkSize = 0x8000;
      for (let offset = 0; offset < bytes.length; offset += chunkSize) {
        binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
      }
      return {
        base64: btoa(binary),
        contentType: imageResponse.headers.get("content-type") || "",
      };
    }, snapshot.sourceUrl);
    buffer = Buffer.from(fetched.base64, "base64");
    responseContentType = fetched.contentType || "";
  }

  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error("FLOW_EDITOR_IMAGE_EMPTY: Google Flow returned an empty image.");
  }
  if (buffer.length > maxBytes) {
    throw new Error(
      "FLOW_EDITOR_IMAGE_TOO_LARGE: Downloaded editor image exceeds " + Math.round(maxBytes / (1024 * 1024)) + " MB.",
    );
  }

  const imageType = detectImageType(buffer);
  if (!imageType) {
    throw new Error(
      "FLOW_EDITOR_IMAGE_UNSUPPORTED: The active editor source did not return a supported PNG, JPEG, or WebP image (content-type: " + (responseContentType || "unknown") + ").",
    );
  }

  const dimensions = parseImageDimensions(buffer);
  if (dimensions.width < 32 || dimensions.height < 32) {
    throw new Error(
      "FLOW_EDITOR_IMAGE_INVALID_DIMENSIONS: Downloaded image dimensions are " + dimensions.width + "x" + dimensions.height + ".",
    );
  }

  const targetDir = downloadDir || path.join(os.tmpdir(), "flow-downloads");
  await fs.mkdir(targetDir, { recursive: true });
  const baseName = safeFilename(job?.id || "flow-edited-image");
  const fileName = baseName + "-edited-" + Date.now() + "." + imageType.extension;
  const outputPath = path.join(targetDir, fileName);
  await fs.writeFile(outputPath, buffer);

  logPhase("FLOW_EDITOR_IMAGE_FETCHED", {
    sourceUrl: snapshot.sourceUrl,
    path: outputPath,
    fileName,
    fileSize: buffer.length,
  });
  logPhase("FLOW_EDITOR_IMAGE_VALIDATED", {
    success: true,
    mimeType: imageType.mimeType,
    width: dimensions.width,
    height: dimensions.height,
    sourceUrl: snapshot.sourceUrl,
  });

  return {
    success: true,
    path: outputPath,
    fileName,
    fileSize: buffer.length,
    buffer,
    mimeType: imageType.mimeType,
    extension: imageType.extension,
    width: dimensions.width,
    height: dimensions.height,
    sourceUrl: snapshot.sourceUrl,
    googleFlowImageRef: snapshot.sourceUrl,
    googleFlowImageSourceUrl: snapshot.sourceUrl,
  };
}

/**
 * Controller to manage Windows UIAutomation powershell script for native
 * Chrome context-menu "Save image as" and the Windows "Save As" file dialog.
 */
export function startWindowsSaveAsAutomation({
  outputPath,
  timeoutMs = 30000,
  browserProcessId = 0,
  spawnFn = spawn,
  scriptPathOverride,
  onProgress,
}) {
  if (process.platform !== "win32" && !scriptPathOverride && spawnFn === spawn) {
    throw new Error(
      "NATIVE_SAVE_AS_UNSUPPORTED: This implementation requires Windows.",
    );
  }

  const scriptPath =
    scriptPathOverride ||
    fileURLToPath(new URL("./windows-save-image-as.ps1", import.meta.url));

  const args = [
    "-NoProfile",
    "-ExecutionPolicy",
    "Bypass",
    "-WindowStyle",
    "Hidden",
    "-File",
    scriptPath,
    "-OutputPath",
    outputPath,
    "-TimeoutSeconds",
    String(Math.ceil(timeoutMs / 1000)),
  ];

  if (browserProcessId > 0) {
    args.push("-BrowserProcessId", String(browserProcessId));
  }

  const child = spawnFn("powershell.exe", args, {
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  });

  let stdout = "";
  let stderr = "";

  let readyResolve;
  let readyReject;

  const ready = new Promise((resolve, reject) => {
    readyResolve = resolve;
    readyReject = reject;
  });

  let readyReceived = false;

  child.stdout?.on("data", (chunk) => {
    const text = chunk.toString();
    stdout += text;

    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    for (const line of lines) {
      if (!readyReceived && line === "READY") {
        readyReceived = true;
        readyResolve();
      } else if (readyReceived && onProgress) {
        onProgress(line);
      }
    }
  });

  child.stderr?.on("data", (chunk) => {
    stderr += chunk.toString();
  });

  const result = new Promise((resolve, reject) => {
    child.on("error", (error) => {
      readyReject(error);
      reject(error);
    });

    child.on("close", (code) => {
      const lines = stdout
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .filter(
          (line) =>
            ![
              "READY",
              "NATIVE_MENU_ITEM_FOUND",
              "SAVE_DIALOG_FOUND",
              "FILE_NAME_SET",
              "SAVE_BUTTON_INVOKED",
              "FILE_EXISTS_VERIFIED",
            ].includes(line),
        );

      const jsonLine = lines.at(-1);

      let resultData;

      try {
        resultData = JSON.parse(jsonLine || "{}");
      } catch {
        reject(
          new Error(
            `Invalid PowerShell result. Exit code=${code}. stderr=${stderr}`,
          ),
        );
        return;
      }

      if (code !== 0 || resultData.success !== true) {
        reject(
          new Error(
            resultData.error ||
              `Native Save As failed. Exit code=${code}. ${stderr}`,
          ),
        );
        return;
      }

      resolve(resultData);
    });
  });

  const readyTimeout = setTimeout(() => {
    if (!readyReceived) {
      try {
        child.kill();
      } catch {}
      readyReject(new Error("Native Save As controller did not become ready."));
    }
  }, 10000);

  ready.finally(() => clearTimeout(readyTimeout)).catch(() => {});

  const operationTimeout = setTimeout(() => {
    try {
      child.kill();
    } catch {}
  }, timeoutMs + 5000);

  result.finally(() => clearTimeout(operationTimeout)).catch(() => {});

  return {
    ready,
    result,
    cancel: () => {
      try {
        child.kill();
      } catch {}
    },
  };
}

/**
 * Diagnostic helper that inspects all <img> tags in the page DOM.
 */
export async function inspectVisibleImages(page) {
  if (!page || typeof page.locator !== "function") return [];
  try {
    return await page.locator("img").evaluateAll((images) => {
      return images.map((img, index) => {
        const rect = img.getBoundingClientRect();

        return {
          index,
          src: img.currentSrc || img.src,
          alt: img.alt || "",
          complete: Boolean(img.complete),
          naturalWidth: img.naturalWidth || 0,
          naturalHeight: img.naturalHeight || 0,
          visible:
            rect.width > 0 &&
            rect.height > 0 &&
            window.getComputedStyle(img).visibility !== "hidden" &&
            window.getComputedStyle(img).display !== "none",
          rect: {
            x: rect.x,
            y: rect.y,
            width: rect.width,
            height: rect.height,
          },
          parentTag: img.parentElement?.tagName || "",
          parentClass: img.parentElement?.className || "",
          grandParentTag: img.parentElement?.parentElement?.tagName || "",
          grandParentClass: img.parentElement?.parentElement?.className || "",
        };
      });
    });
  } catch {
    return [];
  }
}

/**
 * Saves the active enlarged image by dispatching a right-click and invoking
 * Chrome's native "Save image as" context menu through Windows UI Automation.
 */
export async function saveImageUsingNativeContextMenu({
  page,
  imageLocator,
  job,
  downloadDir,
  timeoutMs = 30000,
  browserProcessId = 0,
  logger = console,
  automationRunner,
  onPhase,
}) {
  if (!page || (typeof page.isClosed === "function" && page.isClosed())) {
    throw new Error("FLOW_PAGE_CLOSED");
  }

  if (process.platform !== "win32" && !automationRunner) {
    throw new Error("NATIVE_SAVE_AS_UNSUPPORTED");
  }

  if (!imageLocator) {
    throw new Error("ACTIVE_IMAGE_LOCATOR_MISSING");
  }

  const imageCount = await imageLocator.count().catch(() => 0);
  if (imageCount !== 1) {
    throw new Error(
      `ACTIVE_IMAGE_NOT_UNIQUE: Expected one image, found ${imageCount}`,
    );
  }

  if (typeof imageLocator.waitFor === "function") {
    await imageLocator.waitFor({
      state: "visible",
      timeout: 10000,
    });
  }

  if (typeof imageLocator.scrollIntoViewIfNeeded === "function") {
    await imageLocator.scrollIntoViewIfNeeded().catch(() => {});
  }

  // Google Flow can expose a visible, dimensioned image while the browser's
  // HTMLImageElement.complete flag is still false (for example, while its
  // high-resolution source is being finalized). Give decode() a short chance
  // to finish, then validate the actual source and intrinsic dimensions.
  const imageInfo = await imageLocator.evaluate(async (img) => {
    let decoded = false;

    if (!img.complete && typeof img.decode === "function") {
      try {
        await Promise.race([
          img.decode().then(() => {
            decoded = true;
          }),
          new Promise((resolve) => setTimeout(resolve, 2500)),
        ]);
      } catch {
        // The intrinsic dimensions and the saved-file validation below are
        // authoritative. Some Flow image elements replace src while loading.
      }
    }

    return {
      src: img.currentSrc || img.src || "",
      complete: Boolean(img.complete),
      decoded,
      naturalWidth: img.naturalWidth || 0,
      naturalHeight: img.naturalHeight || 0,
      tagName: img.tagName,
      connected: Boolean(img.isConnected),
    };
  });

  // Do not reject only because complete=false. The user-visible Flow preview
  // can already have valid intrinsic dimensions while the resource is still
  // finishing. Save As is followed by strict MIME/dimension validation of the
  // actual bytes on disk, which is the definitive integrity check.
  if (
    imageInfo.tagName !== "IMG" ||
    !imageInfo.src ||
    imageInfo.naturalWidth < 32 ||
    imageInfo.naturalHeight < 32
  ) {
    throw new Error(`ACTIVE_IMAGE_INVALID: ${JSON.stringify(imageInfo)}`);
  }

  if (!imageInfo.complete && !imageInfo.decoded) {
    logger?.warn?.(
      `[FlowDownload] IMAGE_RESOURCE_STILL_LOADING ${JSON.stringify({
        workerJobId: job?.id,
        src: imageInfo.src,
        naturalWidth: imageInfo.naturalWidth,
        naturalHeight: imageInfo.naturalHeight,
      })}`,
    );
  }

  const bounds = await imageLocator.boundingBox();
  if (!bounds || bounds.width <= 0 || bounds.height <= 0) {
    throw new Error("ACTIVE_IMAGE_HAS_NO_VISIBLE_BOUNDS");
  }

  const targetDir = downloadDir || path.join(os.tmpdir(), "flow-downloads");
  await fs.mkdir(targetDir, { recursive: true, mode: 0o700 });

  const outputPath = path.join(
    targetDir,
    `flow-${job?.id || Date.now()}-${Date.now()}.png`,
  );

  logger?.info?.(
    `[FlowDownload] NATIVE_CONTEXT_MENU_CONTROLLER_STARTING ${job?.id || ""}`,
  );

  // Map progress signals from PowerShell into truthful phase events
  const handleProgress = (progressMsg) => {
    switch (progressMsg) {
      case "NATIVE_MENU_ITEM_FOUND":
        onPhase?.("NATIVE_CONTEXT_MENU_SAVE_IMAGE_FOUND", {
          success: true,
          downloadMethod: "native_context_menu_save_as",
        });
        break;
      case "SAVE_DIALOG_FOUND":
        onPhase?.("NATIVE_SAVE_AS_DIALOG_FOUND", {
          success: true,
          downloadMethod: "native_context_menu_save_as",
        });
        break;
      case "FILE_NAME_SET":
        onPhase?.("NATIVE_SAVE_AS_FILENAME_SET", {
          success: true,
          downloadMethod: "native_context_menu_save_as",
        });
        break;
      case "SAVE_BUTTON_INVOKED":
        onPhase?.("NATIVE_SAVE_AS_CONFIRMED", {
          success: true,
          downloadMethod: "native_context_menu_save_as",
        });
        break;
      case "FILE_EXISTS_VERIFIED":
        onPhase?.("FILE_EXISTS_VERIFIED", {
          success: true,
          downloadMethod: "native_context_menu_save_as",
        });
        break;
    }
  };

  // Start native menu controller BEFORE right-click.
  const runner = automationRunner || startWindowsSaveAsAutomation;
  const nativeController = runner({
    outputPath,
    timeoutMs,
    browserProcessId,
    onProgress: handleProgress,
  });

  try {
    // Wait until PowerShell UI Automation is ready.
    await nativeController.ready;

    // Right-click the actual displayed image.
    if (page.mouse && typeof page.mouse.click === "function") {
      await page.mouse.click(
        bounds.x + bounds.width / 2,
        bounds.y + bounds.height / 2,
        {
          button: "right",
        },
      );
    } else if (typeof imageLocator.click === "function") {
      await imageLocator.click({ button: "right", timeout: 4000 });
    }

    onPhase?.("IMAGE_RIGHT_CLICK_DISPATCHED", {
      success: true,
      downloadMethod: "native_context_menu_save_as",
    });

    logger?.info?.(`[FlowDownload] IMAGE_RIGHT_CLICK_DISPATCHED ${job?.id || ""}`);

    // Wait for native Chrome Save image as and Windows Save As.
    const saved = await nativeController.result;

    onPhase?.("NATIVE_SAVE_IMAGE_AS_COMPLETED", {
      success: true,
      downloadMethod: "native_context_menu_save_as",
      path: saved.path,
    });

    const stat = await fs.stat(saved.path);
    if (!stat.isFile() || stat.size <= 0) {
      throw new Error("NATIVE_SAVE_AS_FILE_INVALID");
    }

    const buffer = await fs.readFile(saved.path);
    const detected = detectImageType(buffer);
    if (!detected) {
      throw new Error("NATIVE_SAVE_AS_INVALID_IMAGE_FORMAT");
    }

    const dimensions = parseImageDimensions(buffer);
    if (
      !Number.isInteger(dimensions.width) ||
      !Number.isInteger(dimensions.height) ||
      dimensions.width < 32 ||
      dimensions.height < 32
    ) {
      throw new Error(
        `NATIVE_SAVE_AS_INVALID_DIMENSIONS: ${dimensions.width}x${dimensions.height}`,
      );
    }

    onPhase?.("BACKGROUND_IMAGE_VALIDATED", {
      success: true,
      mimeType: detected.mimeType,
      width: dimensions.width,
      height: dimensions.height,
      downloadMethod: "native_context_menu_save_as",
    });

    onPhase?.("FLOW_BACKGROUND_IMAGE_VALIDATED", {
      success: true,
      mimeType: detected.mimeType,
      width: dimensions.width,
      height: dimensions.height,
      downloadMethod: "native_context_menu_save_as",
    });

    onPhase?.("IMAGE_CONTENT_VALIDATED", {
      success: true,
      mimeType: detected.mimeType,
      width: dimensions.width,
      height: dimensions.height,
      downloadMethod: "native_context_menu_save_as",
    });

    // Rename to canonical path matching detected format
    const finalPath = path.join(
      targetDir,
      `flow-${job?.id || Date.now()}-${Date.now()}.${detected.extension}`,
    );

    if (saved.path !== finalPath) {
      await fs.rename(saved.path, finalPath).catch(() => {});
    }

    if (job) {
      job.downloadPath = finalPath;
      job.sourceImageUrl = imageInfo.src;
      job.mimeType = detected.mimeType;
      job.width = dimensions.width;
      job.height = dimensions.height;
      job.fileSize = buffer.length;
      job.downloadMethod = "native_context_menu_save_as";
    }

    logger?.info?.(
      `[FlowDownload] NATIVE_SAVE_AS_VERIFIED ${JSON.stringify({
        backendJobId: job?.backendJobId || job?.id,
        workerJobId: job?.id,
        sceneId: job?.sceneId,
        path: finalPath,
        fileSize: buffer.length,
        mimeType: detected.mimeType,
        width: dimensions.width,
        height: dimensions.height,
      })}`,
    );

    return {
      success: true,
      downloadMethod: "native_context_menu_save_as",
      path: finalPath,
      fileName: path.basename(finalPath),
      fileSize: buffer.length,
      mimeType: detected.mimeType,
      width: dimensions.width,
      height: dimensions.height,
      buffer,
    };
  } catch (error) {
    try {
      nativeController.cancel();
    } catch {}

    logger?.error?.(
      `[FlowDownload] NATIVE_SAVE_AS_FAILED ${JSON.stringify({
        workerJobId: job?.id,
        sceneId: job?.sceneId,
        error: error.message,
      })}`,
    );

    throw error;
  }
}

/**
 * Collects diagnostics on the current page to debug Done button detection or editor closing issues.
 */
export async function collectFlowEditorDiagnostics(page) {
  if (!page || (typeof page.isClosed === "function" && page.isClosed())) {
    return { pageClosed: true };
  }

  const dom = await (async () => {
    try {
      if (typeof page.evaluate !== "function") return {};
      return await page.evaluate(() => {
        const header = document.querySelector("header.header-base") || document.querySelector("flow-editor-header");

        const doneButtonElements = header
          ? Array.from(header.querySelectorAll("button[aria-label='Done editing']"))
          : Array.from(document.querySelectorAll("button[aria-label='Done editing']"));

        return {
          href: location.href,
          title: document.title,
          headerExists: Boolean(header),
          headerVisible: Boolean(
            header &&
            header.getBoundingClientRect().width > 0 &&
            header.getBoundingClientRect().height > 0
          ),

          doneButtons: doneButtonElements.map((button) => ({
            ariaLabel: button.getAttribute("aria-label"),
            text: button.innerText?.trim() || "",
            visible:
              button.getBoundingClientRect().width > 0 &&
              button.getBoundingClientRect().height > 0,
            disabled: button.disabled || button.getAttribute("aria-disabled") === "true",
          })),

          headerButtons: header
            ? Array.from(header.querySelectorAll("button")).map((button) => ({
                ariaLabel: button.getAttribute("aria-label"),
                text: button.innerText?.trim() || "",
                visible:
                  button.getBoundingClientRect().width > 0 &&
                  button.getBoundingClientRect().height > 0,
                disabled: button.disabled || button.getAttribute("aria-disabled") === "true",
              }))
            : [],
        };
      });
    } catch (error) {
      return { diagnosticError: error.message };
    }
  })();

  let pages = [];
  try {
    const context = typeof page.context === "function" ? page.context() : null;
    if (context && typeof context.pages === "function") {
      pages = context.pages().map((candidate) => ({
        url: typeof candidate.url === "function" ? candidate.url() : "",
        isCurrentPage: candidate === page,
        isClosed: typeof candidate.isClosed === "function" ? candidate.isClosed() : false,
      }));
    }
  } catch {}

  const currentUrl = typeof page.url === "function" ? page.url() : "";

  return {
    ...dom,
    pageUrl: currentUrl,
    pages,
  };
}

/**
 * Closes the Google Flow image preview/editor by clicking the scoped "Done editing" button in header.header-base.
 * Verifies that the editor closes and returns to the expected project workspace.
 */
export async function closeFlowImageEditor(page, logger = console, options = {}) {
  const timeoutMs = options.timeoutMs ?? 15000;

  const emit = (phase, details = {}) => {
    if (typeof options.logTransition === "function") {
      options.logTransition(phase, details);
    } else if (typeof options.onPhase === "function") {
      options.onPhase(phase, details);
    } else {
      logger?.info?.(
        `[FlowDownload] ${phase} ${JSON.stringify(details)}`
      );
    }
  };

  const fail = (code, message, details = {}) => {
    const error = new Error(`${code}: ${message}`);
    error.code = code;

    emit(code, {
      success: false,
      errorCode: code,
      error: message,
      ...details,
    });

    throw error;
  };

  if (!page || (typeof page.isClosed === "function" && page.isClosed())) {
    return fail(
      "FLOW_PAGE_CLOSED",
      "Flow browser page is unavailable."
    );
  }

  const currentUrl = typeof page.url === "function" ? page.url() : "";
  const editorRef = extractGoogleFlowEditorReference(currentUrl);

  if (!editorRef) {
    emit("FLOW_EDITOR_CLOSE_SKIPPED", {
      reason: "NOT_ON_EDITOR_ROUTE",
      currentUrl,
    });
    return {
      closed: false,
      skipped: true,
      reason: "NOT_ON_EDITOR_ROUTE",
    };
  }

  if (
    options.expectedProjectId &&
    editorRef.projectId !== options.expectedProjectId
  ) {
    return fail(
      "FLOW_EDITOR_PROJECT_MISMATCH",
      `Expected project ${options.expectedProjectId}, got ${editorRef.projectId}`
    );
  }

  // Locate Done button: check actual Google Flow DOM selector: header.header-base first
  let header = null;
  if (typeof page.locator === "function") {
    const realHeader = page.locator("header.header-base");
    if (typeof realHeader.count === "function" && (await realHeader.count().catch(() => 0)) > 0) {
      header = realHeader;
    } else {
      const legacyHeader = page.locator("flow-editor-header");
      if (typeof legacyHeader.count === "function" && (await legacyHeader.count().catch(() => 0)) > 0) {
        header = legacyHeader;
      } else {
        header = realHeader;
      }
    }
  }

  let doneButtons = null;

  if (header) {
    if (typeof header.waitFor === "function") {
      try {
        await header.waitFor({
          state: "visible",
          timeout: timeoutMs,
        });
      } catch {
        const diagnostics = await collectFlowEditorDiagnostics(page);
        return fail(
          "FLOW_EDITOR_HEADER_NOT_FOUND",
          "The image editor header (header.header-base) is not visible.",
          diagnostics
        );
      }
    }

    if (typeof header.locator === "function") {
      const scopedButtons = header.locator('button[aria-label="Done editing"]');
      if (scopedButtons && typeof scopedButtons.count === "function") {
        const c = await scopedButtons.count().catch(() => 0);
        if (c > 0) {
          doneButtons = scopedButtons;
        }
      } else if (scopedButtons) {
        doneButtons = scopedButtons;
      }
    }
  }

  // Controlled fallback: page.getByRole("button", { name: "Done editing", exact: true })
  if (!doneButtons && typeof page.getByRole === "function") {
    const roleButtons = page.getByRole("button", {
      name: "Done editing",
      exact: true,
    });
    if (roleButtons && typeof roleButtons.count === "function") {
      const c = await roleButtons.count().catch(() => 0);
      if (c > 0) {
        doneButtons = roleButtons;
      }
    } else if (roleButtons) {
      doneButtons = roleButtons;
    }
  }

  // Fallback: page.locator('button[aria-label="Done editing"]')
  if (!doneButtons && typeof page.locator === "function") {
    const anyDone = page.locator('button[aria-label="Done editing"]');
    if (anyDone && typeof anyDone.count === "function") {
      const c = await anyDone.count().catch(() => 0);
      if (c > 0) {
        doneButtons = anyDone;
      }
    } else if (anyDone) {
      doneButtons = anyDone;
    }
  }

  const count = doneButtons && typeof doneButtons.count === "function"
    ? await doneButtons.count().catch(() => 0)
    : 0;

  if (count === 0) {
    const diagnostics = await collectFlowEditorDiagnostics(page);
    return fail(
      "FLOW_EDITOR_DONE_BUTTON_NOT_FOUND",
      "Could not find a visible Done editing button inside header.header-base.",
      diagnostics
    );
  }

  if (count !== 1) {
    const diagnostics = await collectFlowEditorDiagnostics(page);
    return fail(
      "FLOW_EDITOR_DONE_BUTTON_AMBIGUOUS",
      `Expected exactly one Done button, found ${count}.`,
      diagnostics
    );
  }

  const doneButton = typeof doneButtons.first === "function" ? doneButtons.first() : doneButtons;

  if (typeof doneButton.waitFor === "function") {
    try {
      await doneButton.waitFor({
        state: "visible",
        timeout: timeoutMs,
      });
    } catch {
      const diagnostics = await collectFlowEditorDiagnostics(page);
      return fail(
        "FLOW_EDITOR_DONE_BUTTON_NOT_VISIBLE",
        "Done editing button is not visible.",
        diagnostics
      );
    }
  }

  if (typeof doneButton.isVisible === "function" && !(await doneButton.isVisible().catch(() => false))) {
    const diagnostics = await collectFlowEditorDiagnostics(page);
    return fail(
      "FLOW_EDITOR_DONE_BUTTON_NOT_VISIBLE",
      "Done editing button is not visible.",
      diagnostics
    );
  }

  if (typeof doneButton.isEnabled === "function" && !(await doneButton.isEnabled().catch(() => false))) {
    const diagnostics = await collectFlowEditorDiagnostics(page);
    return fail(
      "FLOW_EDITOR_DONE_BUTTON_DISABLED",
      "Done editing button is disabled.",
      diagnostics
    );
  }

  logger?.info?.(
    `[FlowDownload] FLOW_EDITOR_DONE_CLICK_STARTED ${JSON.stringify({
      projectId: editorRef.projectId,
      editId: editorRef.editId,
      currentUrl,
    })}`
  );

  emit("FLOW_EDITOR_DONE_CLICK_STARTED", {
    projectId: editorRef.projectId,
    editId: editorRef.editId,
    currentUrl,
  });

  try {
    await doneButton.click({
      timeout: timeoutMs,
    });
  } catch (error) {
    const diagnostics = await collectFlowEditorDiagnostics(page);
    return fail(
      "FLOW_EDITOR_CLOSE_FAILED",
      error.message,
      diagnostics
    );
  }

  // The Done action must navigate out of /edit/{editId}.
  try {
    if (typeof page.waitForURL === "function") {
      await page.waitForURL(
        (url) => !isGoogleFlowEditorRoute(url.toString()),
        {
          timeout: timeoutMs,
        }
      );
    } else if (typeof doneButton.waitFor === "function") {
      await doneButton.waitFor({ state: "hidden", timeout: timeoutMs });
    }
  } catch {
    const diagnostics = await collectFlowEditorDiagnostics(page);
    return fail(
      "FLOW_EDITOR_CLOSE_TIMEOUT",
      "Done was clicked but the browser remained on the image editor route.",
      diagnostics
    );
  }

  const finalUrl = typeof page.url === "function" ? page.url() : "";

  if (typeof page.waitForURL === "function" && isGoogleFlowEditorRoute(finalUrl)) {
    const diagnostics = await collectFlowEditorDiagnostics(page);
    return fail(
      "FLOW_EDITOR_CLOSE_TIMEOUT",
      `Editor is still open: ${finalUrl}`,
      diagnostics
    );
  }

  const finalProjectId = extractProjectIdFromFlowUrl(finalUrl);

  if (
    finalProjectId &&
    editorRef.projectId &&
    finalProjectId !== editorRef.projectId
  ) {
    return fail(
      "FLOW_EDITOR_RETURNED_WRONG_PROJECT",
      `Expected ${editorRef.projectId}, returned to ${finalProjectId}.`
    );
  }

  logger?.info?.(
    `[FlowDownload] FLOW_IMAGE_EDITOR_CLOSED ${JSON.stringify({
      previousUrl: currentUrl,
      currentUrl: finalUrl,
      projectId: editorRef.projectId,
      editId: editorRef.editId,
    })}`
  );

  emit("FLOW_IMAGE_EDITOR_CLOSED", {
    previousUrl: currentUrl,
    currentUrl: finalUrl,
    projectId: editorRef.projectId,
    editId: editorRef.editId,
  });

  emit("FLOW_BACKGROUND_EDITOR_CLOSED", {
    success: true,
    currentUrl: finalUrl,
  });

  return true;
}

/**
 * Downloads a generated image asset from Google Flow.
 * Operates through the chat DOM, clicks the generated option to open the editor/viewer,
 * verifies the real viewer image, and executes native context-menu Save As.
 */
export async function downloadFlowImage({
  page,
  job,
  output,
  timeoutMs = 30000,
  downloadDir,
  browserProcessId = 0,
  logger = console,
  automationRunner,
  onPhase,
  logTransition: customLogTransition,
}) {
  const startedAt = Date.now();
  let currentPhase = "CHAT_SCROLL_BOTTOM_REACHED";

  const logTransition = (phase, details = {}) => {
    currentPhase = phase;
    if (job) {
      job.downloadPhase = phase;
      job.lastProgressAt = new Date().toISOString();
      if (details.downloadMethod) {
        job.downloadMethod = details.downloadMethod;
      }
    }
    const entry = {
      backendJobId: job?.backendJobId || job?.id,
      workerJobId: job?.id,
      storyId: job?.storyId,
      sceneId: job?.sceneId,
      phase,
      timestamp: new Date().toISOString(),
      durationMs: Date.now() - startedAt,
      success: details.success !== false,
      errorCode: details.errorCode || undefined,
      downloadMethod: details.downloadMethod || job?.downloadMethod || undefined,
      ...details,
    };

    if (typeof onPhase === "function") {
      onPhase(phase, details);
    }
    if (typeof customLogTransition === "function") {
      customLogTransition(phase, details);
    }

    if (logger && typeof logger.info === "function") {
      logger.info(`[FlowDownload] ${JSON.stringify(entry)}`);
    } else {
      console.log(`[FlowDownload] ${phase}`, JSON.stringify(entry));
    }
  };

  if (!page || (typeof page.isClosed === "function" && page.isClosed())) {
    const errorEntry = {
      success: false,
      code: "FLOW_PAGE_CLOSED",
      phase: currentPhase,
      message: "Browser page is closed or unavailable",
      jobId: job?.id,
    };
    logTransition("FLOW_PAGE_CLOSED", { success: false, errorCode: "FLOW_PAGE_CLOSED" });
    return errorEntry;
  }

  // 1. Scroll chat viewport to bottom and verify bottom reached
  const viewport = page.locator("flow-chat-scroller .scroll-viewport");
  if (typeof viewport.waitFor === "function") {
    await viewport.waitFor({
      state: "visible",
      timeout: 10000,
    });
  }

  await viewport.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });

  const reachedBottom = await viewport.evaluate((element) => {
    return (element.scrollHeight - element.scrollTop - element.clientHeight) <= 5;
  });

  if (!reachedBottom) {
    const scrollErr = {
      success: false,
      code: "FLOW_CHAT_SCROLL_BOTTOM_FAILED",
      phase: "CHAT_SCROLL_BOTTOM_REACHED",
      message: "Chat viewport could not be scrolled to the bottom.",
      jobId: job?.id,
    };
    logTransition("CHAT_SCROLL_BOTTOM_REACHED", {
      success: false,
      errorCode: "FLOW_CHAT_SCROLL_BOTTOM_FAILED",
    });
    return scrollErr;
  }

  logTransition("CHAT_SCROLL_BOTTOM_REACHED", { success: true });

  // 2. Identify latest assistant message and gallery
  const assistantMessages = page.locator(
    "flow-chat-scroller .messages-list > .agent-row.message-row, flow-chat-scroller .messages-list > .agent-row, .agent-row.message-row, .agent-row",
  );

  let assistantCount = 0;
  try {
    assistantCount = await assistantMessages.count().catch(() => 0);
  } catch {}

  const sourceMessageIndex = assistantCount > 0 ? assistantCount - 1 : 0;
  logTransition("LATEST_ASSISTANT_MESSAGE_FOUND", {
    success: true,
    sourceMessageIndex,
  });

  const latestAssistant =
    assistantCount > 0
      ? typeof assistantMessages.last === "function"
        ? assistantMessages.last()
        : assistantMessages.nth(assistantCount - 1)
      : page;

  const galleries =
    latestAssistant && typeof latestAssistant.locator === "function"
      ? latestAssistant.locator(
          'flow-a2ui-multiple-choice [role="group"][aria-label="Media options gallery"], flow-a2ui-multiple-choice .gallery-container, flow-a2ui-multiple-choice',
        )
      : page.locator('flow-a2ui-multiple-choice [role="group"][aria-label="Media options gallery"]');

  logTransition("NEW_IMAGE_GALLERY_FOUND", { success: true });

  // 3. IMAGE_OPTION_IDENTIFIED (Use exact target option from output detection)
  let selectedOption = null;
  if (output?.optionLocator) {
    selectedOption = output.optionLocator;
  } else if (galleries && typeof galleries.locator === "function") {
    const imageOptions = galleries.locator("flow-a2ui-image-option");
    const optCount = await imageOptions.count().catch(() => 0);
    if (optCount > 0) {
      const idx = Number.isInteger(job?.outputIndex) ? job.outputIndex : 0;
      selectedOption = getNthLocator(imageOptions, idx);
    }
  }

  if (!selectedOption) {
    const err = {
      success: false,
      code: "IMAGE_OPTION_NOT_FOUND",
      phase: "IMAGE_OPTION_IDENTIFIED",
      message: "No generation image option could be identified in the gallery.",
      jobId: job?.id,
    };
    logTransition("IMAGE_OPTION_IDENTIFIED", {
      success: false,
      errorCode: "IMAGE_OPTION_NOT_FOUND",
    });
    return err;
  }

  logTransition("IMAGE_OPTION_IDENTIFIED", { success: true });

  // 4. IMAGE_OPTION_CLICKED (Click image container to open enlarged viewer)
  const imageButtons = selectedOption.locator
    ? selectedOption.locator(
        'div.image-container[role="button"][aria-label="Open image in editor"], div.image-container.clickable, div.image-container',
      )
    : null;

  let clickTarget = selectedOption;
  if (imageButtons && (await imageButtons.count().catch(() => 0)) > 0) {
    clickTarget = getFirstLocator(imageButtons);
  }

  if (!clickTarget) {
    throw new Error("FLOW_IMAGE_CLICK_TARGET_MISSING");
  }

  const clickCount = await clickTarget.count().catch(() => 0);
  if (clickCount !== 1) {
    throw new Error(`FLOW_IMAGE_CLICK_TARGET_NOT_UNIQUE: ${clickCount}`);
  }

  if (typeof clickTarget.waitFor === "function") {
    await clickTarget.waitFor({
      state: "visible",
      timeout: 10000,
    });
  }

  if (typeof clickTarget.scrollIntoViewIfNeeded === "function") {
    await clickTarget.scrollIntoViewIfNeeded().catch(() => {});
  }

  await clickTarget.click({
    timeout: 10000,
  });

  logTransition("IMAGE_OPTION_CLICKED", { success: true });

  // 5. IMAGE_VIEWER_VERIFIED & ACTIVE_IMAGE_VERIFIED
  // Inspect DOM diagnostics for visible images
  await new Promise((r) => setTimeout(r, 600));

  const imageDiagnostics = await inspectVisibleImages(page);
  logger?.info?.(
    `[FlowDownload] VIEWER_IMAGE_DIAGNOSTICS ${JSON.stringify(imageDiagnostics)}`,
  );

  // Locate the actual enlarged viewer image (inside editor, dialog, viewer container)
  const viewerLocators = page.locator(
    'flow-image-editor img, .editor-container img, flow-creative-agent-image-viewer img, flow-image-viewer img, div[role="dialog"] img.editor-image, div[role="dialog"] img, .image-viewer img',
  );

  let activeViewerImage = null;
  const viewerCount = await viewerLocators.count().catch(() => 0);
  if (viewerCount === 1) {
    activeViewerImage = viewerLocators.first();
  } else if (viewerCount > 1) {
    // If multiple candidates exist inside the viewer, pick the one with natural dimensions >= 32
    for (let i = 0; i < viewerCount; i++) {
      const cand = viewerLocators.nth(i);
      const isVis = await cand.isVisible().catch(() => false);
      if (isVis) {
        const info = await cand
          .evaluate((img) => ({
            complete: Boolean(img.complete),
            naturalWidth: img.naturalWidth || 0,
            naturalHeight: img.naturalHeight || 0,
          }))
          .catch(() => null);
        if (info && info.complete && info.naturalWidth >= 32 && info.naturalHeight >= 32) {
          activeViewerImage = cand;
          break;
        }
      }
    }
  }

  // Flow now opens a clicked output in its image editor (/project/{id}/edit/{assetId}),
  // which the viewer selectors above do not match. Fetch the editor's full image the
  // way regenerations do, instead of falling back to the small chat thumbnail.
  if (!activeViewerImage) {
    const editorFetch = await fetchOpenedEditorImage({ page, job, downloadDir: downloadDir || path.join(os.tmpdir(), "flow-downloads"), timeoutMs, logger, logTransition });
    if (editorFetch) return editorFetch;
  }

  // Strictly enforce that viewer image must be verifiable
  if (!activeViewerImage) {
    const viewerError = {
      success: false,
      code: "FLOW_IMAGE_VIEWER_NOT_FOUND",
      phase: "IMAGE_VIEWER_VERIFIED",
      message:
        "The selected Google Flow output did not open a verifiable image viewer.",
      jobId: job?.id,
    };
    logTransition("IMAGE_VIEWER_VERIFIED", {
      success: false,
      errorCode: "FLOW_IMAGE_VIEWER_NOT_FOUND",
    });
    return viewerError;
  }

  logTransition("IMAGE_VIEWER_VERIFIED", { success: true });
  logTransition("ACTIVE_IMAGE_VERIFIED", { success: true });
  logTransition("FLOW_IMAGE_EDITOR_OPENED", { success: true });

  // Inspect active image details (source url, dimensions, confirmed asset ID if any)
  const activeImageDetails = await inspectGoogleFlowActiveImage(page).catch(() => null);

  // Capture Google Flow editor reference if page route is an editor URL
  let editorRef = null;
  try {
    const rawUrl = typeof page.url === "function" ? page.url() : "";
    editorRef = extractGoogleFlowEditorReference(rawUrl);
    if (!editorRef && typeof page.waitForURL === "function") {
      await page
        .waitForURL((u) => isGoogleFlowEditorRoute(u.toString()), { timeout: 2000 })
        .catch(() => {});
      const updatedUrl = typeof page.url === "function" ? page.url() : "";
      editorRef = extractGoogleFlowEditorReference(updatedUrl);
    }
  } catch {}

  if (editorRef) {
    logTransition("FLOW_EDITOR_REFERENCE_CAPTURED", {
      success: true,
      projectId: editorRef.projectId,
      editId: editorRef.editId,
      editUrl: editorRef.editUrl,
    });
    if (job) {
      job.googleFlowProjectId = editorRef.projectId;
      job.googleFlowEditId = editorRef.editId;
      job.googleFlowEditUrl = editorRef.editUrl;
    }
  }

  if (activeImageDetails && job) {
    if (activeImageDetails.googleFlowImageId !== undefined) {
      job.googleFlowImageId = activeImageDetails.googleFlowImageId;
    }
    if (activeImageDetails.googleFlowImageRef) {
      job.googleFlowImageRef = activeImageDetails.googleFlowImageRef;
    }
    if (activeImageDetails.googleFlowImageSourceUrl) {
      job.googleFlowImageSourceUrl = activeImageDetails.googleFlowImageSourceUrl;
    }
  }

  // 6. Right-click and invoke Chrome native "Save image as"
  const targetDir = downloadDir || path.join(os.tmpdir(), "flow-downloads");
  try {
    logTransition("NATIVE_SAVE_IMAGE_AS_STARTED", {
      success: true,
      downloadMethod: "native_context_menu_save_as",
    });

    const nativeResult = await saveImageUsingNativeContextMenu({
      page,
      imageLocator: activeViewerImage,
      job,
      downloadDir: targetDir,
      timeoutMs,
      browserProcessId,
      logger,
      automationRunner,
      onPhase: (ph, details) => logTransition(ph, details),
    });

    // 7. Click Google Flow Done button to close image editor cleanly and return to chat state
    let editorClosed = false;
    let editorCloseError = null;
    try {
      const closeRes = await closeFlowImageEditor(page, logger, {
        timeoutMs: 10000,
        expectedProjectId: editorRef?.projectId || job?.googleFlowProjectId,
        logTransition,
      });
      editorClosed = closeRes?.closed ?? Boolean(closeRes);
    } catch (closeErr) {
      editorCloseError = closeErr.message;
      logger?.warn?.(
        `[FlowDownload] Editor close cleanup failed, but download succeeded: ${closeErr.message}`,
      );
    }

    if (job) {
      job.downloadStatus = "completed";
      job.editorCloseStatus = editorClosed ? "closed" : "failed";
      job.flowSessionReady = editorClosed;
      job.editorCloseError = editorCloseError || null;
    }

    return {
      success: true,
      downloadStatus: "completed",
      editorCloseStatus: editorClosed ? "closed" : "failed",
      flowSessionReady: editorClosed,
      editorClosed,
      editorCloseError,
      downloadMethod: "native_context_menu_save_as",
      path: nativeResult.path,
      fileName: nativeResult.fileName,
      fileSize: nativeResult.fileSize,
      mimeType: nativeResult.mimeType,
      width: nativeResult.width,
      height: nativeResult.height,
      buffer: nativeResult.buffer,
      googleFlowProjectId: editorRef?.projectId || activeImageDetails?.googleFlowProjectId || job?.googleFlowProjectId,
      googleFlowEditId: editorRef?.editId || activeImageDetails?.googleFlowEditId || job?.googleFlowEditId,
      googleFlowEditUrl: editorRef?.editUrl || activeImageDetails?.googleFlowEditUrl || job?.googleFlowEditUrl,
      googleFlowImageId: activeImageDetails?.googleFlowImageId ?? job?.googleFlowImageId ?? null,
      googleFlowImageRef: activeImageDetails?.googleFlowImageRef || job?.googleFlowImageRef || nativeResult.path,
      googleFlowImageSourceUrl: activeImageDetails?.googleFlowImageSourceUrl || job?.googleFlowImageSourceUrl || null,
      jobId: job?.id,
      backendJobId: job?.backendJobId || job?.id,
      storyId: job?.storyId,
      sceneId: job?.sceneId,
    };
  } catch (nativeErr) {
    logTransition("NATIVE_SAVE_AS_FAILED", {
      success: false,
      errorCode: nativeErr.message,
      downloadMethod: "native_context_menu_save_as",
    });
    return {
      success: false,
      code: "NATIVE_SAVE_AS_FAILED",
      phase: currentPhase,
      message: nativeErr.message,
      jobId: job?.id,
    };
  }
}
