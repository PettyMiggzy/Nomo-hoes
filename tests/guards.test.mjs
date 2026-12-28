import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PublicKey, VersionedTransaction } from "@solana/web3.js";
import jwt from "jsonwebtoken";
import { privateKeyToAccount } from "viem/accounts";
import { signSession, verifyWalletMessage, sessionCookieOptions } from "../src/lib/auth.ts";
import { creatorPromptError } from "../src/lib/creatorSafety.ts";
import { inspectMp4 } from "../src/lib/mp4Safety.ts";
import { matchesMediaBytes } from "../src/lib/mediaBytes.ts";
import { limitedFormData, UploadTooLarge } from "../src/lib/limitedUpload.ts";
import { parseSingleRange } from "../src/lib/httpRange.ts";
import { classifySolanaSignatures, planReconciledEvmScan } from "../src/lib/guestOrders.ts";
import { signAgeAttestation, validAgeAttestation } from "../src/lib/ageToken.ts";
import { sendSolTransfer } from "../src/lib/solanaTx.ts";
import { runIndependentTasks } from "../src/lib/reconcileTasks.ts";

test("prompt safety blocks minors, real-person likenesses, and non-consent without rejecting titles", () => {
  for (const prompt of ["a fifteen year old girl", "Taylor Swift dancing in a bikini", "barack obama at a party",
    "a portrait of Alex Morgan", "a video that looks like Jane Doe", "Keanu Reeves dancing", "a high school student", "secretly filmed while sleeping"]) {
    assert.ok(creatorPromptError(prompt), prompt);
  }
  for (const prompt of ["A fictional adult woman by the sea", "Golden Hour lighting on a fictional adult woman",
    "Summer Nights in New York", "Blue Velvet dress with soft light"]) {
    assert.equal(creatorPromptError(prompt), null, prompt);
  }
});

test("age attestation is signed and expires", () => {
  process.env.JWT_SECRET = "isolated-test-secret-for-age-signatures";
  const token = signAgeAttestation();
  assert.equal(validAgeAttestation(token), true);
  assert.equal(validAgeAttestation(`${token}x`), false);
  assert.equal(validAgeAttestation(undefined), false);
  const issued = jwt.decode(token);
  assert.ok(issued && typeof issued === "object" && issued.iat);
  assert.throws(() => jwt.verify(token, process.env.JWT_SECRET, { clockTimestamp: issued.iat + 31 * 24 * 3600 }));
});

test("wallet authorization rejects another wallet and session expires", async () => {
  process.env.JWT_SECRET = "isolated-test-secret-for-session-signatures";
  const signer = privateKeyToAccount(`0x${"1".repeat(64)}`);
  const other = privateKeyToAccount(`0x${"2".repeat(64)}`);
  const message = "Upgrade guest account: test challenge";
  const signature = await signer.signMessage({ message });
  assert.equal(await verifyWalletMessage(signer.address, signature, message), true);
  assert.equal(await verifyWalletMessage(other.address, signature, message), false);
  assert.equal(await verifyWalletMessage(signer.address, signature, `${message}!`), false);
  const token = signSession(signer.address);
  const issued = jwt.decode(token);
  assert.ok(issued && typeof issued === "object" && issued.iat);
  assert.throws(() => jwt.verify(token, process.env.JWT_SECRET, { clockTimestamp: issued.iat + 25 * 3600 }));
  assert.equal(sessionCookieOptions.httpOnly, true);
  assert.equal(sessionCookieOptions.secure, true);
});

test("private video range clamps long end and rejects invalid ranges", () => {
  assert.deepEqual(parseSingleRange("bytes=0-999999", 500), { start: 0, end: 499 });
  assert.deepEqual(parseSingleRange("bytes=-100", 500), { start: 400, end: 499 });
  assert.equal(parseSingleRange("bytes=600-700", 500), null);
  assert.equal(parseSingleRange("bytes=10-5", 500), null);
  assert.equal(parseSingleRange("bytes=-0", 500), null);
});

test("EVM reconciliation always scans head and advances a bounded backfill", () => {
  const first = planReconciledEvmScan(10_000n, 9_000n, null, 2_000n, 2);
  assert.deepEqual(first.recent, { from: 8_001n, to: 10_000n });
  assert.equal(first.nextBlock, 10_000n);
  const afterPause = planReconciledEvmScan(30_000n, 9_000n, first.nextBlock, 2_000n, 2);
  assert.deepEqual(afterPause.recent, { from: 28_001n, to: 30_000n });
  assert.deepEqual(afterPause.backfill, [{ from: 10_001n, to: 12_000n }, { from: 12_001n, to: 14_000n }]);
  assert.equal(afterPause.nextBlock, 14_000n);
});

