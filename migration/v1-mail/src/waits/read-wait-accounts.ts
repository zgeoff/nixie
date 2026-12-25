import type { ImportReport, TableAccount, V1Source } from '@heynixie/v1-import/extension';
import { z } from 'zod';
import { WAIT_TABLES } from '../constants.ts';
import { listV1Tables } from '../list-v1-tables.ts';

interface WaitAccounts extends Pick<ImportReport, 'accounted' | 'excluded'> {
  // the waits that were still open
  readonly openCount: number;
}

// Counts v1's waits for mail and texts, which all stay behind: no wait can start before you connect
// what it listens to.
export function readWaitAccounts(source: V1Source): WaitAccounts {
  const tables = listV1Tables(source);

  const rowsOf = new Map(
    WAIT_TABLES.filter((table) => tables.has(table)).map((table) => [
      table,
      readCount(source, `SELECT count(*) AS count FROM ${table}`),
    ]),
  );

  const openCount = rowsOf.has('wake_rules') ? readOpenCount(source, tables) : 0;
  const notes = [...rowsOf].filter(([table]) => table !== 'wake_rules');

  return {
    openCount,
    accounted: Object.fromEntries(
      [...rowsOf].map(([table, rows]): [string, TableAccount] => [
        table,
        { kind: 'rows', imported: 0, skipped: rows, pending: 0, unrepresentable: 0 },
      ]),
    ),
    excluded: [
      {
        table: 'wake_rules',
        rows: openCount,
        reason:
          'a wait for a mail or a text that was still open. Ask for it again once its mailbox or number is connected',
      },
      {
        table: 'wake_rules',
        rows: (rowsOf.get('wake_rules') ?? 0) - openCount,
        reason: 'a wait for a mail or a text that had ended',
      },
      ...notes.map(([table, rows]) => ({
        table,
        rows,
        reason: "a note that v1 kept about its waits, which don't come over",
      })),
    ].filter((entry) => entry.rows > 0),
  };
}

const countRow = z.object({ count: z.int() });

function readCount(source: V1Source, text: string, ...params: readonly number[]): number {
  return countRow.parse(source.get(text, ...params)).count;
}

// v1 writes no end for a wait that ran out, nor always for one whose task ended.
function readOpenCount(source: V1Source, tables: ReadonlySet<string>): number {
  const ofLiveTask = tables.has('tasks')
    ? `AND target_task_id NOT IN
        (SELECT task_id FROM tasks WHERE state IN ('done', 'failed', 'closed'))`
    : '';

  return readCount(
    source,
    `SELECT count(*) AS count FROM wake_rules
      WHERE ended_at IS NULL AND (expires_at IS NULL OR expires_at > ?) ${ofLiveTask}`,
    source.head.recordedAtMs,
  );
}
