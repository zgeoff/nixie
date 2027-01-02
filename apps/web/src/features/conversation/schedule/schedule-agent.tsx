import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../../system/act/build-operation-query.ts';
import { useActors } from '../../../system/actors/use-actors.ts';
import type { ApprovalFieldProps } from '../../../system/modules/types.ts';
import { pickField } from '../../../system/utils/pick-field.ts';
import { useNixieClient } from '../../../system/utils/use-nixie-client.ts';
import { useThreadAgents } from '../threads/use-thread-agents.ts';

const LOADING = 'Loading the agent';
const NOT_LOADED = 'The agent’s name did not load';
const GONE = 'An agent that no longer exists';

// The agent that a scheduled thread is for, by name. The drawing has no caller, so a request that
// names no agent takes the one that asked, or your default when you asked.
export function ScheduleAgent(props: ApprovalFieldProps): ReactNode {
  const nixie = useNixieClient();
  const actors = useActors();
  const agents = useThreadAgents();

  const read = useQuery({
    ...buildOperationQuery(nixie, 'kernel.result', { actionID: props.actionID }),
    staleTime: Number.POSITIVE_INFINITY,
  });

  if (read.isPending) {
    return LOADING;
  }

  const input = read.data?.input;
  const value = input?.kind === 'present' ? input.value : undefined;
  const named = pickAgentName(agents, props.field);

  // without the request, the recorded field may be an ID or a sentence about the default
  if (pickField(value, 'when') === undefined) {
    return named === GONE ? NOT_LOADED : named;
  }

  if (pickField(value, 'agentID') !== undefined) {
    return named;
  }

  if (props.actorID !== actors.youID) {
    return actors.labels.get(props.actorID) ?? (actors.isSettled ? pickMissing(actors) : LOADING);
  }

  const own = agents.agents?.find((agent) => agent.agentID === agents.defaultAgentID)?.name;

  return own === undefined || own === null ? 'Your default agent' : `${own}, your default agent`;
}

function pickAgentName(read: ReturnType<typeof useThreadAgents>, agentID: string): string {
  const agent = read.agents?.find((each) => each.agentID === agentID);

  if (agent !== undefined) {
    return agent.name ?? 'Unnamed agent';
  }

  if (read.isError) {
    return NOT_LOADED;
  }

  return read.agents === undefined ? LOADING : GONE;
}

function pickMissing(actors: ReturnType<typeof useActors>): string {
  return actors.isLoaded ? GONE : NOT_LOADED;
}
