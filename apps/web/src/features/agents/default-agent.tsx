import { ConfirmDialog } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { AgentChangeStatus } from './agent-change-status.tsx';
import type { ListedAgent } from './types.ts';
import { useAgentChange } from './use-agent-change.ts';

interface DefaultAgentProps {
  readonly agent: ListedAgent;
  readonly name: string;
  readonly onClose: () => void;
}

// Asks before new threads start with another agent. You can change it back, so nothing here is pink.
export function DefaultAgent(props: DefaultAgentProps): ReactNode {
  const agent = props.agent;
  const name = props.name;
  const onClose = props.onClose;
  const change = useAgentChange('agents.choose-default', agent, onClose);

  return (
    <ConfirmDialog
      cancelLabel="Cancel"
      confirmLabel="Make default"
      heading={`Make ${name} the default agent?`}
      isDisabled={change.isPending || change.questionID !== null}
      isPending={change.isBusy}
      onCancel={onClose}
      onConfirm={() => {
        change.mutate({ agentID: agent.agentID });
      }}
      status={
        <AgentChangeStatus change={change}>Couldn’t change the default agent.</AgentChangeStatus>
      }
      tone="main"
    >
      {name} will join new threads unless you choose another agent. Existing threads keep their
      agents.
    </ConfirmDialog>
  );
}
