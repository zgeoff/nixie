import type { CallsOptions } from '@heynixie/calls';

type CallParent = Awaited<ReturnType<CallsOptions['resolveCallParent']>>;

interface PresentAgent {
  readonly agentID: string;
  readonly inboxID: string;
  readonly name: string;
}

// The agent that a call the user starts rings, of the active agents in its thread. With several, the
// user says which one, because nothing else could tell them apart.
export function pickCallParent(
  threadID: string,
  present: readonly PresentAgent[],
  agentID: string | undefined,
): CallParent {
  if (present.length === 0) {
    return { kind: 'no-agent' };
  }

  const agents = present.map((agent) => ({ agentID: agent.agentID, name: agent.name }));
  const [only, ...others] = present;
  const named = agentID === undefined ? undefined : present.find((one) => one.agentID === agentID);

  if (agentID !== undefined && named === undefined) {
    return { kind: 'unknown-agent', agents };
  }

  const chosen = named ?? (others.length === 0 ? only : undefined);

  return chosen === undefined
    ? { kind: 'choose-agent', agents }
    : { kind: 'found', threadID, agentID: chosen.agentID, agentInboxID: chosen.inboxID };
}
