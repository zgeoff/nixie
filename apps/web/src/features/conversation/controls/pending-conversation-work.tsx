import { useMutation, useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../../styled-system/css';
import {
  buildOperationKey,
  buildOperationQuery,
} from '../../../system/act/build-operation-query.ts';
import { PressWait } from '../../../system/act/press-wait.tsx';
import { runOperation } from '../../../system/act/run-operation.ts';
import { usePress } from '../../../system/act/use-press.ts';
import { TextAction } from '../../../system/design/text-action/text-action.tsx';
import { describePressError } from '../../../system/errors/describe-press-error.ts';
import { useWebModules } from '../../../system/modules/use-web-modules.ts';
import { ShownTime } from '../../../system/shell/shown-time.tsx';
import type { InboxID } from '../../../system/types.ts';
import { useNixieClient } from '../../../system/utils/use-nixie-client.ts';
import { readThreadActions } from '../turns/read-thread-actions.ts';
import { collectQueuedSendIDs } from './collect-queued-send-ids.ts';
import { isConversationAction } from './is-conversation-action.ts';

interface PendingConversationWorkProps {
  readonly isOpen: boolean;
  readonly disabled: boolean;
  readonly threadID: string;

  // the inbox of each agent whose sends may wait
  readonly inboxIDs: readonly InboxID[];
}

interface CancellationTarget {
  readonly kind: 'send' | 'timer';
  readonly id: string;
}

const pendingRow = css({
  display: 'flex',
  alignItems: 'center',
  gap: '4',
  justifyContent: 'space-between',
  minHeight: '44px',
  overflowWrap: 'anywhere',
  color: 'text',
});

const heading = css({ textStyle: 'menuGroup', color: 'text' });

export function PendingConversationWork(props: PendingConversationWorkProps): ReactNode {
  const nixie = useNixieClient();
  const modules = useWebModules();

  const actions = useQuery({
    queryKey: [...buildOperationKey('kernel.activity'), 'conversation-queued', props.inboxIDs],
    queryFn: async () => {
      const reads = await Promise.all(
        props.inboxIDs.map((inboxID) => readThreadActions(nixie, { state: 'open' }, inboxID)),
      );

      return reads.flat();
    },
    enabled: props.isOpen,
  });

  const waits = useQuery({
    ...buildOperationQuery(nixie, 'threads.list-waits', {}),
    enabled: props.isOpen,
  });

  const cancelSend = usePress('conversation.stop', actions.data);
  const cancelWait = usePress('threads.stop-wait', waits.data);

  const cancelled = useMutation({
    mutationFn: async (target: CancellationTarget) => {
      await match(target.kind)
        .with('send', async () => {
          await runOperation(cancelSend, { threadID: props.threadID, sendIDs: [target.id] });
        })
        .with('timer', async () => {
          await runOperation(cancelWait, { triggerID: target.id });
        })
        .exhaustive();
    },
    onSuccess: () => Promise.all([actions.refetch(), waits.refetch()]),
  });

  const timerTriggers = new Set<string>(modules.flatMap((module) => module.timerTriggers ?? []));

  const timers = (waits.data ?? []).filter(
    (wait) => wait.threadID === props.threadID && timerTriggers.has(wait.on),
  );

  // Two agents can both have a part in one action, which then comes back from each of their reads.
  const labels = new Map(
    (actions.data ?? [])
      .filter((record) => isConversationAction(record, props.inboxIDs))
      .flatMap((record) =>
        collectQueuedSendIDs([record]).map(
          (id) => [id, record.summary?.sentence ?? record.operation] as const,
        ),
      ),
  );

  const sends = [...labels].map(([id, label]) => ({ id, label }));
  const isDisabled = props.disabled || cancelled.isPending;

  return (
    <div className={css({ display: 'grid', gap: '1', textStyle: 'note', color: 'text.muted' })}>
      {actions.isPending ? <p>Loading outgoing sends…</p> : null}
      {actions.isError ? (
        <p role="alert" className={pendingRow}>
          Couldn’t load outgoing sends.
          <TextAction
            size="note"
            aria-label="Retry outgoing sends"
            onClick={() => void actions.refetch()}
          >
            Retry
          </TextAction>
        </p>
      ) : null}
      {actions.isSuccess && sends.length === 0 ? <p>No outgoing sends waiting.</p> : null}
      {sends.length > 0 ? <h3 className={heading}>Pending outgoing sends</h3> : null}
      {sends.map((send) => (
        <div key={send.id} className={pendingRow}>
          <p>{send.label}</p>
          <TextAction
            size="note"
            aria-label={`Cancel outgoing send, ${send.label}`}
            disabled={isDisabled}
            onClick={() => {
              cancelled.mutate({ kind: 'send', id: send.id });
            }}
          >
            Cancel
          </TextAction>
        </div>
      ))}
      {waits.isPending ? <p>Loading timers…</p> : null}
      {waits.isError ? (
        <p role="alert" className={pendingRow}>
          Couldn’t load timers.
          <TextAction size="note" aria-label="Retry timers" onClick={() => void waits.refetch()}>
            Retry
          </TextAction>
        </p>
      ) : null}
      {waits.isSuccess && timers.length === 0 ? <p>No timers set by agents.</p> : null}
      {timers.length > 0 ? <h3 className={heading}>Timers set by agents</h3> : null}
      {timers.map((timer) => {
        const label =
          timer.note ??
          timer.waitsFor ??
          (timer.on === 'conversation.quiet' ? 'When this thread goes quiet' : timer.on);

        return (
          <div key={timer.triggerID} className={pendingRow}>
            <div>
              <p>{label}</p>
              <p className={css({ color: 'text.muted' })}>
                Set by {timer.setBy}
                {timer.waitsFor !== null && timer.waitsFor !== label
                  ? ` · ${timer.waitsFor}`
                  : null}
                {timer.nextAt === null ? null : (
                  <>
                    {' '}
                    · Next <ShownTime atMs={timer.nextAt} />
                  </>
                )}
              </p>
            </div>
            <TextAction
              size="note"
              aria-label={`Cancel timer, ${label}`}
              disabled={isDisabled}
              onClick={() => {
                cancelled.mutate({ kind: 'timer', id: timer.triggerID });
              }}
            >
              Cancel
            </TextAction>
          </div>
        );
      })}
      <PressWait press={cancelSend} />
      <PressWait press={cancelWait} />
      {cancelled.isSuccess ? (
        <p role="status">
          {cancelled.variables.kind === 'send' ? 'Send cancellation recorded.' : 'Timer cancelled.'}
        </p>
      ) : null}
      {cancelled.isError ? (
        <p role="alert">
          {describePressError('The cancellation did not finish.', cancelled.error)}
        </p>
      ) : null}
    </div>
  );
}
