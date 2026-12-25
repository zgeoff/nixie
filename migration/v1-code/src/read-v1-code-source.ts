import type { V1Source } from '@heynixie/v1-import/extension';
import { z } from 'zod';
import type { V1CodeRecord, V1CodeSource } from './types.ts';

const fileRow = z.object({
  file_id: z.string().min(1),
  thread: z.string().min(1),
  sequence: z.int(),
  position: z.int().min(0),
  bytes: z.int().min(0),
  media_type: z.string().min(1),
});

const sendRow = z.object({
  sequence: z.int(),
  file_id: z.string().min(1),
  thread: z.string().min(1),
});

const taskRow = z.object({ task_id: z.string().min(1) });

const recordRow = z.object({
  sequence: z.int(),
  recorded_at: z.int(),
  thread: z.string().nullable(),
  parent: z.int().nullable(),
});

// Reads v1's code tables and the records they point at. Throws when a row breaks v1's schema, which
// only a damaged source can hold.
export function readV1CodeSource(source: V1Source): V1CodeSource {
  const files = z
    .array(fileRow)
    .parse(
      source.all(
        'select file_id, thread, sequence, position, bytes, media_type from code_files order by sequence, position',
      ),
    );

  const sends = z
    .array(sendRow)
    .parse(source.all('select sequence, file_id, thread from code_file_sends order by sequence'));

  const fileless = z.array(recordRow).parse(
    source.all(
      `select result.sequence, result.recorded_at, result.thread, result.parent
        from records result join records call on call.sequence = result.parent
        where result.kind = 'tool_result' and call.kind = 'tool_called'
          and json_extract(call.payload, '$.tool') = 'code.run'
          and result.sequence not in (select sequence from code_files)
        order by result.sequence`,
    ),
  );

  const listed = z.array(recordRow).parse(
    source.all(
      `select sequence, recorded_at, thread, parent from records where sequence in (
          select sequence from code_files union select sequence from code_file_sends)`,
    ),
  );

  const tasks = z.array(taskRow).parse(source.all('select task_id from tasks'));

  return {
    files: files.map((row) => ({
      fileID: row.file_id,
      thread: row.thread,
      sequence: row.sequence,
      position: row.position,
      bytes: row.bytes,
      mediaType: row.media_type,
    })),
    sends: sends.map((row) => ({
      sequence: row.sequence,
      fileID: row.file_id,
      thread: row.thread,
    })),
    resultsWithoutFiles: fileless.map((row) => row.sequence),
    records: new Map(
      [...listed, ...fileless].map((row): [number, V1CodeRecord] => [
        row.sequence,
        {
          sequence: row.sequence,
          recordedAtMs: row.recorded_at,
          thread: row.thread,
          parent: row.parent,
        },
      ]),
    ),
    taskIDs: new Set(tasks.map((row) => row.task_id)),
  };
}
