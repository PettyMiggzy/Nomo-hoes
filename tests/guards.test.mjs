import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PublicKey, SystemProgram, Transaction, TransactionInstruction } from "@solana/web3.js";
import jwt from "jsonwebtoken";
import { privateKeyToAccount } from "viem/accounts";
import { signSession, verifyWalletMessage, sessionCookieOptions } from "../src/lib/auth.ts";
import { creatorPromptError } from "../src/lib/creatorSafety.ts";
import { inspectMp4 } from "../src/lib/mp4Safety.ts";
import { matchesMediaBytes } from "../src/lib/mediaBytes.ts";
import { limitedFormData, UploadTooLarge } from "../src/lib/limitedUpload.ts";
import { parseSingleRange } from "../src/lib/httpRange.ts";
import { planReconciledEvmScan } from "../src/lib/guestOrders.ts";
import { signAgeAttestation, validAgeAttestation } from "../src/lib/ageToken.ts";

test("prompt safety blocks minor, named-person, and non-consent examples", () => {
  for (const prompt of ["a fifteen year old girl", "Taylor Swift dancing in a bikini", "a high school student", "secretly filmed while sleeping"]) {
    assert.ok(creatorPromptError(prompt), prompt);
  }
  assert.equal(creatorPromptError("A fictional adult woman by the sea"), null);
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

test("Solana v3 still builds the Phantom token transaction primitives", async () => {
  const program = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
  const owner = new PublicKey("11111111111111111111111111111111");
  const [ata] = await PublicKey.findProgramAddress([owner.toBytes(), SystemProgram.programId.toBytes(), owner.toBytes()], program);
  const transaction = new Transaction({ feePayer: owner, recentBlockhash: owner.toString() }).add(
    new TransactionInstruction({ programId: program, keys: [{ pubkey: ata, isSigner: false, isWritable: true }], data: new Uint8Array([1]) }),
  );
  assert.ok(transaction.serializeMessage().length > 0);
});
