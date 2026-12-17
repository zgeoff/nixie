import type { Thread } from '@heynixie/agent';

const SCOPE_ID = /^[A-Za-z0-9_-]{1,64}$/u;

export interface TurnScope {
  readonly scopeID?: string;
}

// The scope a new turn records in the clear, which a forget keeps, so a scope that could hold
// words fails the pass.
export function pickTurnScope(thread: Pick<Thread, 'threadID' | 'scopeID'>): TurnScope {
  const scopeID = thread.scopeID;

  if (scopeID === undefined) {
    return {};
  }

  if (!SCOPE_ID.test(scopeID)) {
    throw new TypeError(
      `the thread ${thread.threadID} has a scope that is not a token of letters, digits, - and _ (it has ${String(scopeID.length)} characters)`,
    );
  }

  return { scopeID };
}
