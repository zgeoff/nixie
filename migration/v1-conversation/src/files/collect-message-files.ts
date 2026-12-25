import type { JsonObject } from '@heynixie/events';
import { pickObject } from '../pick-object.ts';
import type { PlannedFile } from '../types.ts';

// v1 kept no name of a picture. Its page named each one it sent after its type, as these do.
const IMAGE_NAMES: ReadonlyMap<unknown, string> = new Map([
  ['image/jpeg', 'image.jpg'],
  ['image/png', 'image.png'],
  ['image/webp', 'image.webp'],
  ['image/gif', 'image.gif'],
]);

const AUDIO_TYPES: ReadonlySet<unknown> = new Set([
  'audio/mpeg',
  'audio/wav',
  'audio/mp4',
  'audio/ogg',
  'audio/flac',
  'audio/aac',
]);

// The files of a v1 owner message: its pictures first, then its recordings, as v1 ordered the
// record's attachments. An attachment that v1 recorded no known type for is left out, because v1
// showed none of those either.
export function collectMessageFiles(
  payload: JsonObject | null,
  attachments: number,
): PlannedFile[] {
  const plain = pickObject(payload?.['payload']);
  const images = pickList(plain?.['images']);
  const audioNames = pickList(pickObject(payload?.['fields'])?.['audioNames']);

  const files = [
    ...images.map((image, position) => {
      const mediaType = pickObject(image)?.['mediaType'];

      return { position, name: IMAGE_NAMES.get(mediaType), mediaType, durationMs: null };
    }),
    ...pickList(plain?.['audio']).map((audio, index) => {
      const facts = pickObject(audio);
      const mediaType = facts?.['mediaType'];

      return {
        position: images.length + index,
        name: AUDIO_TYPES.has(mediaType) ? pickAudioName(audioNames[index]) : undefined,
        mediaType,
        durationMs: pickDurationMs(facts?.['durationSeconds']),
      };
    }),
  ];

  return files.flatMap((file): PlannedFile[] =>
    file.name === undefined || typeof file.mediaType !== 'string' || file.position >= attachments
      ? []
      : [{ ...file, name: file.name, mediaType: file.mediaType }],
  );
}

function pickList(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : [];
}

// What v1's page called a recording with no name.
const UNNAMED_AUDIO = 'Audio file';

function pickAudioName(name: unknown): string {
  return typeof name === 'string' && name.trim() !== '' ? name : UNNAMED_AUDIO;
}

function pickDurationMs(seconds: unknown): number | null {
  return typeof seconds === 'number' ? Math.round(seconds * 1000) : null;
}
