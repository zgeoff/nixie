import { useIsMutating, useMutation, useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useContext, useState } from 'react';
import invariant from 'tiny-invariant';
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
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { MEMORY_FORGET_KEY } from './constants.ts';
import { ForgettingLine } from './forgetting-line.tsx';
import { ForgottenItemsContext } from './forgotten-items-context.ts';
import { formatInventoryStop } from './format-forget-stop.ts';
import { runForgetAll } from './run-forget-all.ts';
import type { ForgetProgress, Inventory } from './run-forget-all.ts';
import { useLeaveSignal } from './use-leave-signal.ts';
import { useMemoryReadGate } from './use-memory-read-gate.ts';
import { useRefreshMemory } from './use-refresh-memory.ts';

// Forgets all of memory, on a second press that says how many items go.
export function ForgetEverything(): ReactNode {
  const isForgetting = useIsMutating({ mutationKey: MEMORY_FORGET_KEY }) > 0;
  const [isOpen, setOpen] = useState(false);
  const [forgotten, setForgotten] = useState<number | null>(null);

  if (isOpen) {
    return (
      <ForgetEverythingConfirmation
        isForgetting={isForgetting}
        onClosed={() => {
          setOpen(false);
        }}
        onForgotten={setForgotten}
      />
    );
  }

  return (
    <>
      {forgotten === null ? null : (
        <>
          <p role="status">nixie forgot {formatCount(forgotten)}.</p>
          <AfterForgetLines />
        </>
      )}
      <button
        className={pageStyles.button}
        disabled={isForgetting}
        onClick={() => {
          setForgotten(null);
          setOpen(true);
        }}
        type="button"
      >
        Forget everything
      </button>
    </>
  );
}

interface ForgetEverythingConfirmationProps {
  readonly isForgetting: boolean;
  readonly onClosed: () => void;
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
    onSuccess: (gone) => {
      props.onForgotten(gone);
      props.onClosed();
    },
    onSettled: refresh,
  });

  const readError = active.error ?? retired.error;
  const needsCount = readError !== null || forget.isError || changed || (missing && !isCounting);

  const recount = async (): Promise<void> => {
    const [recent, older] = await Promise.all([active.refetch(), retired.refetch()]);

    if (recent.isSuccess && older.isSuccess) {
      setShown(null);

      forget.reset();
    }
  };

  return (
    <div
      aria-label="Forget everything"
      className={pageStyles.confirmation}
      role="group"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !forget.isPending) {
          event.stopPropagation();
          props.onClosed();
        }
      }}
    >
      {forget.isPending ? (
        <ForgettingLine forgotten={progress?.forgotten ?? 0} left={progress?.left ?? count ?? 0} />
      ) : null}
      {forget.isPending || needsCount ? null : <ForgetQuestion count={isCounting ? null : count} />}
      {readError === null ? null : (
        <p role="alert">The count did not load. {describeRequestError(readError)}</p>
      )}
      {!forget.isPending && !forget.isError && readError === null && needsCount ? (
        <p role="alert">
          {missing ? 'The count could not be checked.' : 'Memory changed since the count.'} Count
          again before forgetting anything.
        </p>
      ) : null}
      {needsCount ? (
        <button
          type="button"
          disabled={isCounting || props.isForgetting}
          onClick={() => {
            void recount();
          }}
        >
          Count again
        </button>
      ) : null}
      <button
        disabled={
          shown === null ||
          count === null ||
          count === 0 ||
          isCatchingUp ||
          props.isForgetting ||
          isCounting ||
          needsCount ||
          forget.isPending
        }
        onClick={() => {
          forget.mutate();
        }}
        type="button"
      >
        Forget everything for good
      </button>
      <button autoFocus disabled={forget.isPending} onClick={props.onClosed} type="button">
        Keep it
      </button>
      <PressWait press={press} />
      {forget.isError ? (
        <p role="alert">
          {progress === null
            ? describePressError('Nothing was forgotten.', forget.error)
            : formatInventoryStop(progress, forget.error)}
        </p>
      ) : null}
    </div>
  );
}

interface ForgetQuestionProps {
  // null until the lists are read
  readonly count: number | null;
}

function ForgetQuestion(props: ForgetQuestionProps): ReactNode {
  return props.count === null ? (
    <span role="status">Counting what nixie remembers…</span>
  ) : (
    <span>
      Forget everything in memory? {formatCount(props.count)} will go, with every version. Copies in
      messages, replies, notes and summaries stay. {BACKUPS_KEEP_FORGOTTEN_TEXT}{' '}
      {PROVIDER_KEEPS_FORGOTTEN_TEXT}
    </span>
  );
}

function formatCount(count: number): string {
  return `${String(count)} ${count === 1 ? 'item' : 'items'}`;
}
