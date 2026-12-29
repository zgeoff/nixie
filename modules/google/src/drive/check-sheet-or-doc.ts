import { SendRefusedError } from '@heynixie/kernel';
import { DOC_TYPE, SHEET_TYPE } from './constants.ts';
import type { DriveFile } from './types.ts';

export function checkSheetOrDoc(
  file: DriveFile,
  mimeType: typeof DOC_TYPE | typeof SHEET_TYPE,
): void {
  if (file.facts.isTrashed) {
    throw new SendRefusedError('The file is in the trash.', { changed: 'nothing' });
  }

  if (file.facts.mimeType !== mimeType) {
    throw new SendRefusedError(pickOtherTool(file.facts.mimeType), { changed: 'nothing' });
  }
}

function pickOtherTool(mimeType: string): string {
  if (mimeType === SHEET_TYPE) {
    return 'This file is a Google Sheet. Use drive_edit_sheet to change its cells.';
  }

  if (mimeType === DOC_TYPE) {
    return 'This file is a Google Doc. Use drive_read to read it or drive_edit_doc to change passages.';
  }

  return 'Use drive_read to read this file. To replace the contents of a text file, use drive_change.';
}
