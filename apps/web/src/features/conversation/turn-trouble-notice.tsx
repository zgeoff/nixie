import { css } from '@heynixie/design-system/css';
import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { formatRetryWait } from './format-retry-wait.ts';
import { pickWaitIdentity } from './pick-wait-identity.ts';
import type { RetryWait, TurnTrouble } from './types.ts';
import { useConversationCatchingUp } from './use-conversation-catching-up.ts';

export interface TurnTroubleNoticeProps {
  readonly threadID: string;

  // the agent of a group whose turns these are, which a retry names
  readonly agentID?: string | undefined;

  // a retired or held agent, whose turn nobody can try again
  readonly isAgentInactive?: boolean | undefined;
  readonly trouble: TurnTrouble;
  readonly retryWait: RetryWait | null;
  readonly agentLabel?: string | undefined;
}

const notice = css({
  color: 'textMuted',
  fontSize: 'sm',
  marginInline: 'auto',
  maxWidth: '3xl',
  paddingBlock: '2',
  paddingInline: '4',
  width: 'full',
});

// What went wrong with the conversation's last turns, above the composer, with a way to try again.
export function TurnTroubleNotice(props: TurnTroubleNoticeProps): ReactNode {
  const failedSummaries = props.trouble.failedSummaries;
  const failure = props.isAgentInactive === true ? null : pickFailureText(props);

  return (
    <>
      {failedSummaries === 0 ? null : (
        <p className={notice} role="alert">
          {props.agentLabel ?? 'nixie'} failed to summarize the conversation{' '}
          {failedSummaries === 1 ? 'once' : `${String(failedSummaries)} times in a row`}. You can
          keep chatting. If summaries keep failing, nixie rebuilds the conversation from recent
          messages and any previous summary.
        </p>
      )}
      {failure === null ? null : (
        <div className={notice}>
          <p role="alert">
            {props.agentLabel === undefined ? null : <strong>{props.agentLabel} </strong>}
            {failure}
          </p>
          {isRetryOffered(props.retryWait) ? (
            <RetryControl
              agentID={props.agentID}
              threadID={props.threadID}
              shown={pickWaitIdentity(props.retryWait) ?? props.trouble.failedTurnEventID}
            />
          ) : null}
        </div>
      )}
    </>
  );
}

function pickFailureText(props: TurnTroubleNoticeProps): string | null {
  if (props.retryWait !== null) {
    return formatRetryWait(props.retryWait);
  }

  if (props.trouble.failedTurnEventID === null) {
    return null;
  }

  // the agent's name stands before the words
  return `${props.agentLabel === undefined ? 'nixie failed' : 'Failed'} to answer. It waits until you retry or send a message.`;
}

// A retry can't bring back what the model needs, and the turn goes on by itself once it is back.
function isRetryOffered(wait: RetryWait | null): boolean {
  return wait === null || !('waitsFor' in wait);
}

const button = css({
  borderColor: 'borderStrong',
  borderWidth: '1px',
  paddingBlock: '1',
  paddingInline: '3',
  _disabled: { cursor: 'default', opacity: 0.5 },
});

interface RetryControlProps {
  readonly threadID: string;
  readonly agentID: string | undefined;

  // the wait or the failed turn that the page shows
  readonly shown: unknown;
}

function RetryControl(props: RetryControlProps): ReactNode {
  const press = usePress('conversation.retry', props.shown);
  const isCatchingUp = useConversationCatchingUp();

  const retry = useMutation({
    mutationFn: () =>
      runOperation(press, {
        threadID: props.threadID,
        ...(props.agentID === undefined ? {} : { agentID: props.agentID }),
      }),
  });

  return (
    <div>
      <button
        className={button}
        disabled={isCatchingUp || retry.isPending}
        onClick={() => {
          retry.mutate();
        }}
        type="button"
      >
        {retry.isPending ? 'Retrying…' : 'Retry'}
      </button>
      {retry.isError ? (
        <span role="status">
          {' '}
          {describePressError('The retry did not go through.', retry.error)}
        </span>
      ) : null}
      <PressWait press={press} />
    </div>
  );
}
