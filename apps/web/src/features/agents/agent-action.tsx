import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { PressWait } from '../../system/act/press-wait.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { SlippedCard } from '../../system/design/slipped-card/slipped-card.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { ListedAgent } from './types.ts';
import { useAgentChange } from './use-agent-change.ts';
import { useAgentTimedWork } from './use-agent-timed-work.ts';

interface AgentActionProps {
  readonly agent: ListedAgent;
  readonly name: string;
  readonly action: 'retire' | 'set-default';
  readonly onClose: () => void;
}

export function AgentAction(props: AgentActionProps): ReactNode {
  const isRetiring = props.action === 'retire';
  const operation = isRetiring ? 'agents.retire' : 'agents.choose-default';
  const change = useAgentChange(operation, props.agent, props.onClose);
  const timed = useAgentTimedWork(props.agent.agentID, isRetiring);
  const name = props.name;
  const approvals = props.agent.pendingApprovals ?? [];
  const label = isRetiring ? `Retire ${name}` : `Make ${name} the default agent`;
  const failure = isRetiring ? 'Couldn’t retire the agent.' : 'Couldn’t change the default agent.';

  return (
    <SlippedCard variant="panel">
      <div className={css({ padding: { base: '16px', md: '22px' } })}>
        <div aria-label={label} className={pageStyles.stack} role="group">
          {isRetiring ? (
            <>
              <p>Retire {name}? You can still read past messages in its threads.</p>
              {approvals.length === 0 ? (
                <p>This agent has no pending approvals to withdraw.</p>
              ) : (
                <>
                  <p>Nixie will withdraw these pending approvals.</p>
                  <ul aria-label="Approvals to withdraw">
                    {approvals.map((approval) => (
                      <li key={approval.shortID}>
                        {approval.operation} ({approval.shortID})
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {timed.isLoading ? <p role="status">Checking scheduled threads…</p> : null}
              {timed.failed ? (
                <p role="alert">
                  Couldn’t check scheduled threads.{' '}
                  <button className={pageStyles.button} onClick={timed.retry} type="button">
                    Try again
                  </button>
                </p>
              ) : null}
              {timed.groups.map((group) => (
                <div key={group.label}>
                  <p>{group.label}</p>
                  <ul aria-label={group.label}>
                    {group.items.map((item) => (
                      <li key={item.id}>{item.text}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </>
          ) : (
            <p>Use {name} for new threads when you don’t choose another agent?</p>
          )}
          <div className={pageStyles.actions}>
            <Pressable
              size="medium"
              kind={isRetiring ? 'pink' : 'sky'}
              label={isRetiring ? 'Retire agent' : 'Make default'}
              disabled={
                change.isPending || change.waitsForApproval || timed.isLoading || timed.failed
              }
              onClick={() => {
                change.mutate({ agentID: props.agent.agentID });
              }}
              type="button"
            />
            <Pressable
              label="Cancel"
              kind="plain"
              size="medium"
              disabled={change.isPending && change.press.state !== 'waiting-for-tap'}
              onClick={props.onClose}
              type="button"
            />
          </div>
          <PressWait press={change.press} />
          {change.waitsForApproval ? (
            <p role="status">Open Approvals to review this request.</p>
          ) : null}
          {change.error === null ? null : (
            <p role="alert">{describePressError(failure, change.error)}</p>
          )}
        </div>
      </div>
    </SlippedCard>
  );
}
