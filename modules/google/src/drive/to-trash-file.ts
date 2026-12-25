import { FOLDER_TYPE } from './constants.ts';
import type { TrashFile } from './is-same-trash-file.ts';
import type { KeptFile } from './parse-file-facts.ts';

// The file as the card of a move to the trash shows it, or null for one that nixie never moves there:
// a folder, a shared file, one that isn't the account's own, and one that is in the trash.
export function toTrashFile(file: KeptFile): TrashFile | null {
  const facts = file.facts;
  const folder = facts.folder;
  const isPrivate = facts.isOwned && facts.isInMyDrive && !facts.isShared;
  const isMovable = facts.canTrash && !facts.isTrashed && facts.mimeType !== FOLDER_TYPE;

  return isPrivate && isMovable && folder !== null
    ? {
        googleID: file.googleID,
        version: file.version,
        name: facts.name,
        mimeType: facts.mimeType,
        folder,
      }
    : null;
}
