import type { PictureLimit } from '../../types.ts';
import { PICTURE_TYPES } from '../constants.ts';
import type { KeptFile, KeptFiles } from '../state/types.ts';

// The pictures that a request would carry of the files, and their size in base64. One that no request can
// show counts for nothing.
export function buildPictureTally(kept: KeptFiles): PictureLimit {
  const sizes = [...(kept.files ?? []), ...(kept.pictures ?? [])].flatMap((file) =>
    isCarried(file) ? [toBase64Length(file.bytes)] : [],
  );

  return { count: sizes.length, bytes: sizes.reduce((total, size) => total + size, 0) };
}

type CarriedFile = KeptFile & { readonly bytes: number };

export function isCarried(file: KeptFile): file is CarriedFile {
  return (
    file.unshown === undefined &&
    file.bytes !== undefined &&
    file.mediaType !== undefined &&
    PICTURE_TYPES.has(file.mediaType)
  );
}

function toBase64Length(bytes: number): number {
  return Math.ceil(bytes / 3) * 4;
}
