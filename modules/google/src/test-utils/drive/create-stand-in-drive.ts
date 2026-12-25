import invariant from 'tiny-invariant';
import { answerDrive } from './answer-drive.ts';
import { getFiles } from './get-files.ts';
import { ROOT_FOLDER } from './root-folder.ts';
import type { DriveState, StandInDrive, StoredFile } from './types.ts';

const MINUTE_MS = 60_000;
const STARTED_AT_MS = Date.parse('2027-02-20T09:00:00Z');

// The Drive API of the stand-in, with the files of each account.
export function createStandInDrive(): StandInDrive {
  const made = { changes: 0 };

  const state: DriveState = {
    files: new Map(),
    settings: { emptyPages: 0 },
    makeChange: () => {
      made.changes += 1;

      return {
        version: String(made.changes),
        modifiedTime: new Date(STARTED_AT_MS + made.changes * MINUTE_MS).toISOString(),
      };
    },
  };

  const getFile = (account: string, id: string): StoredFile => {
    const file = getFiles(state, account).get(id);

    invariant(file !== undefined, `the Drive holds ${id}`);

    return file;
  };

  return {
    api: (request) => answerDrive(state, request),
    settings: state.settings,
    getFile,
    seed: (account, file = {}) => {
      const { text, bytes, ...given } = file;
      const change = state.makeChange();
      const id = given.id ?? `seeded-${change.version}`;

      getFiles(state, account).set(id, {
        name: 'Notes',
        mimeType: 'text/plain',
        parent: ROOT_FOLDER,
        driveID: null,
        isOwned: true,
        isShared: false,
        isTrashed: false,
        canTrash: true,
        appProperties: {},
        ...given,
        ...change,
        id,
        bytes: bytes ?? new TextEncoder().encode(text ?? ''),
      });

      return id;
    },
    change: (account, id, changes) => {
      Object.assign(getFile(account, id), state.makeChange(), changes);
    },
    listFiles: (account) => [...getFiles(state, account).values()],
    readText: (account, id) => new TextDecoder().decode(getFile(account, id).bytes),
  };
}
