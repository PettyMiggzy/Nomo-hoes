import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isGuestWallet } from "@/lib/address";
import { getCreator, setCreatorAvatar } from "@/lib/creatorProfile";
import { makeAvatar } from "@/lib/teaser";
import { normalizeWallet } from "@/lib/address";
import { objectStorageReady, putPrivateObject } from "@/lib/objectStorage";
import { limitedFormData, UploadTooLarge } from "@/lib/limitedUpload";

export const runtime = "nodejs";

const MAX_BYTES = 4 * 1024 * 1024;

// multipart: avatar (image). Resized to a 256px square before storing.
export async function POST(request: Request) {
  const session = await getSession();
  if (!session || session.owner) return NextResponse.json({ error: "Sign in with a wallet" }, { status: 401 });
  if (isGuestWallet(session.wallet)) return NextResponse.json({ error: "Guest accounts can't use creator features" }, { status: 403 });
  if (!(await getCreator(session.wallet))) return NextResponse.json({ error: "Create your creator profile first" }, { status: 400 });
  if (!objectStorageReady()) return NextResponse.json({ error: "Uploads are unavailable right now." }, { status: 503 });

  let form: FormData;
  try { form = await limitedFormData(request, MAX_BYTES + 64 * 1024); }
  catch (error) {
    return NextResponse.json({ error: error instanceof UploadTooLarge ? "Image must be under 4MB" : "Invalid upload" },
      { status: error instanceof UploadTooLarge ? 413 : 400 });
  }
  const file = form.get("avatar");
  if (!(file instanceof File) || !file.type.startsWith("image/")) {
    return NextResponse.json({ error: "Upload an image" }, { status: 400 });
  }
  if (file.size > MAX_BYTES) return NextResponse.json({ error: "Image must be under 4MB" }, { status: 400 });

  let avatar: Buffer;
  try {
    avatar = await makeAvatar(Buffer.from(await file.arrayBuffer()));
  } catch {
    return NextResponse.json({ error: "Couldn't read that image" }, { status: 400 });
  }
  await putPrivateObject(`creator-avatars/${normalizeWallet(session.wallet)}.webp`, avatar, "image/webp");
  const avatarUrl = `/api/creator/avatar/media/${normalizeWallet(session.wallet)}?v=${Date.now()}`;
  await setCreatorAvatar(session.wallet, avatarUrl);
  return NextResponse.json({ avatarUrl });
}
