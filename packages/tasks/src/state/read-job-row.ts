import type { WriteTx } from '@heynixie/core';
import type { JobRow } from '../types.ts';
import { parseJobRow } from './parse-job-row.ts';

export function readJobRow(tx: WriteTx, jobID: string): JobRow | null {
  const row = tx.get('SELECT * FROM tasks_jobs WHERE job_id = ?', jobID);

  return row === undefined ? null : parseJobRow(row);
}
