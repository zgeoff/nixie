import type { FileRef } from '../../types.ts';
import { PICTURE_TYPES } from '../constants.ts';
import type { KeptFile, KeptFiles } from '../state/types.ts';
import { readFileInfo } from './read-file-info.ts';
import { readFittedPicture } from './read-fitted-picture.ts';
import type { StepRun } from './types.ts';

export interface NamedFiles {
  readonly files?: readonly FileRef[] | undefined;
  readonly pictures?: readonly FileRef[] | undefined;
}

// The files that a message or a result names, as its record keeps them. Each picture is read once here,
// for the size of the copy that a request carries. isShown is false for a message that shows as words
// alone, whose pictures need no size. Read outside any transaction, since a copy takes a while to make.
export async function readKeptFiles(
  run: StepRun,
  named: NamedFiles,
  isShown: boolean,
): Promise<KeptFiles> {
  const files: KeptFile[] = [];
  const pictures: KeptFile[] = [];

  for (const ref of named.files ?? []) {
    const kept = await readKeptFile(run, ref, isShown);

    files.push(kept);
  }

  for (const ref of named.pictures ?? []) {
    const kept = await readKeptFile(run, ref, isShown);

    const isPicture = kept.mediaType === undefined || PICTURE_TYPES.has(kept.mediaType);

    (isPicture ? pictures : files).push(kept);
  }

  return {
    ...(files.length === 0 ? {} : { files }),
    ...(pictures.length === 0 ? {} : { pictures }),
  };
}

async function readKeptFile(run: StepRun, ref: FileRef, isShown: boolean): Promise<KeptFile> {
  const files = run.runtime.files;

  const named: KeptFile = {
    fileID: ref.fileID,
    ...(ref.region === undefined ? {} : { region: ref.region }),
  };

  if (files === null) {
    return named;
  }

  const info = await readFileInfo(run, files, ref.fileID);

  if ('kind' in info) {
    return { ...named, unshown: info.kind };
  }

  const known = { ...named, mediaType: info.mediaType };

  if (!PICTURE_TYPES.has(info.mediaType)) {
    return {
      ...known,
      bytes: info.bytes,
      ...(info.durationMs === null ? {} : { durationMs: info.durationMs }),
    };
  }

  if (!isShown) {
    return known;
  }

  const picture = await readFittedPicture(run, files, ref);

  return picture.kind === 'picture'
    ? { ...known, bytes: picture.bytes.byteLength }
    : { ...known, unshown: picture.kind };
}
