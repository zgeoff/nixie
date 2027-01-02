import type { PartIssue } from '@heynixie/kernel';

// An issue that is open now.
export interface OpenIssue {
  readonly issueID: string;
  readonly part: string;
  readonly key: string;
  readonly text: string;
  readonly needsUser: boolean;

  // The thread it is about, or null.
  readonly threadID: string | null;
  readonly openedAtMs: number;

  // When its text last changed, or null when it says what it opened with.
  readonly rewordedAtMs: number | null;
}

// What one run of a check says of its part. canClose is false while the check's first look hasn't
// ended.
export type CheckOutcome =
  | { readonly kind: 'reported'; readonly issues: readonly PartIssue[]; readonly canClose: boolean }
  | { readonly kind: 'failed' };

export interface IssueChanges {
  readonly opens: readonly (PartIssue & { readonly part: string })[];
  readonly changes: readonly { readonly issueID: string; readonly issue: PartIssue }[];
  readonly closes: readonly OpenIssue[];
}
