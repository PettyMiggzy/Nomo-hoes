import "server-only";
import { GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { parseSingleRange } from "@/lib/httpRange";

export function objectStorageReady(): boolean {
  return Boolean(process.env.NEON_S3_ENDPOINT && process.env.NEON_S3_REGION && process.env.NEON_S3_BUCKET &&
    process.env.NEON_S3_ACCESS_KEY_ID && process.env.NEON_S3_SECRET_ACCESS_KEY);
}

function storage() {
  if (!objectStorageReady()) throw new Error("Object storage is not configured");
  const client = new S3Client({
    endpoint: process.env.NEON_S3_ENDPOINT!, region: process.env.NEON_S3_REGION!, forcePathStyle: true,
    credentials: { accessKeyId: process.env.NEON_S3_ACCESS_KEY_ID!, secretAccessKey: process.env.NEON_S3_SECRET_ACCESS_KEY! },
  });
  return { client, bucket: process.env.NEON_S3_BUCKET! };
}

export async function putPrivateObject(key: string, data: Buffer, contentType: string): Promise<void> {
  const { client, bucket } = storage();
  await client.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: data, ContentType: contentType }));
}

export async function servePrivateObject(key: string, request: Request): Promise<Response> {
  const { client, bucket } = storage();
  const head = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
  const size = Number(head.ContentLength ?? 0);
  const requested = request.headers.get("range");
  let range: string | undefined;
  let start = 0;
  let end = size - 1;
  if (requested) {
    const parsed = parseSingleRange(requested, size);
    if (!parsed) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    ({ start, end } = parsed);
    range = `bytes=${start}-${end}`;
  }
  const object = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key, Range: range }));
  const bytes = new Uint8Array(await object.Body!.transformToByteArray());
  const headers: Record<string, string> = {
    "Content-Type": object.ContentType ?? head.ContentType ?? "application/octet-stream",
    "Content-Length": String(bytes.length), "Accept-Ranges": "bytes", "X-Content-Type-Options": "nosniff",
    "Cache-Control": "private, no-store",
  };
  if (range) headers["Content-Range"] = `bytes ${start}-${end}/${size}`;
  return new Response(bytes, { status: range ? 206 : 200, headers });
}
