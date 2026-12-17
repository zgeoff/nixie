import type { ReadTx } from '@heynixie/kernel';
import { describeUnreadable } from '../run/describe-unreadable.ts';
import type { CodeScope } from '../types.ts';

interface StoredFile {
  readonly file: string;
  readonly run: string;
  readonly eventID: string;
  readonly name: string;
  readonly bytes: number;
  readonly mediaType: string;
  readonly content: Uint8Array;
}

export type StoredRead =
  | { readonly kind: 'found'; readonly stored: StoredFile }
  | { readonly kind: 'not-found' }
  | { readonly kind: 'damaged'; readonly message: string };

// A file the caller's scope holds, or one a send handed to it, with its name and bytes. An unknown
// file, another scope's file and a forgotten one are not found; a damaged one says so.
export async function readStoredFile(
  tx: ReadTx<CodeScope>,
  scope: string,
  file: string,
  isSentFileVisible: boolean,
): Promise<StoredRead> {
  const row = await tx.db
    .selectFrom('code_files')
    .select(['run_id', 'event_id', 'bytes', 'media_type'])
    .where('file_id', '=', file)
    .where((eb) =>
      isSentFileVisible
        ? eb.or([
            eb('scope', '=', scope),
            eb.exists(
              eb
                .selectFrom('code_sends')
                .select('code_sends.event_id')
                .whereRef('code_sends.file_id', '=', 'code_files.file_id')
                .where('code_sends.scope', '=', scope),
            ),
          ])
        : eb('scope', '=', scope),
    )
    .executeTakeFirst();

  if (row === undefined) {
    return { kind: 'not-found' };
  }

  const payload = await tx.readPayload(row.event_id);
  const content = await tx.readAttachment(row.event_id, file);

  if (payload.kind === 'damaged' || content.kind === 'damaged') {
    return { kind: 'damaged', message: describeUnreadable(file, 'damaged') };
  }

  if (payload.kind === 'erased' || content.kind === 'erased') {
    return { kind: 'not-found' };
  }

  const path = payload.payload['path'];
  const shown = typeof path === 'string' ? path : file;

  return {
    kind: 'found',
    stored: {
      file,
      run: row.run_id,
      eventID: row.event_id,
      name: shown.slice(shown.lastIndexOf('/') + 1),
      bytes: row.bytes,
      mediaType: row.media_type,
      content: content.bytes,
    },
  };
}
