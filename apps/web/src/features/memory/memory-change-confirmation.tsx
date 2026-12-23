import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { match } from 'ts-pattern';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { runOperation } from '../../system/act/run-operation.ts';
import { describeCallError } from '../../system/errors/describe-call-error.ts';
import {
  BACKUPS_KEEP_FORGOTTEN_TEXT,
  REPEATS_KEEP_FORGOTTEN_TEXT,
} from '../../system/forget/constants.ts';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import type { MemoryChange } from './types.ts';

const questions = {
  pin: 'Pin this item? Every session opens with it.',
  unpin: 'Unpin this item? Sessions stop opening with it.',
  retire: 'Retire this item? Recalls stop finding it, and you can restore it.',
  restore: 'Restore this item? Recalls find it again.',
  forget: `Forget this item for good? You cannot undo it. Its text goes from every version. ${REPEATS_KEEP_FORGOTTEN_TEXT} ${BACKUPS_KEEP_FORGOTTEN_TEXT}`,
} as const satisfies Record<MemoryChange, string>;

const confirmLabels = {
  pin: 'Pin this item',
  unpin: 'Unpin this item',
  retire: 'Retire this item',
  restore: 'Restore this item',
  forget: 'Forget for good',
} as const satisfies Record<MemoryChange, string>;

export interface MemoryChangeConfirmationProps {
  readonly change: MemoryChange;
  readonly itemID: string;

  // the version shown when the owner opened the confirmation
  readonly version: number;
  readonly onClosed: () => void;
  readonly onForgotten: (mayLeaveQuotes: boolean) => void;
}

export function MemoryChangeConfirmation(props: MemoryChangeConfirmationProps): ReactNode {
  const nixie = useNixieClient();
  const isCatchingUp = useCatchingUp('memory.recall');
  const queryClient = useQueryClient();
  const reference = { item: props.itemID, version: props.version };

  const write = useMutation({
    // Returns whether something that quotes a forgotten item may stay.
    mutationFn: async (change: MemoryChange): Promise<boolean> => {
      const done = await match(change)
        .with('pin', () => runOperation(nixie, 'memory.pin', { ...reference, isPinned: true }))
        .with('unpin', () => runOperation(nixie, 'memory.pin', { ...reference, isPinned: false }))
        .with('retire', () => runOperation(nixie, 'memory.retire', reference))
        .with('restore', () => runOperation(nixie, 'memory.restore', reference))
        .with('forget', () => runOperation(nixie, 'memory.forget', reference))
        .exhaustive();

      return done.kind === 'ran' && 'mayLeaveQuotes' in done.value;
    },
    onSuccess: (mayLeaveQuotes, change) => {
      if (change === 'forget') {
        props.onForgotten(mayLeaveQuotes);
      }

      props.onClosed();
    },
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: buildOperationKey('memory.recall') }),
        queryClient.invalidateQueries({ queryKey: buildOperationKey('memory.notices') }),
      ]),
  });

  return (
    <div aria-label={confirmLabels[props.change]} className={pageStyles.confirmation} role="group">
      <span>
        {questions[props.change]} It applies to version {props.version}.
      </span>
      <button
        disabled={isCatchingUp || write.isPending}
        onClick={() => {
          write.mutate(props.change);
        }}
        type="button"
      >
        {confirmLabels[props.change]}
      </button>
      <button disabled={write.isPending} onClick={props.onClosed} type="button">
        Keep it as it is
      </button>
      {write.isError ? (
        <p role="alert">The change did not finish. {describeCallError(write.error)}</p>
      ) : null}
    </div>
  );
}
