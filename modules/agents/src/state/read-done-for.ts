import type { SubjectRef } from '@heynixie/kernel';
import { LIFETIME_SUBJECT_TYPE } from '../constants.ts';
import { readAgents } from './read-agents.ts';
import type { AgentReadParts, StoredAgent } from './read-agents.ts';
import type { AgentsReadTx } from './types.ts';

// The agents that the work is done for, whichever actor does it, as the lifetimes in its cause say.
export function readDoneFor(
  tx: AgentsReadTx,
  parts: AgentReadParts,
  cause: readonly SubjectRef[],
): Promise<readonly StoredAgent[]> {
  const lifetimeIDs = cause.flatMap((subject) =>
    subject.type === LIFETIME_SUBJECT_TYPE ? [subject.id] : [],
  );

  return lifetimeIDs.length === 0
    ? Promise.resolve([])
    : readAgents(tx, parts, { kind: 'lifetimes', lifetimeIDs });
}
