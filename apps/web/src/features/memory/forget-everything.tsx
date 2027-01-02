import { ConfirmDialog, Dialog, Loading, Pressable, ReadFailure } from '@heynixie/design-system';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useContext, useState } from 'react';
import invariant from 'tiny-invariant';
import { P, match } from 'ts-pattern';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { AfterForgetLines } from '../../system/forget/after-forget-lines.tsx';
import {
  BACKUPS_KEEP_FORGOTTEN_TEXT,
  PROVIDER_KEEPS_FORGOTTEN_TEXT,
} from '../../system/forget/constants.ts';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { MEMORY_FORGET_KEY } from './constants.ts';
import { ForgettingLine } from './forgetting-line.tsx';
import { ForgottenItemsContext } from './forgotten-items-context.ts';
import { formatInventoryStop } from './format-forget-stop.ts';
import { formatItemCount } from './format-item-count.ts';
import { runForgetAll } from './run-forget-all.ts';
import type { ForgetProgress, Inventory } from './run-forget-all.ts';
import { useLeaveSignal } from './use-leave-signal.ts';
import { useMemoryReadGate } from './use-memory-read-gate.ts';
import { useRefreshMemory } from './use-refresh-memory.ts';

interface ForgetEverythingProps {
  readonly onClose: () => void;
}

// Forgets all of memory, on a press that says how many items go.
export function ForgetEverything(props: ForgetEverythingProps): ReactNode {
  const [forgotten, setForgotten] = useState<number | null>(null);

  return forgotten === null ? (
    <ForgetEverythingConfirmation onClose={props.onClose} onForgotten={setForgotten} />
  ) : (
    <Dialog
      footer={
        <Pressable
          data-dialog-focus=""
          kind="plain"
          label="Close"
          onClick={props.onClose}
          size="medium"
        />
      }
      heading="Memory forgotten"
      onDismiss={props.onClose}
    >
      <p role="status">nixie forgot {formatItemCount(forgotten)}.</p>
      <AfterForgetLines />
    </Dialog>
  );
}

interface ForgetEverythingConfirmationProps extends ForgetEverythingProps {
  readonly onForgotten: (count: number) => void;
}

function ForgetEverythingConfirmation(props: ForgetEverythingConfirmationProps): ReactNode {
  const nixie = useNixieClient();
  const enabled = useMemoryReadGate();

  const active = useQuery({
    ...buildOperationQuery(nixie, 'memory.list', { state: 'active', includeInventory: true }),
    enabled,
  });

  const retired = useQuery({
    ...buildOperationQuery(nixie, 'memory.list', { state: 'retired', includeInventory: true }),
    enabled,
  });

  const isCatchingUp = useCatchingUp('memory.list');
  const refresh = useRefreshMemory();
  const pickLeaveSignal = useLeaveSignal();
  const removed = useContext(ForgottenItemsContext);
  const press = usePress('memory.forget', active.data);

  const count =
    active.data === undefined || retired.data === undefined
      ? null
      : active.data.total + retired.data.total;

  const [shown, setShown] = useState<Inventory | null>(null);
  const isCounting = active.fetchStatus !== 'idle' || retired.fetchStatus !== 'idle';
  const current = active.data?.inventory;
  const past = retired.data?.inventory;
  const missing = current === undefined || past === undefined;

  if (shown === null && !isCounting && !missing && active.isSuccess && retired.isSuccess) {
    setShown({ active: current, retired: past });
  }

  const changed = shown !== null && (shown.active !== current || shown.retired !== past);
  const [progress, setProgress] = useState<ForgetProgress | null>(null);

  const forget = useMutation({
    mutationKey: MEMORY_FORGET_KEY,
    mutationFn: () => {
      invariant(shown !== null && !changed, 'the confirmation still matches the inventory');
      setProgress(null);

      return runForgetAll(
        async (input) => {
          const done = await runOperation(press, input);

          invariant(done.kind === 'ran', 'a forget sends nothing');

          removed.onForgotten(done.value.itemIDs);

          return done.value;
        },
        { inventory: shown, onProgress: setProgress, signal: pickLeaveSignal() },
      );
    },
    onSuccess: props.onForgotten,
    onSettled: refresh,
  });

  const readError = active.error ?? retired.error;

  const problem = match({ changed, error: forget.error, isForgetting: forget.isPending, readError })
    .with({ isForgetting: true }, () => null)
    .with({ error: P.nonNullable }, (failed) =>
      progress === null
        ? describePressError('Nothing was forgotten.', failed.error)
        : formatInventoryStop(progress, failed.error),
    )
    .with(
      { readError: P.nonNullable },
      (failed) => `The count did not load. ${describeRequestError(failed.readError)}`,
    )
    .with(
      { changed: true },
      () => 'Memory changed since the count. Count again before forgetting anything.',
    )
    .otherwise(() =>
      missing && !isCounting
        ? 'The count could not be checked. Count again before forgetting anything.'
        : null,
    );

  const recount = async (): Promise<void> => {
    const [recent, older] = await Promise.all([active.refetch(), retired.refetch()]);

    if (recent.isSuccess && older.isSuccess) {
      setShown(null);

      forget.reset();
    }
  };

  return (
    <ConfirmDialog
      cancelLabel="Keep it"
      confirmLabel="Forget everything for good"
      heading="Forget everything in memory?"
      isDisabled={
        shown === null ||
        count === 0 ||
        isCatchingUp ||
        isCounting ||
        problem !== null ||
        forget.isPending
      }
      isPending={forget.isPending && press.openSheet === null}
      onCancel={props.onClose}
      onConfirm={() => {
        forget.mutate();
      }}
      status={
        <>
          <PressWait press={press} />
          {problem === null ? null : (
            <ReadFailure
              isRetrying={isCounting}
              onRetry={() => {
                void recount();
              }}
              retryLabel="Count again"
            >
              {problem}
            </ReadFailure>
          )}
        </>
      }
    >
      {forget.isPending ? (
        <ForgettingLine forgotten={progress?.forgotten ?? 0} left={progress?.left ?? count ?? 0} />
      ) : null}
      {forget.isPending || problem !== null ? null : (
        <ForgetQuestion count={isCounting ? null : count} />
      )}
    </ConfirmDialog>
  );
}

interface ForgetQuestionProps {
  // null until the lists are read
  readonly count: number | null;
}

function ForgetQuestion(props: ForgetQuestionProps): ReactNode {
  return props.count === null ? (
    <Loading>Counting what nixie remembers…</Loading>
  ) : (
    <p>
      {formatItemCount(props.count)} will go, with every version. That includes every agent’s
      memories and retired items. Filters and selections don’t apply. Copies in messages, replies,
      notes and summaries stay. {BACKUPS_KEEP_FORGOTTEN_TEXT} {PROVIDER_KEEPS_FORGOTTEN_TEXT}
    </p>
  );
}
