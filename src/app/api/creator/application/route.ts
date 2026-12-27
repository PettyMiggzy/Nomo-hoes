import { NextResponse } from "next/server";
import sharp from "sharp";
import { getSession } from "@/lib/auth";
import { isGuestWallet } from "@/lib/address";
import { creatorProfile, submitApplication } from "@/lib/creatorPhase2";

export const runtime = "nodejs";
const MAX_DOCUMENT = 5 * 1024 * 1024;

export async function GET() {
  const session = await getSession();
  if (!session || session.owner || isGuestWallet(session.wallet)) return NextResponse.json({ error: "Wallet sign-in required" }, { status: 401 });
  return NextResponse.json({ application: await creatorProfile(session.wallet) });
}

export async function POST(request: Request) {
  const session = await getSession();
  if (!session || session.owner || isGuestWallet(session.wallet)) return NextResponse.json({ error: "Wallet sign-in required" }, { status: 401 });
  const existing = await creatorProfile(session.wallet);
  if (existing?.verificationStatus === "approved" || existing?.verificationStatus === "suspended") {
    return NextResponse.json({ error: "This account cannot submit another application" }, { status: 409 });
  }
  const form = await request.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: "Invalid form" }, { status: 400 });
  const displayName = String(form.get("displayName") ?? "").trim();
  const bio = String(form.get("bio") ?? "").trim();
  const slug = String(form.get("slug") ?? "").trim().toLowerCase();
  const legalName = String(form.get("legalName") ?? "").trim();
  const birthDate = String(form.get("birthDate") ?? "");
  const document = form.get("document");
  if (!displayName || displayName.length > 40 || bio.length > 500 || !/^[a-z0-9][a-z0-9-]{2,39}$/.test(slug) ||
      !legalName || legalName.length > 100 || !(document instanceof File) || document.size < 100 || document.size > MAX_DOCUMENT ||
      form.get("terms") !== "true" || form.get("ownership") !== "true" || form.get("consent") !== "true") {
    return NextResponse.json({ error: "Complete the form, agreements, and ID upload (max 5 MB)" }, { status: 400 });
  }
  const date = new Date(`${birthDate}T00:00:00Z`);
  const ageCutoff = new Date();
  ageCutoff.setUTCFullYear(ageCutoff.getUTCFullYear() - 18);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birthDate) || Number.isNaN(date.getTime()) ||
      date.toISOString().slice(0, 10) !== birthDate || date > ageCutoff) {
    return NextResponse.json({ error: "Applicants must be 18 or older" }, { status: 400 });
  }
  const bytes = Buffer.from(await document.arrayBuffer());
  try {
    const metadata = await sharp(bytes).metadata();
    if (!["jpeg", "png", "webp"].includes(metadata.format ?? "")) throw new Error("type");
    const application = await submitApplication(session.wallet, {
      displayName, bio, slug, legalName, birthDate,
      documentType: `image/${metadata.format === "jpeg" ? "jpeg" : metadata.format}`,
      document: bytes,
    });
    return NextResponse.json({ application });
  } catch (error) {
    if (error instanceof Error && /unique|duplicate/i.test(error.message)) return NextResponse.json({ error: "Storefront URL is already taken" }, { status: 409 });
    return NextResponse.json({ error: "Could not accept that ID image" }, { status: 400 });
  }
}
