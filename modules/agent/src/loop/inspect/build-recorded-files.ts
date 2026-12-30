import type { FileFact, RequestFiles } from '../render/types.ts';
import type { KeptFile, LoopRecord, RequestSelection } from '../state/types.ts';
import type { PictureNotice, PicturePlan } from '../turn/pick-picture-plan.ts';

export interface RecordedFiles {
  // Left out for a request that read no file.
  readonly files?: RequestFiles;
  readonly notices?: PicturePlan['notices'];
}

const UNKNOWN_FILE_NAME = '[file name not recorded]';
const UNKNOWN_SHORT_ID = '[not recorded]';

// What the request showed of the files that its records name, as its start recorded it. No record holds
// a file's name, so a stand-in shows where one stood. The files as they are now could tell another
// story, so nothing here reads them.
export function buildRecordedFiles(
  selection: RequestSelection | undefined,
  records: readonly LoopRecord[],
  named: readonly KeptFile[],
): RecordedFiles {
  const recorded = selection?.files;

  if (recorded === null) {
    return {};
  }

  if (recorded === undefined) {
    if (named.length === 0) {
      return {};
    }

    const unknown: FileFact = { shortID: UNKNOWN_SHORT_ID, name: UNKNOWN_FILE_NAME, gone: null };

    return {
      files: {
        facts: new Map(named.map((file) => [file.fileID, unknown])),
        pictures: new Map(),
        seesPictures: true,
      },
    };
  }

  return {
    files: {
      facts: new Map(
        recorded.facts.map((fact) => [
          fact.fileID,
          {
            shortID: fact.shortID,
            name: fact.gone === null ? UNKNOWN_FILE_NAME : null,
            gone: fact.gone,
          },
        ]),
      ),
      pictures: new Map(
        recorded.unshown.map((picture) => [
          picture.place,
          { kind: 'unshown', reason: picture.reason },
        ]),
      ),
      seesPictures: recorded.seesPictures,
    },
    notices: new Map(
      recorded.notices.flatMap((notice): (readonly [string | null, PictureNotice])[] => {
        const anchor = records.find((record) => record.eventID === notice.anchorID);

        return anchor === undefined
          ? []
          : [[notice.requestID, { anchor, leftOut: notice.leftOut, oversized: notice.oversized }]];
      }),
    ),
  };
}
