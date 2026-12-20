// Minimal ISO-BMFF (MP4/MOV) reader: enough to read a clip's duration and display size.
// It never decodes media; it only walks box headers.

export type Mp4Info = { durationMs: number; width: number; height: number; hasVideo: boolean };

type Box = { type: string; start: number; end: number; body: number };

function* boxes(view: DataView, start: number, end: number): Generator<Box> {
  let offset = start;
  while (offset + 8 <= end) {
    let size = view.getUint32(offset);
    const type = String.fromCharCode(
      view.getUint8(offset + 4), view.getUint8(offset + 5), view.getUint8(offset + 6), view.getUint8(offset + 7));
    let header = 8;
    if (size === 1) {
      if (offset + 16 > end) return;
      const high = view.getUint32(offset + 8);
      const low = view.getUint32(offset + 12);
      size = high * 2 ** 32 + low;
      header = 16;
    } else if (size === 0) {
      size = end - offset;
    }
    if (size < header || offset + size > end) return;
    yield { type, start: offset, end: offset + size, body: offset + header };
    offset += size;
  }
}

const child = (view: DataView, parent: Box, type: string) => {
  for (const box of boxes(view, parent.body, parent.end)) if (box.type === type) return box;
  return null;
};

function readMvhd(view: DataView, box: Box) {
  const version = view.getUint8(box.body);
  if (version === 1) {
    const timescale = view.getUint32(box.body + 20);
    const duration = view.getUint32(box.body + 24) * 2 ** 32 + view.getUint32(box.body + 28);
    return { timescale, duration };
  }
  return { timescale: view.getUint32(box.body + 12), duration: view.getUint32(box.body + 16) };
}

function readTkhd(view: DataView, box: Box) {
  const version = view.getUint8(box.body);
  // Fields after the version-dependent header: reserved(8) layer(2) alt(2) volume(2) reserved(2) matrix(36) w(4) h(4)
  const afterTimes = box.body + (version === 1 ? 4 + 8 + 8 + 4 + 4 + 8 : 4 + 4 + 4 + 4 + 4 + 4);
  const matrix = afterTimes + 8 + 2 + 2 + 2 + 2;
  const a = view.getInt32(matrix);
  const b = view.getInt32(matrix + 4);
  const width = view.getUint32(matrix + 36) / 65536;
  const height = view.getUint32(matrix + 40) / 65536;
  const rotated = a === 0 && Math.abs(b) === 65536;
  return rotated ? { width: height, height: width } : { width, height };
}

function handlerType(view: DataView, trak: Box) {
  const mdia = child(view, trak, 'mdia');
  const hdlr = mdia && child(view, mdia, 'hdlr');
  if (!hdlr) return '';
  const at = hdlr.body + 8;
  return String.fromCharCode(view.getUint8(at), view.getUint8(at + 1), view.getUint8(at + 2), view.getUint8(at + 3));
}

export function readMp4(bytes: Uint8Array): Mp4Info | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let sawFtyp = false;
  let moov: Box | null = null;
  try {
    for (const box of boxes(view, 0, bytes.byteLength)) {
      if (box.type === 'ftyp') sawFtyp = true;
      if (box.type === 'moov') moov = box;
    }
    if (!sawFtyp || !moov) return null;
    const mvhd = child(view, moov, 'mvhd');
    if (!mvhd) return null;
    const { timescale, duration } = readMvhd(view, mvhd);
    if (!timescale) return null;
    let width = 0;
    let height = 0;
    let hasVideo = false;
    for (const trak of boxes(view, moov.body, moov.end)) {
      if (trak.type !== 'trak' || handlerType(view, trak) !== 'vide') continue;
      const tkhd = child(view, trak, 'tkhd');
      if (!tkhd) continue;
      hasVideo = true;
      const size = readTkhd(view, tkhd);
      if (size.width * size.height > width * height) ({ width, height } = size);
    }
    return { durationMs: Math.round((duration / timescale) * 1000), width: Math.round(width), height: Math.round(height), hasVideo };
  } catch {
    return null;
  }
}

export const isJpeg = (bytes: Uint8Array) => bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
