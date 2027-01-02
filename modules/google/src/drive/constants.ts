import { APIS_ORIGIN } from '../constants.ts';
import { MARKS_KEY } from '../sends/constants.ts';

export const FILE_SUBJECT_TYPE = 'google.file';
export const CREATE_EFFECT = 'google.drive-create';
export const CHANGE_EFFECT = 'google.drive-change';
export const TRASH_EFFECT = 'google.drive-trash';
export const FILES_URL = `${APIS_ORIGIN}/drive/v3/files`;
export const UPLOAD_URL = `${APIS_ORIGIN}/upload/drive/v3/files`;

// What nixie asks of each file that it reads, lists or writes.
export const FILE_FIELDS =
  'id,name,mimeType,size,modifiedTime,version,driveId,shared,trashed,webViewLink,appProperties';

export const DOC_TYPE = 'application/vnd.google-apps.document';
export const SHEET_TYPE = 'application/vnd.google-apps.spreadsheet';
export const SLIDES_TYPE = 'application/vnd.google-apps.presentation';
export const FOLDER_TYPE = 'application/vnd.google-apps.folder';

// Google refuses a property whose key and value are longer than this many bytes together.
const MOST_PROPERTY_BYTES = 124;

export const MOST_MARKS_CHARS = MOST_PROPERTY_BYTES - MARKS_KEY.length;

// The property that holds the mark of the action that made a file. It stands apart from the marks of
// the changes, because Google finds a property only by its whole value.
export const MADE_KEY = 'nixieMade';

// An upload hears nothing until Google has taken it all in and turned it into a Doc.
export const UPLOAD_LIMIT_MS = 60_000;

// Google's search can take this long to show a file that was just written.
export const SETTLES_WITHIN_MS = 5 * 60_000;

// What a card says of a file that is not private.
export const SHARED_FIELD = { label: 'Shared', value: 'Others can read this file' };
export const FILE_GONE = 'Google no longer has this file.';
