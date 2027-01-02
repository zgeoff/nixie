import { List, ListHeading, Loading, Note, Row, Stack, TextAction } from '@heynixie/design-system';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { match } from 'ts-pattern';
import {
  buildOperationKey,
  buildOperationQuery,
} from '../../../system/act/build-operation-query.ts';
import { PressError } from '../../../system/act/press-error.tsx';
import { PressWait } from '../../../system/act/press-wait.tsx';
import { ReadProblem } from '../../../system/act/read-problem.tsx';
import { runOperation } from '../../../system/act/run-operation.ts';
import { usePress } from '../../../system/act/use-press.ts';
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
  const cancelledKind = cancelled.isSuccess ? cancelled.variables.kind : null;
  const isDisabled = props.disabled || cancelled.isPending;

  return (
    <Stack gap="tight">
      {actions.isPending ? <Loading>Loading outgoing sends…</Loading> : null}
      <ReadProblem read={actions}>The outgoing sends did not load.</ReadProblem>
      {actions.data !== undefined && sends.length === 0 ? (
        <Note>No outgoing sends waiting.</Note>
      ) : null}
      {sends.length > 0 ? (
        <>
          <ListHeading level={3} size="label" title="Pending outgoing sends" />
          <List density="compact">
            {sends.map((send) => (
              <Row
                end={
                  <TextAction
                    aria-label={`Cancel outgoing send, ${send.label}`}
                    disabled={isDisabled}
                    onClick={() => {
                      cancelled.mutate({ kind: 'send', id: send.id });
                    }}
                    size="note"
                  >
                    Cancel
                  </TextAction>
                }
                key={send.id}
                title={send.label}
              />
            ))}
          </List>
        </>
      ) : null}
      {waits.isPending ? <Loading>Loading timers…</Loading> : null}
      <ReadProblem read={waits}>The timers did not load.</ReadProblem>
      {waits.data !== undefined && timers.length === 0 ? (
        <Note>No timers set by agents.</Note>
      ) : null}
      {timers.length > 0 ? (
        <>
          <ListHeading level={3} size="label" title="Timers set by agents" />
          <List density="compact">
            {timers.map((timer) => {
              const label =
                timer.note ??
                timer.waitsFor ??
                (timer.on === 'conversation.quiet' ? 'When this thread goes quiet' : timer.on);

              return (
                <Row
                  end={
                    <TextAction
                      aria-label={`Cancel timer, ${label}`}
                      disabled={isDisabled}
                      onClick={() => {
                        cancelled.mutate({ kind: 'timer', id: timer.triggerID });
                      }}
                      size="note"
                    >
                      Cancel
                    </TextAction>
                  }
                  facts={
                    <>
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
                    </>
                  }
                  key={timer.triggerID}
                  title={label}
                />
              );
            })}
          </List>
        </>
      ) : null}
      <PressWait press={cancelSend} />
      <PressWait press={cancelWait} />
      {cancelledKind === null ? null : (
        <Note role="status">
          {cancelledKind === 'send' ? 'Send cancellation recorded.' : 'Timer cancelled.'}
        </Note>
      )}
      <PressError error={cancelled.error}>The cancellation did not finish.</PressError>
    </Stack>
  );
}
