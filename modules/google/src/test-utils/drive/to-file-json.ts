import type { StoredFile } from './types.ts';

// A file as the API answers it, with only the fields that the request asks for. A file in a shared drive
// says nothing of its sharing.
export function toFileJSON(file: StoredFile, fields: string | null): Record<string, unknown> {
  const isOwnType = file.mimeType.startsWith('application/vnd.google-apps.');

  const every: Record<string, unknown> = {
    kind: 'drive#file',
    id: file.id,
    name: file.name,
    mimeType: file.mimeType,
    ...(isOwnType ? {} : { size: String(file.bytes.byteLength) }),
    modifiedTime: file.modifiedTime,
    version: file.version,
    ...(file.driveID === null ? { shared: file.isShared } : { driveId: file.driveID }),
    trashed: file.isTrashed,
    webViewLink: `https://drive.google.com/file/d/${file.id}/view`,
    appProperties: file.appProperties,
  };

  const asked = new Set((fields ?? 'kind,id,name,mimeType').split(','));

  return Object.fromEntries(Object.entries(every).filter(([name]) => asked.has(name)));
}
