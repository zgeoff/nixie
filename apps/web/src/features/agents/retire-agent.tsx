import { ConfirmDialog, FactList, Loading, ReadFailure } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { AgentChangeStatus } from './agent-change-status.tsx';
import type { ListedAgent } from './types.ts';
import { useAgentChange } from './use-agent-change.ts';
import { useAgentTimedWork } from './use-agent-timed-work.ts';
import { useApprovalTitles } from './use-approval-titles.ts';

interface RetireAgentProps {
  readonly agent: ListedAgent;
  readonly name: string;
  readonly onClose: () => void;
}

// Asks before an agent retires, with the work that stops with it.
export function RetireAgent(props: RetireAgentProps): ReactNode {
  const agent = props.agent;
  const name = props.name;
  const onClose = props.onClose;
  const change = useAgentChange('agents.retire', agent, onClose);
  const timed = useAgentTimedWork(agent.agentID);
  const titles = useApprovalTitles();

  const approvals = (agent.pendingApprovals ?? []).map((approval) => ({
    id: approval.shortID,
    text: titles.get(approval.shortID) ?? `${approval.operation} (${approval.shortID})`,
  }));

  const effects = [
    ...(approvals.length === 0 ? [] : [{ label: 'Approvals to withdraw', items: approvals }]),
    ...timed.groups,
  ];

  return (
    <ConfirmDialog
      cancelLabel="Cancel"
      confirmLabel="Retire agent"
      heading={`Retire ${name}?`}
      isDisabled={change.isPending || change.questionID !== null || timed.isLoading || timed.failed}
      isPending={change.isBusy}
      onCancel={onClose}
      onConfirm={() => {
        change.mutate({ agentID: agent.agentID });
      }}
      status={<AgentChangeStatus change={change}>Couldn’t retire the agent.</AgentChangeStatus>}
    >
      <p>
        You can’t undo this. {name} will stop working, but you can still read past messages in their
        threads.
      </p>
      {approvals.length === 0 ? <p>No pending approvals to withdraw.</p> : null}
      {timed.isLoading ? <Loading>Checking scheduled work…</Loading> : null}
      {timed.failed ? (
        <ReadFailure onRetry={timed.retry}>Couldn’t check scheduled work.</ReadFailure>
      ) : null}
      {effects.length === 0 ? null : (
        <FactList
          facts={effects.map((effect) => ({
            label: effect.label,
            value: (
              <ul aria-label={effect.label}>
                {effect.items.map((item) => (
                  <li key={item.id}>{item.text}</li>
                ))}
              </ul>
            ),
          }))}
        />
      )}
    </ConfirmDialog>
  );
}
