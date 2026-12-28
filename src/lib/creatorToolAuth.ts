import { getSession } from "@/lib/auth";
import { isGuestWallet } from "@/lib/address";
import { getCreator } from "@/lib/creatorProfile";
import { consumeGuestRateLimit, requestClientIp } from "@/lib/guestAuth";

export async function creatorToolWallet(request: Request, kind: "voice" | "video"):
  Promise<{ wallet: string } | { error: string; status: number }> {
  const session = await getSession();
  if (!session || session.owner || isGuestWallet(session.wallet)) {
    return { error: "Sign in with a creator wallet.", status: 401 };
  }
  const creator = await getCreator(session.wallet);
  if (!creator || creator.status !== "verified") return { error: "Creator verification is required.", status: 403 };
  const limit = kind === "video" ? 3 : 10;
  if (!(await consumeGuestRateLimit(`creator-${kind}-wallet`, session.wallet, limit, 60)) ||
      !(await consumeGuestRateLimit(`creator-${kind}-ip`, requestClientIp(request), limit * 2, 60))) {
    return { error: "Too many requests. Try again later.", status: 429 };
  }
  return { wallet: session.wallet };
}
