import { findAudioInfo } from '../audio/find-audio-info.ts';
import { PICTURE_TYPES } from '../constants.ts';
import { probeIsPicture } from '../pictures/probe-is-picture.ts';
import type { UploadRefusal, UploadRule } from '../types.ts';
import type { HeldFile } from './create-held-files.ts';
import { isPictureType } from './is-picture-type.ts';
import { pickUploadRule } from './pick-upload-rule.ts';

type FittedUpload =
  | {
      readonly kind: 'fitted';
      readonly mediaType: string;
      readonly bytes: Uint8Array;
      readonly durationMs: number | null;
    }
  | UploadRefusal;

const pictureTypes: ReadonlySet<string> = new Set(PICTURE_TYPES);

// Checks what arrived and keeps its bytes. A recording's bytes give its type and length when
// nixie can read them.
export async function fitUpload(
  held: HeldFile,
  bytes: Uint8Array,
  uploads: readonly UploadRule[],
): Promise<FittedUpload> {
  const mediaType = held.mediaType;

  if (bytes.byteLength !== held.bytes || !isPictureType(mediaType, bytes)) {
    return { kind: 'not-what-it-said' };
  }

  if (pictureTypes.has(mediaType) && !(await probeIsPicture(mediaType, bytes, 'required'))) {
    return { kind: 'unreadable' };
  }

  const rule = pickUploadRule(uploads, held.ruleType);
  const audio = rule?.types !== '*' && mediaType.startsWith('audio/') ? findAudioInfo(bytes) : null;

  if (audio === null) {
    return { kind: 'fitted', mediaType, bytes, durationMs: null };
  }

  if (rule !== undefined && rule.types !== '*' && !rule.types.includes(audio.mediaType)) {
    return { kind: 'not-what-it-said' };
  }

  const maxDurationMs = rule?.maxDurationMs;

  if (maxDurationMs !== undefined && audio.roundedUpSeconds * 1000 > maxDurationMs) {
    return { kind: 'too-long', maxDurationMs };
  }

  return { kind: 'fitted', mediaType: audio.mediaType, bytes, durationMs: audio.durationMs };
}
