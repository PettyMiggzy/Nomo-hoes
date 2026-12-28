// A bounded ISO BMFF metadata parser. It reads the actual video track rather
// than searching arbitrary bytes for a codec name supplied by the uploader.
type Box = { type: string; start: number; data: number; end: number };

function boxes(bytes: Buffer, start: number, end: number): Box[] {
  const result: Box[] = [];
  let at = start;
  while (at + 8 <= end && result.length < 10_000) {
    const size32 = bytes.readUInt32BE(at);
    const type = bytes.toString("ascii", at + 4, at + 8);
    let header = 8;
    let size = size32;
    if (size32 === 1) {
      if (at + 16 > end) return [];
      const extended = bytes.readBigUInt64BE(at + 8);
      if (extended > BigInt(Number.MAX_SAFE_INTEGER)) return [];
      size = Number(extended);
      header = 16;
    } else if (size32 === 0) size = end - at;
    if (size < header || at + size > end) return [];
    result.push({ type, start: at, data: at + header, end: at + size });
    at += size;
  }
  return at === end ? result : [];
}

function child(bytes: Buffer, parent: Box, type: string): Box | undefined {
  return boxes(bytes, parent.data, parent.end).find((box) => box.type === type);
}

export type Mp4VideoInfo = { width: number; height: number; durationSeconds: number; codec: string };

export function inspectMp4(bytes: Buffer): Mp4VideoInfo | null {
  if (bytes.length < 64 || bytes.length > 8 * 1024 * 1024) return null;
  const top = boxes(bytes, 0, bytes.length);
  if (top[0]?.type !== "ftyp" || !top.some((box) => box.type === "mdat")) return null;
  const moov = top.find((box) => box.type === "moov");
  if (!moov) return null;
  for (const track of boxes(bytes, moov.data, moov.end).filter((box) => box.type === "trak")) {
    const tkhd = child(bytes, track, "tkhd");
    const mdia = child(bytes, track, "mdia");
    if (!tkhd || !mdia) continue;
    const hdlr = child(bytes, mdia, "hdlr");
    const mdhd = child(bytes, mdia, "mdhd");
    const minf = child(bytes, mdia, "minf");
    if (!hdlr || !mdhd || !minf || hdlr.data + 12 > hdlr.end || bytes.toString("ascii", hdlr.data + 8, hdlr.data + 12) !== "vide") continue;
    const stbl = child(bytes, minf, "stbl");
    const stsd = stbl ? child(bytes, stbl, "stsd") : undefined;
    if (!stsd || stsd.data + 8 > stsd.end) return null;
    const entries = boxes(bytes, stsd.data + 8, stsd.end);
    if (bytes.readUInt32BE(stsd.data + 4) !== 1 || entries.length !== 1) return null;
    const codec = entries[0].type;
    if (codec !== "avc1" && codec !== "avc3") return null;
    const entryChildren = boxes(bytes, entries[0].data + 78, entries[0].end);
    if (!entryChildren.some((box) => box.type === "avcC" && box.end - box.data >= 7)) return null;
    const tkhdVersion = bytes[tkhd.data];
    const wh = tkhd.data + (tkhdVersion === 1 ? 88 : 76);
    if (wh + 8 > tkhd.end) return null;
    const width = bytes.readUInt32BE(wh) / 65536;
    const height = bytes.readUInt32BE(wh + 4) / 65536;
    const mdhdVersion = bytes[mdhd.data];
    const timeAt = mdhd.data + (mdhdVersion === 1 ? 20 : 12);
    if (timeAt + (mdhdVersion === 1 ? 12 : 8) > mdhd.end) return null;
    const scale = bytes.readUInt32BE(timeAt);
    const duration = mdhdVersion === 1 ? Number(bytes.readBigUInt64BE(timeAt + 4)) : bytes.readUInt32BE(timeAt + 4);
    const durationSeconds = duration / scale;
    if (!Number.isFinite(durationSeconds) || durationSeconds <= 0 || !Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) return null;
    return { width, height, durationSeconds, codec };
  }
  return null;
}
