import { audioLimits } from '@heynixie/contract';
import { findAudioInfo } from '../audio/find-audio-info';
import type { OwnerAudio } from '../types';

export type OwnerAudioResult =
  | { readonly status: 'read'; readonly audio: readonly OwnerAudio[] }
  | {
      readonly status: 'refused';
      readonly reason: 'too_many' | 'too_large' | 'too_long' | 'unsupported_type';
      readonly position: number | null;
    };

// Checks the audio files of a message from their bytes: the count and the size before any file is
// read, then the type and the length from what each file holds. The type a client claims counts for
// nothing.
export async function readOwnerAudioFiles(files: readonly File[]): Promise<OwnerAudioResult> {
  if (files.length > audioLimits.perMessage) {
    return { status: 'refused', reason: 'too_many', position: null };
  }

  const oversized = files.findIndex((file) => file.size > audioLimits.maxBytes);

  if (oversized !== -1) {
    return { status: 'refused', reason: 'too_large', position: oversized };
  }

  const audio: OwnerAudio[] = [];

  for (const [position, file] of files.entries()) {
    const bytes = await file.bytes();

    const info = findAudioInfo(bytes);

    if (info === null) {
      return { status: 'refused', reason: 'unsupported_type', position };
    }

    if (info.durationSeconds > audioLimits.maxSeconds) {
      return { status: 'refused', reason: 'too_long', position };
    }

    audio.push({ ...info, bytes, name: toFileName(file.name) });
  }

  return { status: 'read', audio };
}

// The name shows in the message marker, so it keeps no path, no control character and no more than
// 100 characters.
function toFileName(name: string): string {
  const base = name.split(/[/\\]/u).at(-1) ?? '';

  return base
    .replaceAll(/\p{Cc}/gu, ' ')
    .trim()
    .slice(0, 100);
}
