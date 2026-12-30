import { AGENT_SUBJECT_TYPE, LIFETIME_SUBJECT_TYPE } from '../constants.ts';
import type { AgentsReadTx } from '../state/types.ts';
import type { AgentsParts } from './types.ts';

export async function readRetiringQuestions(
  tx: AgentsReadTx,
  parts: AgentsParts,
  agentID: string,
  lifetimeID: string | null,
) {
  const waiting = await parts.options.readWaitingQuestions?.(tx.wired, {
    stop: lifetimeID === null ? null : { type: LIFETIME_SUBJECT_TYPE, id: lifetimeID },
    change: { type: AGENT_SUBJECT_TYPE, id: agentID },
  });

  return waiting ?? [];
}
