import sharp from "sharp";

export async function matchesMediaBytes(bytes: Buffer, mime: string): Promise<boolean> {
  if (!bytes.length) return false;
  if (mime === "video/mp4") {
    return bytes.length >= 12 && bytes.toString("ascii", 4, 8) === "ftyp";
  }
  if (mime === "video/webm") {
    return bytes.length >= 4 && bytes.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
  }
  const expected = mime === "image/jpeg" ? "jpeg" : mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : null;
  if (!expected) return false;
  try {
    const metadata = await sharp(bytes, { failOn: "error" }).metadata();
    return metadata.format === expected && Boolean(metadata.width && metadata.height);
  } catch { return false; }
}
