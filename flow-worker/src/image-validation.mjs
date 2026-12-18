export function detectImageType(buffer) {
  if (!Buffer.isBuffer(buffer)) return null;

  if (
    buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return { mimeType: "image/png", extension: "png" };
  }

  if (
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return { mimeType: "image/jpeg", extension: "jpg" };
  }

  if (
    buffer.length >= 12 &&
    buffer.toString("ascii", 0, 4) === "RIFF" &&
    buffer.toString("ascii", 8, 12) === "WEBP"
  ) {
    return { mimeType: "image/webp", extension: "webp" };
  }

  return null;
}

export function detectMediaType(buffer) {
  const img = detectImageType(buffer);
  if (img) return { ...img, kind: "image" };
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;

  if (/^GIF8[79]a/.test(buffer.toString("latin1", 0, 6))) {
    return { mimeType: "image/gif", extension: "gif", kind: "animated_image" };
  }
  if (
    buffer.readUInt32BE(0) === 0x1a45dfa3 &&
    buffer.subarray(0, 4096).includes("webm")
  ) {
    return { mimeType: "video/webm", extension: "webm", kind: "video" };
  }
  if (buffer.toString("latin1", 4, 8) === "ftyp") {
    return { mimeType: "video/mp4", extension: "mp4", kind: "video" };
  }
  return null;
}

export function parseImageDimensions(buffer) {
  if (!Buffer.isBuffer(buffer)) return { width: 0, height: 0 };
  try {
    // PNG (IHDR chunk at byte 16 & 20)
    if (
      buffer.length >= 24 &&
      buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    ) {
      return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
    }
    // JPEG (SOF0/SOF2 marker)
    if (buffer.length >= 4 && buffer[0] === 0xff && buffer[1] === 0xd8) {
      let offset = 2;
      while (offset < buffer.length - 8) {
        if (buffer[offset] !== 0xff) break;
        const marker = buffer[offset + 1];
        if (marker === 0xc0 || marker === 0xc2) {
          return { height: buffer.readUInt16BE(offset + 5), width: buffer.readUInt16BE(offset + 7) };
        }
        const len = buffer.readUInt16BE(offset + 2);
        offset += 2 + len;
      }
    }
    // WebP (VP8 lossy, VP8L lossless, VP8X extended)
    if (
      buffer.length >= 30 &&
      buffer.toString("ascii", 0, 4) === "RIFF" &&
      buffer.toString("ascii", 8, 12) === "WEBP"
    ) {
      const format = buffer.toString("ascii", 12, 16);
      if (format === "VP8 " && buffer.length >= 30) {
        const width = buffer.readUInt16LE(26) & 0x3fff;
        const height = buffer.readUInt16LE(28) & 0x3fff;
        if (width > 0 && height > 0) return { width, height };
      } else if (format === "VP8L" && buffer.length >= 25) {
        const b0 = buffer[21];
        const b1 = buffer[22];
        const b2 = buffer[23];
        const b3 = buffer[24];
        const width = 1 + (((b1 & 0x3f) << 8) | b0);
        const height = 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6));
        if (width > 0 && height > 0) return { width, height };
      } else if (format === "VP8X" && buffer.length >= 30) {
        const width = 1 + buffer.readUIntLE(24, 3);
        const height = 1 + buffer.readUIntLE(27, 3);
        if (width > 0 && height > 0) return { width, height };
      }
    }
  } catch {}
  return { width: 0, height: 0 };
}

export function safeFilename(value, fallback = "flow-image") {
  const rawName = String(value || fallback);
  const basename = rawName.split("/").pop().split(String.fromCharCode(92)).pop() || fallback;
  const name = basename
    .replace(/[:*?"<>|\u0000-\u001f]/g, "-")
    .replace(/^\.+/, "")
    .slice(0, 100);

  return name || fallback;
}
