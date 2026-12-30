import type { FileSelection } from '../state/types.ts';
import type { RequestFilesRead } from './read-request-files.ts';

// What the request's start records of the files that it showed, in IDs and places alone.
export function buildFileSelection(read: RequestFilesRead): FileSelection {
  return {
    seesPictures: read.files.seesPictures,
    facts: Array.from(read.files.facts, ([fileID, fact]) => ({
      fileID,
      shortID: fact.shortID,
      gone: fact.gone,
    })),
    unshown: [...read.files.pictures].flatMap(([place, picture]) =>
      picture.kind === 'unshown' ? [{ place, reason: picture.reason }] : [],
    ),
    notices: Array.from(read.notices, ([requestID, notice]) => ({
      requestID,
      anchorID: notice.anchor.eventID,
      leftOut: notice.leftOut,
      oversized: notice.oversized,
    })),
  };
}
