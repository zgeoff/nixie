import type { JsonObject } from '@heynixie/kernel';
import type { KeptFile, KeptFiles } from './types.ts';

// The files as a record stores them, with no key for a list that is empty.
export function toFilesClear(kept: KeptFiles): JsonObject {
  const files = kept.files ?? [];
  const pictures = kept.pictures ?? [];

  return {
    ...(files.length === 0 ? {} : { files: files.map((file) => toFileClear(file)) }),
    ...(pictures.length === 0 ? {} : { pictures: pictures.map((file) => toFileClear(file)) }),
  };
}

function toFileClear(file: KeptFile): JsonObject {
  const region = file.region;

  return {
    fileID: file.fileID,
    ...(region === undefined
      ? {}
      : {
          region: {
            left: region.left,
            top: region.top,
            width: region.width,
            height: region.height,
          },
        }),
    ...(file.mediaType === undefined ? {} : { mediaType: file.mediaType }),
    ...(file.bytes === undefined ? {} : { bytes: file.bytes }),
    ...(file.durationMs === undefined ? {} : { durationMs: file.durationMs }),
    ...(file.unshown === undefined ? {} : { unshown: file.unshown }),
  };
}
