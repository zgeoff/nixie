import { Dialog, Pressable } from '@heynixie/design-system';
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
    <Dialog
      footer={
        <>
          <Pressable
            disabled={change.isPending || change.questionID !== null}
            kind="sky"
            label="Make default"
            onClick={() => {
              change.mutate({ agentID: agent.agentID });
            }}
            size="medium"
          />
          <Pressable
            data-dialog-focus=""
            disabled={change.isBusy}
            kind="plain"
            label="Cancel"
            onClick={onClose}
            size="medium"
          />
        </>
      }
      heading={`Make ${name} the default agent?`}
      onDismiss={change.isBusy ? null : onClose}
    >
      <p>
        {name} will join new threads unless you choose another agent. Existing threads keep their
        agents.
      </p>
      <AgentChangeStatus change={change}>Couldn’t change the default agent.</AgentChangeStatus>
    </Dialog>
  );
}
