import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getToolJob } from "@/lib/creatorTools";
import { servePrivateObject } from "@/lib/objectStorage";

export const runtime = "nodejs";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { id } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Invalid job." }, { status: 400 });
  const job = await getToolJob(id);
  if (!job || job.status !== "ready" || !job.mediaKey || (!session.owner && job.wallet !== session.wallet)) {
    return NextResponse.json({ error: "Media not available." }, { status: 404 });
  }
  return servePrivateObject(job.mediaKey, request);
}
