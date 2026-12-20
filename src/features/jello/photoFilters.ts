import { decode, encode } from 'jpeg-js';
import { Buffer } from 'buffer';
import { File, Paths } from 'expo-file-system';
import { randomUUID } from 'expo-crypto';
import { Platform } from 'react-native';
import { preparePhoto, type PhotoRef, type PreparedPhoto } from './api';

// Pixel adjustments adapted from CSSgram (Una Kravets, MIT). Gradients are omitted.
export const photoFilters = ['Original', 'Inkwell', 'Lo-fi', 'Hudson', 'Brooklyn'] as const;
export type PhotoFilter = (typeof photoFilters)[number];

const clamp = (value: number) => Math.max(0, Math.min(255, value));
const contrast = (value: number, factor: number) => clamp((value - 127.5) * factor + 127.5);
const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** `frameRatio` (width / height) crops a camera capture to exactly what the preview showed. */
export async function filterPhoto(photo: PhotoRef, filter: PhotoFilter, frameRatio?: number): Promise<PreparedPhoto> {
  // Camera captures are trimmed to the preview's framing (what you see is what you send).
  // Nothing is cropped: Moments show the whole photo (aspect-fit).
  const normalized = await preparePhoto(photo, frameRatio);
  if (filter === 'Original') return normalized;
  const { data, width, height } = decode(new Uint8Array(normalized.bytes), { useTArray: true });
  for (let index = 0; index < data.length; index += 4) {
    const r = data[index] ?? 0;
    const g = data[index + 1] ?? 0;
    const b = data[index + 2] ?? 0;
    const gray = luma(r, g, b);
    switch (filter) {
      case 'Inkwell': {
        const tone = clamp(contrast(gray * 1.02, 1.1) * 1.1);
        data[index] = data[index + 1] = data[index + 2] = tone;
        break;
      }
      case 'Lo-fi':
        data[index] = contrast(clamp(gray + (r - gray) * 1.1), 1.5);
        data[index + 1] = contrast(clamp(gray + (g - gray) * 1.1), 1.5);
        data[index + 2] = contrast(clamp(gray + (b - gray) * 1.1), 1.5);
        break;
      case 'Hudson': {
        const brightR = contrast(clamp(r * 1.2), 0.9);
        const brightG = contrast(clamp(g * 1.2), 0.9);
        const brightB = contrast(clamp(b * 1.2), 0.9);
        const brightGray = luma(brightR, brightG, brightB);
        data[index] = clamp(brightGray + (brightR - brightGray) * 1.1);
        data[index + 1] = clamp(brightGray + (brightG - brightGray) * 1.1);
        data[index + 2] = clamp(brightGray + (brightB - brightGray) * 1.1);
        break;
      }
      case 'Brooklyn':
        data[index] = clamp(contrast(r, 0.9) * 1.1);
        data[index + 1] = clamp(contrast(g, 0.9) * 1.1);
        data[index + 2] = clamp(contrast(b, 0.9) * 1.1);
        break;
    }
  }
  // jpeg-js's CommonJS encoder uses Buffer even when the input is a Uint8Array.
  const runtime = globalThis as typeof globalThis & { Buffer?: typeof Buffer };
  runtime.Buffer ??= Buffer;
  const encoded = Uint8Array.from(encode({ data, width, height }, 88).data);
  let uri: string;
  if (Platform.OS === 'web') {
    uri = URL.createObjectURL(new Blob([encoded], { type: 'image/jpeg' }));
  } else {
    const file = new File(Paths.cache, `jello-filter-${randomUUID()}.jpg`);
    file.create();
    file.write(encoded);
    uri = file.uri;
  }
  return { uri, width, height, bytes: encoded.buffer, byteLength: encoded.byteLength };
}
