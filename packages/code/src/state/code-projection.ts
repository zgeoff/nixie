import type { ProjectedEvent, Projection, Sql } from '@heynixie/core';
import { isRecord } from '@zgeoff/std';
import { CODE_KINDS } from '../constants.ts';

// Reads only the event, so a rebuild gives the same rows. Forgetting an event removes every row it
// added.
export const codeProjection: Projection = {
  owner: 'code',
  name: 'runs',
  version: '1',
  kinds: [CODE_KINDS.ran, CODE_KINDS.fileSent],
  reset(sql) {
    sql.run('DELETE FROM code_runs');
    sql.run('DELETE FROM code_files');
    sql.run('DELETE FROM code_sends');
  },
  apply(sql, event) {
    if (event.kind === CODE_KINDS.ran) {
      applyRan(sql, event);
    } else {
      applyFileSent(sql, event);
    }
  },
  forget(sql, event) {
    sql.run('DELETE FROM code_runs WHERE event_id = ?', event.eventID);
    sql.run('DELETE FROM code_files WHERE event_id = ?', event.eventID);
    sql.run('DELETE FROM code_sends WHERE event_id = ?', event.eventID);
  },
};

function applyRan(sql: Sql, event: ProjectedEvent): void {
  const scope = event.open?.['scope'];
  const files = event.open?.['files'];

  if (typeof scope !== 'string' || !Array.isArray(files)) {
    return;
  }

  sql.run(
    'INSERT INTO code_runs (run_id, event_id, scope) VALUES (?, ?, ?)',
    event.subject.id,
    event.eventID,
    scope,
  );

  for (const written of files) {
    const fields = readOpenFile(written);

    if (fields !== null) {
      sql.run(
        `INSERT INTO code_files (file_id, run_id, event_id, scope, bytes, media_type)
          VALUES (?, ?, ?, ?, ?, ?)`,
        fields.file,
        event.subject.id,
        event.eventID,
        scope,
        fields.bytes,
        fields.mediaType,
      );
    }
  }
}

function readOpenFile(
  value: unknown,
): { readonly file: string; readonly bytes: number; readonly mediaType: string } | null {
  if (!isRecord(value)) {
    return null;
  }

  const file = value['file'];
  const bytes = value['bytes'];
  const mediaType = value['mediaType'];

  return typeof file === 'string' && typeof bytes === 'number' && typeof mediaType === 'string'
    ? { file, bytes, mediaType }
    : null;
}

function applyFileSent(sql: Sql, event: ProjectedEvent): void {
  const scope = event.open?.['scope'];

  if (typeof scope === 'string') {
    sql.run(
      'INSERT INTO code_sends (event_id, file_id, scope) VALUES (?, ?, ?)',
      event.eventID,
      event.subject.id,
      scope,
    );
  }
}
