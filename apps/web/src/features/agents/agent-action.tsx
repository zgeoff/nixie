import type { ReactNode } from 'react';
import { useEffect, useRef } from 'react';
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

const effects = css({
  display: 'grid',
  gap: '2',
  paddingInlineStart: '4',
  borderInlineStartWidth: '3px',
  borderColor: 'bright.pink',
  textStyle: 'listDetail',
  overflowWrap: 'anywhere',
});

export function AgentAction(props: AgentActionProps): ReactNode {
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    heading.current?.focus();
  }, []);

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
          <h3 className={pageStyles.subheading} ref={heading} tabIndex={-1}>
            {label}?
          </h3>
          {isRetiring ? (
            <>
              <p>
                You can’t undo this. {name} will stop working, but you can still read past messages
                in their threads.
              </p>
              {approvals.length === 0 ? (
                <p className={pageStyles.muted}>No pending approvals to withdraw.</p>
              ) : (
                <>
                  <p className={css({ textStyle: 'noteStrong' })}>Approvals to withdraw</p>
                  <ul aria-label="Approvals to withdraw" className={effects}>
                    {approvals.map((approval) => (
                      <li key={approval.shortID}>
                        {approval.operation} ({approval.shortID})
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {timed.isLoading ? <p role="status">Checking scheduled work…</p> : null}
              {timed.failed ? (
                <p role="alert">
                  Couldn’t check scheduled work.{' '}
                  <Pressable
                    kind="plain"
                    size="small"
                    label="Try again"
                    onClick={timed.retry}
                    type="button"
                  />
                </p>
              ) : null}
              {timed.groups.map((group) => (
                <div key={group.label} className={css({ display: 'grid', gap: '2' })}>
                  <p className={css({ textStyle: 'noteStrong' })}>{group.label}</p>
                  <ul aria-label={group.label} className={effects}>
                    {group.items.map((item) => (
                      <li key={item.id}>{item.text}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </>
          ) : (
            <p>
              {name} will join new threads unless you choose another agent. Existing threads keep
              their agents.
            </p>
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
