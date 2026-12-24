import type { ThreadFileInfo, ThreadFiles } from '../../types.ts';
import { FILE_SUBJECT_TYPE } from '../../words/constants.ts';
import { LOOP_KINDS, PICTURE_TYPES } from '../constants.ts';
import { toPicturePlace } from '../render/to-picture-place.ts';
import type { FileFact, ReadPicture, RequestFiles } from '../render/types.ts';
import type { KeptFile, KeptFiles, LoopRecord } from '../state/types.ts';
import { isCarried } from './build-picture-tally.ts';
import { dropOmittedTurns } from './drop-omitted-turns.ts';
import { pickPicturePlan } from './pick-picture-plan.ts';
import type { PicturePlan } from './pick-picture-plan.ts';
import { pickSentRecords } from './pick-sent-records.ts';
import { pickWords } from './pick-words.ts';
import { readFileInfo } from './read-file-info.ts';
import type { UnreadFile } from './read-file-info.ts';
import { readFittedPicture } from './read-fitted-picture.ts';
import type { Opened, OpenedPayloads, StepRun } from './types.ts';

interface ShownFile {
  readonly recordID: string;
  readonly fileID: string;
}

export interface RequestFilesRead {
  readonly files: RequestFiles;
  readonly notices: PicturePlan['notices'];

  // Each file whose picture or name a record of the request shows.
  readonly shown: readonly ShownFile[];
}

// The files of the records whose words were opened for the request: what a marker says of each, and the
// pictures that the request has room for, or null when the records name no file.
export async function readRequestFiles(
  run: StepRun,
  payloads: OpenedPayloads,
): Promise<RequestFilesRead | null> {
  const files = run.runtime.files;

  const named = run.records.flatMap((record) =>
    collectNamedFiles(record, payloads.get(record.eventID)).map((file) => ({
      recordID: record.eventID,
      file,
    })),
  );

  if (files === null || named.length === 0) {
    return null;
  }

  const limit = run.runtime.pictureLimit;
  const plan = pickPicturePlan(pickSentRecords(dropOmittedTurns(run.records)), limit);

  const facts = await readFileFacts(run, files, named);

  const pictures = new Map<string, ReadPicture>();

  const shown = named.flatMap((entry): readonly ShownFile[] => {
    const fileID = entry.file.fileID;

    return isNamed(entry.file) && facts.get(fileID)?.gone === null
      ? [{ recordID: entry.recordID, fileID }]
      : [];
  });

  for (const record of run.records) {
    const kept = plan.carried.has(record.eventID) ? pickKeptFiles(record) : {};

    for (const place of collectPlaces(record.eventID, kept)) {
      const fileID = place.file.fileID;
      const gone = facts.get(fileID)?.gone ?? null;
      const read = gone === null ? await readFittedPicture(run, files, place.file) : { kind: gone };

      const picture: ReadPicture =
        read.kind === 'picture'
          ? { kind: 'shown', mediaType: read.mediaType, data: read.bytes.toBase64() }
          : { kind: 'unshown', reason: read.kind };

      pictures.set(place.key, picture);

      if (read.kind === 'picture') {
        shown.push({ recordID: record.eventID, fileID });
      }
    }
  }

  return {
    files: { facts, pictures, seesPictures: limit !== null },
    notices: plan.notices,
    shown,
  };
}

function collectNamedFiles(record: LoopRecord, opened: Opened | undefined): readonly KeptFile[] {
  if (opened?.kind !== 'present') {
    return [];
  }

  const older =
    record.kind === 'renewed' ? (pickWords(LOOP_KINDS.renewed, opened)?.messages ?? []) : [];

  return [...listFiles(pickKeptFiles(record)), ...older.flatMap((message) => listFiles(message))];
}

function listFiles(kept: KeptFiles): readonly KeptFile[] {
  return [...(kept.files ?? []), ...(kept.pictures ?? [])];
}

function pickKeptFiles(record: LoopRecord): KeptFiles {
  return (record.kind === 'input' && !record.wake) || record.kind === 'tool-use-ended'
    ? record
    : {};
}

// What each file is called now, read in one transaction.
function readFileFacts(
  run: StepRun,
  files: ThreadFiles,
  named: readonly { readonly file: KeptFile }[],
): Promise<ReadonlyMap<string, FileFact>> {
  return run.ctx.read(async (tx) => {
    const facts = new Map<string, FileFact>();

    for (const fileID of new Set(named.map((entry) => entry.file.fileID))) {
      const info = await readFileInfo(run, files, fileID, tx.wired);

      const shortID = await run.runtime.readShortID(
        { type: FILE_SUBJECT_TYPE, id: fileID },
        tx.wired,
      );

      facts.set(fileID, { shortID, ...pickNamed(info) });
    }

    return facts;
  });
}

function pickNamed(info: ThreadFileInfo | UnreadFile): Omit<FileFact, 'shortID'> {
  return 'kind' in info ? { name: null, gone: info.kind } : { name: info.name, gone: null };
}

// A picture's marker shows its number and its short ID alone. A file that couldn't be read when its record
// was kept has no type there, and its marker shows its name once it can be read.
function isNamed(file: KeptFile): boolean {
  return file.mediaType === undefined || !PICTURE_TYPES.has(file.mediaType);
}

interface PicturePlace {
  readonly key: string;
  readonly file: KeptFile;
}

function collectPlaces(eventID: string, kept: KeptFiles): readonly PicturePlace[] {
  return (['files', 'pictures'] as const).flatMap((list) =>
    (kept[list] ?? []).flatMap((file, index) =>
      isCarried(file) ? [{ key: toPicturePlace(eventID, list, index), file }] : [],
    ),
  );
}