test("failed payment scan cannot skip credit refunds", async () => {
  const ran = [];
  const result = await runIndependentTasks([
    { name: "payments", run: async () => { ran.push("payments"); throw new Error("RPC outage"); } },
    { name: "toolRefunds", run: async () => { ran.push("toolRefunds"); return 2; } },
    { name: "imageRefunds", run: async () => { ran.push("imageRefunds"); return 1; } },
    { name: "chatRefunds", run: async () => { ran.push("chatRefunds"); return 3; } },
  ]);
  assert.deepEqual(result.failed, ["payments"]);
  assert.deepEqual(result.results, { toolRefunds: 2, imageRefunds: 1, chatRefunds: 3 });
  assert.deepEqual(ran.sort(), ["chatRefunds", "imageRefunds", "payments", "toolRefunds"]);
});

test("one Solana RPC error preserves the rest of the page and retries later", async () => {
  const mint = "mint", treasury = "treasury";
  const entries = ["failed-first", "paid-second"].map((signature, index) =>
    ({ signature, slot: 100 + index, blockTime: 1_800_000_000, err: null }));
  const tx = (signature) => ({ meta: { err: null,
    preTokenBalances: [{ mint, owner: treasury, uiTokenAmount: { amount: "0", decimals: 6 } }],
    postTokenBalances: [{ mint, owner: treasury, uiTokenAmount: { amount: "1000000", decimals: 6 } }],
  }, transaction: { signatures: [signature] } });
  const first = await classifySolanaSignatures(entries, new Set(), "USDC", mint, treasury,
    async (signature) => {
      if (signature === "failed-first") throw new Error("temporary RPC error");
      return tx(signature);
    });
  assert.deepEqual(first.completed, ["paid-second"]);
  assert.deepEqual(first.retry.map((entry) => entry.signature), ["failed-first"]);
  assert.deepEqual(first.payments.map((payment) => payment.transactionId), ["paid-second"]);
  const saved = new Set(first.completed);
  const second = await classifySolanaSignatures(first.retry, saved, "USDC", mint, treasury, async (signature) => tx(signature));
  assert.deepEqual(second.completed, ["failed-first"]);
  assert.deepEqual(second.retry, []);
  assert.deepEqual(second.payments.map((payment) => payment.transactionId), ["failed-first"]);
});

test("upload stream rejects oversize before multipart parsing", async () => {
  const request = new Request("https://example.test/upload", { method: "POST",
    headers: { "Content-Type": "multipart/form-data; boundary=test" },
    body: new Uint8Array(100), duplex: "half" });
  await assert.rejects(limitedFormData(request, 50), UploadTooLarge);
});

test("MP4 metadata is parsed from real track boxes", () => {
  const sample = readFileSync(new URL("../public/girls/mia-anim.mp4", import.meta.url));
  assert.deepEqual(inspectMp4(sample), { width: 1920, height: 1080, durationSeconds: 10, codec: "avc1" });
  assert.equal(inspectMp4(Buffer.from("ftyp fake avc1")), null);
});

test("owner media bytes must match declared type", async () => {
  const image = readFileSync(new URL("../public/girls/sofia.webp", import.meta.url));
  const video = readFileSync(new URL("../public/girls/mia-anim.mp4", import.meta.url));
  assert.equal(await matchesMediaBytes(image, "image/webp"), true);
  assert.equal(await matchesMediaBytes(image, "image/jpeg"), false);
  assert.equal(await matchesMediaBytes(video, "video/mp4"), true);
  assert.equal(await matchesMediaBytes(Buffer.from("spoofed video/mp4"), "video/mp4"), false);
});

test("Phantom receives a synchronously serializable v0 token transfer", async () => {
  const owner = new PublicKey(new Uint8Array(32).fill(1)).toString();
  const treasury = new PublicKey(new Uint8Array(32).fill(2)).toString();
  const mint = new PublicKey(new Uint8Array(32).fill(3)).toString();
  const previousWindow = globalThis.window;
  const previousFetch = globalThis.fetch;
  let handedToPhantom = false;
  try {
    globalThis.window = { phantom: { solana: {
      isPhantom: true,
      connect: async () => ({ publicKey: { toString: () => owner } }),
      signAndSendTransaction: async (transaction) => {
        handedToPhantom = true;
        assert.ok(transaction instanceof VersionedTransaction);
        const wire = transaction.serialize();
        assert.ok(wire instanceof Uint8Array, "Phantom must not receive a Promise from serialize()");
        const parsed = VersionedTransaction.deserialize(wire);
        assert.equal(parsed.version, 0);
        assert.equal(parsed.message.compiledInstructions.length, 2);
        assert.equal(parsed.message.compiledInstructions[1].data[0], 12);
        return { signature: "mock-signature" };
      },
    } } };
    globalThis.fetch = async () => new Response(JSON.stringify({ mint, tokenProgram: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", blockhash: owner, decimals: 6 }), { status: 200 });
    assert.equal(await sendSolTransfer(owner, "USDC", treasury, 1.25), "mock-signature");
    assert.equal(handedToPhantom, true);
  } finally {
    globalThis.window = previousWindow;
    globalThis.fetch = previousFetch;
  }
});
