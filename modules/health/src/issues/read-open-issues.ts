import type { ReadTx } from '@heynixie/kernel';
import type { HealthScope } from '../types.ts';
import type { OpenIssue } from './types.ts';

// Every open issue, the longest open first.
export async function readOpenIssues(
  tx: Pick<ReadTx<HealthScope>, 'db'>,
): Promise<readonly OpenIssue[]> {
  const rows = await tx.db
    .selectFrom('health_issues')
    .selectAll()
    .orderBy('opened_at_ms')
    .orderBy('part')
    .orderBy('issue_key')
    .execute();

  return rows.map((row) => ({
    issueID: row.issue_id,
    part: row.part,
    key: row.issue_key,
    text: row.text,
    needsUser: row.needs_user === 1,
    threadID: row.thread_id,
    openedAtMs: row.opened_at_ms,
    rewordedAtMs: row.reworded_at_ms,
  }));
}
