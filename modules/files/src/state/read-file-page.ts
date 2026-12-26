import type { ReadTx, SubjectRef } from '@heynixie/kernel';
import { FILES_SERVICE, PICTURE_TYPES } from '../constants.ts';
import type { FilesScope, ListedFile } from '../types.ts';
import { findSavedPayload } from './find-saved-payload.ts';

export interface FilePageRequest {
  readonly kind?: 'image' | 'other' | undefined;
  readonly feature?: string | undefined;
  readonly file?: string | undefined;
  readonly madeWith?: SubjectRef | undefined;
  readonly limit: number;
  readonly after?: number | undefined;
}

export interface FilePage {
  readonly files: readonly ListedFile[];

  // What a request for the page after this one passes as after, or null on the last page.
  readonly next: number | null;
}

// One page of the saved files, the last saved first. Your uploads and damaged files show only when
// the request names a file or what made it. A damaged file is dropped after the page is cut, so a
// page can hold fewer files than the limit and still have a next one.
export async function readFilePage(
  tx: ReadTx<FilesScope>,
  request: FilePageRequest,
): Promise<FilePage> {
  const isNamed = request.file !== undefined || request.madeWith !== undefined;

  let query = tx.db
    .selectFrom('files_files')
    .selectAll()
    .where('state', '=', 'saved')
    .where('is_listed', '=', 1);

  if (!isNamed) {
    query = query.where('feature', '!=', FILES_SERVICE);
  }

  if (request.kind !== undefined) {
    const operator = request.kind === 'image' ? 'in' : 'not in';

    query = query.where('media_type', operator, PICTURE_TYPES);
  }

  if (request.feature !== undefined) {
    query = query.where('feature', '=', request.feature);
  }

  if (request.file !== undefined) {
    query = query.where('file_id', '=', request.file);
  }

  if (request.madeWith !== undefined) {
    query = query
      .where('made_with_type', '=', request.madeWith.type)
      .where('made_with_id', '=', request.madeWith.id);
  }

  if (request.after !== undefined) {
    query = query.where('saved_seq', '<', request.after);
  }

  // one more than the page, which tells whether another page follows
  const rows = await query
    .orderBy('saved_seq', 'desc')
    .limit(request.limit + 1)
    .execute();

  const page = rows.slice(0, request.limit);

  const opened = await tx.readPayloads(
    page.flatMap((row) => (row.event_id === null ? [] : [row.event_id])),
  );

  const files = page.flatMap((row): ListedFile[] => {
    const payload = row.event_id === null ? undefined : opened.get(row.event_id);
    const found = payload === undefined ? null : findSavedPayload(payload);

    if (found === null || (found.kind === 'damaged' && !isNamed)) {
      return [];
    }

    return [
      {
        file: row.file_id,
        name: found.kind === 'found' ? found.payload.name : null,
        mediaType: row.media_type ?? '',
        bytes: row.bytes ?? 0,
        durationMs: found.kind === 'found' ? found.payload.durationMs : null,
        savedAtMs: row.saved_at_ms ?? 0,
        feature: row.feature ?? '',
        threadID: row.thread_id,
        madeWith:
          row.made_with_type === null || row.made_with_id === null
            ? null
            : { type: row.made_with_type, id: row.made_with_id },
      },
    ];
  });

  return { files, next: rows.length > page.length ? (page.at(-1)?.saved_seq ?? null) : null };
}
