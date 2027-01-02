import type { PartIssue } from '@heynixie/kernel';
import { CHECK_ISSUE_KEY, OPEN_AFTER_MS } from '../constants.ts';
import type { CheckOutcome, IssueChanges, OpenIssue } from './types.ts';

export interface PartFacts {
  readonly part: string;

  // The issues of this part that are open.
  readonly open: readonly OpenIssue[];
  readonly outcome: CheckOutcome;

  // When each key that waits to open was first reported, by the key.
  readonly pending: ReadonlyMap<string, number>;
  readonly nowMs: number;
}

interface PickedChanges extends IssueChanges {
  readonly pending: ReadonlyMap<string, number>;
}

// What one run of a part's check opens, changes and closes, and what still waits to open.
export function pickIssueChanges(facts: PartFacts): PickedChanges {
  const isFailed = facts.outcome.kind === 'failed';

  const reported =
    facts.outcome.kind === 'failed'
      ? [buildCheckIssue(facts.part)]
      : dropRepeatedKeys(facts.outcome.issues);

  const canClose = facts.outcome.kind === 'reported' && facts.outcome.canClose;

  // A check that ends its work keeps nothing of what it left out. One that failed breaks the run of
  // reports that a waiting issue needs.
  const carried = canClose || isFailed ? [] : facts.pending;

  const pending = new Map<string, number>(carried);

  const opens: (PartIssue & { part: string })[] = [];
  const changes: { issueID: string; issue: PartIssue }[] = [];

  for (const issue of reported) {
    const open = facts.open.find((one) => one.key === issue.key);

    if (open !== undefined) {
      pending.delete(issue.key);

      if (!isFailed && isChanged(open, issue)) {
        changes.push({ issueID: open.issueID, issue });
      }

      continue;
    }

    const sinceMs = facts.pending.get(issue.key) ?? facts.nowMs;

    if (issue.needsUser || facts.nowMs - sinceMs >= OPEN_AFTER_MS) {
      pending.delete(issue.key);
      opens.push({ ...issue, part: facts.part });
    } else {
      pending.set(issue.key, sinceMs);
    }
  }

  const keys = new Set(reported.map((issue) => issue.key));

  const closes = canClose ? facts.open.filter((open) => !keys.has(open.key)) : [];

  return { opens, changes, closes, pending };
}

function buildCheckIssue(part: string): PartIssue {
  return {
    key: CHECK_ISSUE_KEY,
    text: `nixie keeps failing to check the part ${part}.`,
    needsUser: false,
  };
}

// One issue for each key, the one that only the user can fix before any other.
function dropRepeatedKeys(issues: readonly PartIssue[]): readonly PartIssue[] {
  const byKey = new Map<string, PartIssue>();

  for (const issue of issues) {
    if (byKey.get(issue.key)?.needsUser !== true) {
      byKey.set(issue.key, issue);
    }
  }

  return [...byKey.values()];
}

function isChanged(open: OpenIssue, issue: PartIssue): boolean {
  return (
    open.text !== issue.text ||
    open.needsUser !== issue.needsUser ||
    open.threadID !== (issue.threadID ?? null)
  );
}
