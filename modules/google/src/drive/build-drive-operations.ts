import { buildDriveChange } from './build-drive-change.ts';
import { buildDriveCreate } from './build-drive-create.ts';
import { buildDriveRead } from './build-drive-read.ts';
import { buildDriveSearch } from './build-drive-search.ts';
import { buildDriveTrash } from './build-drive-trash.ts';

export function buildDriveOperations(deps: Parameters<typeof buildDriveRead>[0]) {
  return {
    'google.drive-search': buildDriveSearch(deps),
    'google.drive-read': buildDriveRead(deps),
    'google.drive-create': buildDriveCreate(deps),
    'google.drive-change': buildDriveChange(deps),
    'google.drive-trash': buildDriveTrash(deps),
  };
}
