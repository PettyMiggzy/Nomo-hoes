import { randomUUID } from "node:crypto";
import sharp, { type Metadata } from "sharp";
import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { storeAdMedia, type AdMediaType } from "@/lib/ads";
import { limitedFormData, UploadTooLarge } from "@/lib/limitedUpload";
import { inspectMp4 } from "@/lib/mp4Safety";

export const runtime = "nodejs";

const IMAGE_MAX = 5 * 1024 * 1024;
const VIDEO_MAX = 8 * 1024 * 1024;
const MIN_WIDTH = 800;
const MIN_HEIGHT = 600;
const ASPECT = 4 / 3;

function hasPrefix(data: Buffer, values: number[]): boolean {
  return values.every((value, index) => data[index] === value);
}

function sniffImageType(data: Buffer): { type: AdMediaType; contentType: string } | null {
  if (hasPrefix(data, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return { type: "image", contentType: "image/png" };
  }
  if (data.length >= 3 && hasPrefix(data, [0xff, 0xd8, 0xff])) {
    return { type: "image", contentType: "image/jpeg" };
  }
  if (data.length >= 12 && data.toString("ascii", 0, 4) === "RIFF" && data.toString("ascii", 8, 12) === "WEBP") {
    return { type: "image", contentType: "image/webp" };
  }
  return null;
}

function isFourByThree(width: number, height: number): boolean {
  return Math.abs(width / height - ASPECT) <= 0.01;
}

export async function POST(request: Request) {
  const session = await getSession();
  if (!session || session.owner) {
    return NextResponse.json({ error: "Sign in with a wallet to upload an ad" }, { status: 401 });
  }

  let form: FormData;
  try {
    form = await limitedFormData(request, VIDEO_MAX + 64 * 1024);
  } catch (error) {
    if (error instanceof UploadTooLarge) return NextResponse.json({ error: "Upload exceeds the 8 MB video limit." }, { status: 413 });
    return NextResponse.json({ error: "Choose an image or MP4 clip to upload." }, { status: 400 });
  }
  const file = form.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Choose an image or MP4 clip to upload." }, { status: 400 });
  }

  if (file.size > VIDEO_MAX) return NextResponse.json({ error: "Upload exceeds the 8 MB video limit." }, { status: 413 });
  const bytes = Buffer.from(await file.arrayBuffer());
  const image = sniffImageType(bytes);
  if (image) {
    if (bytes.length > IMAGE_MAX) {
      return NextResponse.json({ error: "Images must be 5 MB or smaller." }, { status: 413 });
    }
    let metadata: Metadata;
    try {
      metadata = await sharp(bytes, { limitInputPixels: 40_000_000 }).metadata();
    } catch {
      return NextResponse.json({ error: "That image file is damaged or can't be read." }, { status: 400 });
    }
    let width = metadata.width ?? 0;
    let height = metadata.height ?? 0;
    if (metadata.orientation && metadata.orientation >= 5 && metadata.orientation <= 8) [width, height] = [height, width];
    if (width < MIN_WIDTH || height < MIN_HEIGHT) {
      return NextResponse.json({ error: "Images must be at least 800 × 600 pixels." }, { status: 400 });
    }
    if (!isFourByThree(width, height)) {
      return NextResponse.json({ error: "Images must use a 4:3 shape." }, { status: 400 });
    }

    let normalized: Buffer;
    try {
      normalized = await sharp(bytes, { limitInputPixels: 40_000_000 })
        .rotate()
        .resize(1200, 900, { fit: "cover" })
        .webp({ quality: 84 })
        .toBuffer();
    } catch {
      return NextResponse.json({ error: "That image couldn't be processed. Try another file." }, { status: 400 });
    }
    const stored = await storeAdMedia(session.wallet, randomUUID(), "image", "image/webp", normalized);
    if (!stored.id) {
      return NextResponse.json({ error: "You can have up to 3 unpaid uploads at a time. Submit one or wait 24 hours." }, { status: 429 });
    }
    return NextResponse.json({ mediaId: stored.id, mediaType: "image", contentType: "image/webp" });
  }

  if (bytes.length < 12 || bytes.toString("ascii", 4, 8) !== "ftyp") {
    return NextResponse.json({ error: "Use a PNG, JPG, WebP image or an MP4 video file." }, { status: 415 });
  }
  if (bytes.length > VIDEO_MAX) {
    return NextResponse.json({ error: "MP4 clips must be 8 MB or smaller." }, { status: 413 });
  }
  const video = inspectMp4(bytes);
  if (!video) {
    return NextResponse.json({ error: "MP4 clips must contain a valid H.264 video track." }, { status: 415 });
  }
  if (!isFourByThree(video.width, video.height)) return NextResponse.json({ error: "MP4 clips must use a 4:3 shape." }, { status: 400 });
  if (video.durationSeconds > 10) return NextResponse.json({ error: "MP4 clips must be 10 seconds or shorter." }, { status: 400 });
  const stored = await storeAdMedia(session.wallet, randomUUID(), "video", "video/mp4", bytes);
  if (!stored.id) {
    return NextResponse.json({ error: "You can have up to 3 unpaid uploads at a time. Submit one or wait 24 hours." }, { status: 429 });
  }
  return NextResponse.json({ mediaId: stored.id, mediaType: "video", contentType: "video/mp4" });
}
