import { neon } from "@neondatabase/serverless";

function db() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not configured");
  return neon(url);
}

export const MAX_DRAFTS = 3;
export const MINT_PRICE_USD = 20;

let ready: Promise<void> | null = null;
function ensure(): Promise<void> {
  if (!ready) {
    ready = (async () => {
      const sql = db();
      await sql`
        CREATE TABLE IF NOT EXISTS community_girls (
          id TEXT PRIMARY KEY,
          creator_wallet TEXT NOT NULL,
          name TEXT NOT NULL,
          tagline TEXT NOT NULL DEFAULT '',
          persona TEXT NOT NULL DEFAULT '',
          look_prompt TEXT NOT NULL DEFAULT '',
          voice_id TEXT NOT NULL DEFAULT 'Jessica',
          voice_profile TEXT NOT NULL DEFAULT '',
          seed INTEGER NOT NULL DEFAULT 1,
          status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','live')),
          mint_tx TEXT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          published_at TIMESTAMPTZ
        )`;
      await sql`CREATE INDEX IF NOT EXISTS community_girls_creator ON community_girls (creator_wallet)`;
      await sql`CREATE INDEX IF NOT EXISTS community_girls_live ON community_girls (status, published_at DESC)`;
    })().catch((e) => { ready = null; throw e; });
  }
  return ready;
}

export type DraftInput = {
  name: string;
  tagline?: string;
  persona?: string;
  lookPrompt?: string;
  voiceId?: string;
  voiceProfile?: string;
  seed?: number;
};

function slug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24) || "girl";
}

export async function countDrafts(wallet: string): Promise<number> {
  await ensure();
  const rows = await db()`SELECT count(*)::int AS n FROM community_girls WHERE creator_wallet = ${wallet} AND status = 'draft'`;
  return Number(rows[0]?.n ?? 0);
}

export async function createDraft(wallet: string, input: DraftInput): Promise<{ id: string } | { error: string }> {
  await ensure();
  if ((await countDrafts(wallet)) >= MAX_DRAFTS) return { error: `Draft limit reached (${MAX_DRAFTS}). Publish or delete one.` };
  for (let attempt = 0; attempt < 4; attempt++) {
    const id = `${slug(input.name)}-${Math.random().toString(36).slice(2, 7)}`;
    const rows = await db()`
      INSERT INTO community_girls (id, creator_wallet, name, tagline, persona, look_prompt, voice_id, voice_profile, seed)
      VALUES (${id}, ${wallet}, ${input.name}, ${input.tagline ?? ""}, ${input.persona ?? ""}, ${input.lookPrompt ?? ""}, ${input.voiceId ?? "Jessica"}, ${input.voiceProfile ?? ""}, ${input.seed ?? Math.floor(Math.random() * 1e9)})
      ON CONFLICT DO NOTHING RETURNING id`;
    if (rows.length) return { id };
  }
  return { error: "Could not create draft" };
}

export async function updateDraft(wallet: string, id: string, input: DraftInput): Promise<boolean> {
  await ensure();
  const rows = await db()`
    UPDATE community_girls SET name=${input.name}, tagline=${input.tagline ?? ""}, persona=${input.persona ?? ""},
      look_prompt=${input.lookPrompt ?? ""}, voice_id=${input.voiceId ?? "Jessica"}, voice_profile=${input.voiceProfile ?? ""}
    WHERE id=${id} AND creator_wallet=${wallet} AND status='draft' RETURNING id`;
  return rows.length > 0;
}

export async function deleteDraft(wallet: string, id: string): Promise<boolean> {
  await ensure();
  const rows = await db()`DELETE FROM community_girls WHERE id=${id} AND creator_wallet=${wallet} AND status='draft' RETURNING id`;
  return rows.length > 0;
}

export async function myDrafts(wallet: string) {
  await ensure();
  return db()`SELECT id, name, tagline, status, created_at FROM community_girls WHERE creator_wallet=${wallet} ORDER BY created_at DESC`;
}

export async function publishDraft(wallet: string, id: string, mintTx: string): Promise<boolean> {
  await ensure();
  const rows = await db()`
    UPDATE community_girls SET status='live', mint_tx=${mintTx}, published_at=now()
    WHERE id=${id} AND creator_wallet=${wallet} AND status='draft' RETURNING id`;
  return rows.length > 0;
}

export async function liveCommunityGirls(limit = 60) {
  await ensure();
  return db()`SELECT id, name, tagline FROM community_girls WHERE status='live' ORDER BY published_at DESC LIMIT ${limit}`;
}
