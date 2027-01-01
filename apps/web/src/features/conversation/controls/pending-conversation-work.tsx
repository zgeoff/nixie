import { useMutation, useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import {
  buildOperationKey,
  buildOperationQuery,
} from '../../../system/act/build-operation-query.ts';
import { PressWait } from '../../../system/act/press-wait.tsx';
import { runOperation } from '../../../system/act/run-operation.ts';
import { usePress } from '../../../system/act/use-press.ts';
import { Disclosure } from '../../../system/design/disclosure/disclosure.tsx';
import { describePressError } from '../../../system/errors/describe-press-error.ts';
import { useWebModules } from '../../../system/modules/use-web-modules.ts';
import { pageStyles } from '../../../system/shell/page-styles.ts';
import { CONVERSATION_THREAD_ID } from '../../../system/timeline/constants.ts';
import type { InboxID } from '../../../system/types.ts';
import { useNixieClient } from '../../../system/utils/use-nixie-client.ts';
import { readThreadActions } from '../turns/read-thread-actions.ts';
import { collectQueuedSendIDs } from './collect-queued-send-ids.ts';
import { isConversationAction } from './is-conversation-action.ts';

interface PendingConversationWorkProps {
  readonly disabled: boolean;

  // the inbox of each agent whose sends may wait
  readonly inboxIDs: readonly InboxID[];
}

interface CancellationTarget {
  readonly kind: 'send' | 'timer';
  readonly id: string;
}

export function PendingConversationWork(props: PendingConversationWorkProps): ReactNode {
  const nixie = useNixieClient();
  const modules = useWebModules();
  const [isOpen, setOpen] = useState(false);

  const actions = useQuery({
    queryKey: [...buildOperationKey('kernel.activity'), 'conversation-queued', props.inboxIDs],
    queryFn: async () => {
      const reads = await Promise.all(
        props.inboxIDs.map((inboxID) => readThreadActions(nixie, { state: 'open' }, inboxID)),
      );

      return reads.flat();
    },
    enabled: isOpen,
  });

  const waits = useQuery({
    ...buildOperationQuery(nixie, 'threads.list-waits', {}),
    enabled: isOpen,
  });

  const cancelSend = usePress('conversation.stop', actions.data);
  const cancelWait = usePress('threads.stop-wait', waits.data);

  const cancelled = useMutation({
    mutationFn: async (target: CancellationTarget) => {
      await match(target.kind)
        .with('send', async () => {
          await runOperation(cancelSend, { sendIDs: [target.id] });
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
    (wait) => wait.threadID === CONVERSATION_THREAD_ID && timerTriggers.has(wait.on),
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

  return (
    <Disclosure
      label="Queued sends and timers"
      aria-label="Queued sends and timers"
      onToggle={(event) => {
        setOpen(event.currentTarget.open);
      }}
    >
      {actions.isFetching || waits.isFetching ? <p>Reading queued sends and timers…</p> : null}
      {actions.isError || waits.isError ? (
        <p role="alert">Could not read queued sends and timers.</p>
      ) : null}
      {actions.isSuccess && waits.isSuccess && sends.length === 0 && timers.length === 0 ? (
        <p>No queued sends or timers.</p>
      ) : null}
      {sends.map((send) => (
        <p key={send.id}>
          <button
            className={pageStyles.button}
            disabled={props.disabled || cancelled.isPending}
            onClick={() => {
              cancelled.mutate({ kind: 'send', id: send.id });
            }}
            type="button"
          >
            Cancel queued send
          </button>{' '}
          {send.label}
        </p>
      ))}
      {timers.map((timer) => (
        <p key={timer.triggerID}>
          <button
            className={pageStyles.button}
            disabled={props.disabled || cancelled.isPending}
            onClick={() => {
              cancelled.mutate({ kind: 'timer', id: timer.triggerID });
            }}
            type="button"
          >
            Cancel timer
          </button>{' '}
          {timer.on === 'conversation.quiet' ? 'Quiet conversation' : timer.on}
        </p>
      ))}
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
    </Disclosure>
  );
}
