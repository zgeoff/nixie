import { match } from 'ts-pattern';
import { findAudioInfo } from '../audio/find-audio-info.ts';
import { fitPicture } from '../pictures/fit-picture.ts';
import type { PictureFit } from '../pictures/types.ts';
import type { UploadRefusal, UploadRule } from '../types.ts';
import type { HeldFile } from './create-held-files.ts';
import { isPictureType } from './is-picture-type.ts';

export interface UploadLimits {
  readonly uploads: readonly UploadRule[];
  readonly picture: Pick<PictureFit, 'longEdge' | 'maxBytes'>;
}

export type FittedUpload =
  | {
      readonly kind: 'fitted';
      readonly mediaType: string;
      readonly bytes: Uint8Array;
      readonly durationMs: number | null;
    }
  | UploadRefusal;

// What nixie stores of an upload's bytes, or why it stores none. The bytes count only when they are
// as long as the upload said. A picture is decoded and shrunk, and a recording takes the type and
// the length its bytes give. Every check of an upload's bytes goes here, before they are stored.
export async function fitUpload(
  held: HeldFile,
  bytes: Uint8Array,
  limits: UploadLimits,
): Promise<FittedUpload> {
  if (bytes.byteLength !== held.bytes || !isPictureType(held.mediaType, bytes)) {
    return { kind: 'not-what-it-said' };
  }

  if (held.mediaType.startsWith('image/')) {
    const fitted = await fitPicture(bytes, limits.picture);

    return match(fitted)
      .returnType<FittedUpload>()
      .with({ kind: 'picture' }, (picture) => ({
        kind: 'fitted',
        mediaType: picture.mediaType,
        bytes: picture.bytes,
        durationMs: null,
      }))
      .with({ kind: 'unreadable' }, () => ({ kind: 'unreadable' }))
      .with({ kind: 'too-big' }, (tooBig) => ({ kind: 'too-big', maxBytes: tooBig.maxBytes }))
      .exhaustive();
  }

  if (held.mediaType.startsWith('audio/')) {
    return fitRecording(held.ruleType, bytes, limits.uploads);
  }

  return { kind: 'fitted', mediaType: held.mediaType, bytes, durationMs: null };
}

// The type read from the bytes stays within the rule that took the upload, so a recording can't
// leave the count its rule keeps.
function fitRecording(
  ruleType: string,
  bytes: Uint8Array,
  uploads: readonly UploadRule[],
): FittedUpload {
  const info = findAudioInfo(bytes);

  if (info === null) {
    return { kind: 'unreadable' };
  }

  const rule = uploads.find((entry) => entry.types.includes(ruleType));

  if (rule !== undefined && !rule.types.includes(info.mediaType)) {
    return { kind: 'not-what-it-said' };
  }

  const maxDurationMs = rule?.maxDurationMs;

  if (maxDurationMs !== undefined && info.roundedUpSeconds * 1000 > maxDurationMs) {
    return { kind: 'too-long', maxDurationMs };
  }

  return { kind: 'fitted', mediaType: info.mediaType, bytes, durationMs: info.durationMs };
}
