import assert from 'node:assert/strict';
import { isJpeg, readMp4 } from './mp4.ts';

const u32 = (value: number) => [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];
const ascii = (text: string) => [...text].map((char) => char.charCodeAt(0));
const box = (type: string, ...parts: number[][]) => {
  const body = parts.flat();
  return [...u32(body.length + 8), ...ascii(type), ...body];
};

function mvhd(timescale: number, duration: number) {
  return box('mvhd', [0, 0, 0, 0], u32(0), u32(0), u32(timescale), u32(duration), new Array(80).fill(0));
}

function tkhd(width: number, height: number, rotated = false) {
  const matrix = rotated
    ? [...u32(0), ...u32(65536), ...u32(0), ...u32(-65536 >>> 0), ...u32(0), ...u32(0), ...u32(0), ...u32(0), ...u32(0x40000000)]
    : [...u32(65536), ...u32(0), ...u32(0), ...u32(0), ...u32(65536), ...u32(0), ...u32(0), ...u32(0), ...u32(0x40000000)];
  return box('tkhd', [0, 0, 0, 3], u32(0), u32(0), u32(1), u32(0), u32(0), new Array(8).fill(0),
    [0, 0, 0, 0, 0, 0, 0, 0], matrix, u32(width * 65536), u32(height * 65536));
}

const hdlr = (kind: string) => box('hdlr', u32(0), u32(0), ascii(kind), new Array(12).fill(0), [0]);
const trak = (kind: string, width: number, height: number, rotated = false) =>
  box('trak', tkhd(width, height, rotated), box('mdia', hdlr(kind)));

function file(timescale: number, duration: number, ...tracks: number[][]) {
  return new Uint8Array([...box('ftyp', ascii('isom'), u32(512), ascii('isommp41')), ...box('moov', mvhd(timescale, duration), ...tracks)]);
}

Deno.test('reads duration and size of a 3 s clip', () => {
  const info = readMp4(file(600, 1800, trak('vide', 1920, 1080), trak('soun', 0, 0)));
  assert.deepEqual(info, { durationMs: 3000, width: 1920, height: 1080, hasVideo: true });
});

Deno.test('portrait clips recorded with a rotation matrix report display size', () => {
  const info = readMp4(file(1000, 2500, trak('vide', 1920, 1080, true)));
  assert.equal(info?.width, 1080);
  assert.equal(info?.height, 1920);
});

Deno.test('flags long clips via duration', () => {
  assert.equal(readMp4(file(600, 6000, trak('vide', 1280, 720)))?.durationMs, 10_000);
});

Deno.test('rejects audio-only and non-MP4 data', () => {
  assert.equal(readMp4(file(600, 1800, trak('soun', 0, 0)))?.hasVideo, false);
  assert.equal(readMp4(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4])), null);
  assert.equal(readMp4(new Uint8Array(4)), null);
});

Deno.test('recognises JPEG posters', () => {
  assert.equal(isJpeg(new Uint8Array([0xff, 0xd8, 0xff, 0xdb])), true);
  assert.equal(isJpeg(new Uint8Array([0x89, 0x50, 0x4e, 0x47])), false);
});
