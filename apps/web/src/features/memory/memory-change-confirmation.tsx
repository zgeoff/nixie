import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { match } from 'ts-pattern';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import {
  BACKUPS_KEEP_FORGOTTEN_TEXT,
  PROVIDER_KEEPS_FORGOTTEN_TEXT,
  REPEATS_KEEP_FORGOTTEN_TEXT,
} from '../../system/forget/constants.ts';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { MemoryForgetLines } from './memory-forget-lines.tsx';
import type { MemoryChange, MemoryItem } from './types.ts';

const questions = {
  pin: 'Pin this item? Every session opens with it.',
  unpin: 'Unpin this item? Sessions stop opening with it.',
  retire: 'Retire this item? Recalls stop finding it, and you can restore it.',
  restore: 'Restore this item? Recalls find it again.',
  forget: `Forget this item for good? You cannot undo it. Its text goes from every version. ${REPEATS_KEEP_FORGOTTEN_TEXT} ${PROVIDER_KEEPS_FORGOTTEN_TEXT} ${BACKUPS_KEEP_FORGOTTEN_TEXT}`,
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

  // the item as the page shows it now
  readonly item: MemoryItem;

  // the version shown when the owner opened the confirmation
  readonly version: number;
  readonly onClosed: () => void;
  readonly onForgotten: (mayLeaveQuotes: boolean) => void;
}

export function MemoryChangeConfirmation(props: MemoryChangeConfirmationProps): ReactNode {
  const pin = usePress('memory.pin', props.item);
  const retire = usePress('memory.retire', props.item);
  const restore = usePress('memory.restore', props.item);
  const forget = usePress('memory.forget', props.item);
  const presses = [pin, retire, restore, forget];
  const isCatchingUp = useCatchingUp('memory.recall');
  const queryClient = useQueryClient();
  const reference = { itemID: props.item.itemID, version: props.version };

  const write = useMutation({
    // Returns whether something that quotes a forgotten item may stay.
    mutationFn: async (change: MemoryChange): Promise<boolean> => {
      const done = await match(change)
        .with('pin', () => runOperation(pin, { ...reference, isPinned: true }))
        .with('unpin', () => runOperation(pin, { ...reference, isPinned: false }))
        .with('retire', () => runOperation(retire, reference))
        .with('restore', () => runOperation(restore, reference))
        .with('forget', () => runOperation(forget, reference))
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
      {props.change === 'forget' ? <MemoryForgetLines itemID={props.item.itemID} /> : null}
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
      {presses.map((press) => (
        <PressWait key={press.name} press={press} />
      ))}
      {write.isError ? (
        <p role="alert">{describePressError('The change did not finish.', write.error)}</p>
      ) : null}
    </div>
  );
}
