import type { WiredTx, WriteTx } from '@heynixie/kernel';
import { ISSUE_KINDS, ISSUE_SUBJECT_TYPE } from '../constants.ts';
import type { HealthScope } from '../types.ts';
import type { IssueChanges } from './types.ts';

interface IssueNews {
  readonly issueID: string;
  readonly part: string;
  readonly text: string;
  readonly event: 'started' | 'cleared';
  readonly atMs: number;
}

// Tells whoever waits for platform issues that one started or cleared.
export type TellIssue = (wired: WiredTx, news: IssueNews) => Promise<void>;

interface IssueListeners {
  readonly tell: TellIssue;

  // Hears of each commit that changes what is open.
  readonly noteChanged: (wired: WiredTx) => Promise<void>;
}

// Opens, changes and closes issues, and tells of each that opens or closes in the same commit.
export async function writeIssueChanges(
  tx: WriteTx<HealthScope>,
  listeners: IssueListeners,
  changes: IssueChanges,
): Promise<void> {
  for (const closed of changes.closes) {
    const subject = { type: ISSUE_SUBJECT_TYPE, id: closed.issueID } as const;

    await tx.append({ kind: ISSUE_KINDS.closed, subject });

    await listeners.tell(tx.wired, {
      issueID: closed.issueID,
      part: closed.part,
      text: closed.text,
      event: 'cleared',
      atMs: tx.nowMs,
    });
  }

  for (const change of changes.changes) {
    await tx.append({
      kind: ISSUE_KINDS.changed,
      subject: { type: ISSUE_SUBJECT_TYPE, id: change.issueID },
      clear: {
        text: change.issue.text,
        needsUser: change.issue.needsUser,
        threadID: change.issue.threadID ?? null,
      },
    });
  }

  for (const issue of changes.opens) {
    const subject = tx.newSubject(ISSUE_SUBJECT_TYPE);

    await tx.append({
      kind: ISSUE_KINDS.opened,
      subject,
      clear: {
        part: issue.part,
        key: issue.key,
        text: issue.text,
        needsUser: issue.needsUser,
        threadID: issue.threadID ?? null,
      },
    });

    await listeners.tell(tx.wired, {
      issueID: subject.id,
      part: issue.part,
      text: issue.text,
      event: 'started',
      atMs: tx.nowMs,
    });
  }

  await listeners.noteChanged(tx.wired);
}
