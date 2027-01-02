import { css } from '@heynixie/design-system/css';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../../system/act/build-operation-query.ts';
import { useActors } from '../../../system/actors/use-actors.ts';
import type { ApprovalFieldProps } from '../../../system/modules/types.ts';
import { pickField } from '../../../system/utils/pick-field.ts';
import { useNixieClient } from '../../../system/utils/use-nixie-client.ts';
import { useThreadAgents } from '../threads/use-thread-agents.ts';

// The drawing has no caller. An omitted target keeps the agent that asked or takes the
// owner's default. The recorded field and the version sent with the answer stay untouched.
export function ScheduleAgent(props: ApprovalFieldProps): ReactNode {
  const nixie = useNixieClient();
  const actors = useActors();
  const agents = useThreadAgents();

  const read = useQuery({
    ...buildOperationQuery(nixie, 'kernel.result', { actionID: props.actionID }),
    staleTime: Number.POSITIVE_INFINITY,
  });

  const input = read.data?.input;

  const name =
    input?.kind === 'present' && !read.isError
      ? pickAgentName(input.value, props, actors, agents)
      : null;

  const label = name ?? props.field;

  return (
    <span className={css({ display: 'block', truncate: true })} title={label}>
      {label}
    </span>
  );
}

function pickAgentName(
  input: unknown,
  props: ApprovalFieldProps,
  actors: ReturnType<typeof useActors>,
  agents: ReturnType<typeof useThreadAgents>,
): string | null {
  if (typeof pickField(input, 'message') !== 'string' || pickField(input, 'when') === undefined) {
    return null;
  }

  const target = pickField(input, 'agentID');

  if (target === undefined) {
    return props.actorID === actors.youID
      ? 'Your default agent'
      : (actors.labels.get(props.actorID) ?? null);
  }

  if (typeof target !== 'string' || target !== props.field || agents.isError) {
    return null;
  }

  const named = agents.agents?.filter(
    (agent) => agent.agentID === target && agent.state === 'active',
  );

  return named?.length === 1 ? (named[0]?.name ?? null) : null;
}
