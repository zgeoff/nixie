import type { ActionResult } from '../types.ts';

// Which words of an action are private: all of them, or those of a line of its card.
export interface ActionPrivacy {
  readonly isSummaryPrivate: boolean;
  readonly hasPrivateLine: boolean;
}

// A refusal or a failure can quote the words of its action, so it is private when they are. A
// refusal beside one private line stays open, because its feature chose the words of both.
export function isPrivateEnd(result: ActionResult, privacy: ActionPrivacy): boolean {
  const isFailure =
    result.kind === 'failed' || (result.kind === 'sent' && result.outcome.kind === 'failed');

  return (
    (privacy.isSummaryPrivate && (result.kind === 'refused' || result.kind === 'failed')) ||
    (privacy.hasPrivateLine && isFailure)
  );
}
