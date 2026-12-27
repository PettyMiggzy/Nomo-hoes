// Reads the MP4 movie header instead of trusting the browser's reported duration.
export function mp4DurationSeconds(bytes: Buffer): number | null {
  function boxes(start: number, end: number, type: string): { start: number; end: number } | null {
    for (let offset = start; offset + 8 <= end;) {
      let size = bytes.readUInt32BE(offset);
      let header = 8;
      if (size === 1) {
        if (offset + 16 > end) return null;
        const extended = bytes.readBigUInt64BE(offset + 8);
        if (extended > BigInt(Number.MAX_SAFE_INTEGER)) return null;
        size = Number(extended); header = 16;
      } else if (size === 0) size = end - offset;
      if (size < header || offset + size > end) return null;
      if (bytes.toString("ascii", offset + 4, offset + 8) === type) return { start: offset + header, end: offset + size };
      offset += size;
    }
    return null;
  }
  if (bytes.length < 24 || bytes.toString("ascii", 4, 8) !== "ftyp" || !bytes.includes(Buffer.from("avc1"))) return null;
  const moov = boxes(0, bytes.length, "moov");
  if (!moov) return null;
  const mvhd = boxes(moov.start, moov.end, "mvhd");
  if (!mvhd || mvhd.start + 20 > mvhd.end) return null;
  const version = bytes[mvhd.start];
  const scaleAt = mvhd.start + (version === 1 ? 20 : 12);
  const durationAt = scaleAt + 4;
  if (version !== 0 && version !== 1) return null;
  if (durationAt + (version === 1 ? 8 : 4) > mvhd.end) return null;
  const scale = bytes.readUInt32BE(scaleAt);
  const duration = version === 1 ? Number(bytes.readBigUInt64BE(durationAt)) : bytes.readUInt32BE(durationAt);
  if (!scale || !Number.isSafeInteger(duration)) return null;
  return duration / scale;
}
