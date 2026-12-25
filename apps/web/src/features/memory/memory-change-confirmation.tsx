import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { match } from 'ts-pattern';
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
import { MemoryForgetButton } from './memory-forget-button.tsx';
import type { MemoryChange, MemoryItem } from './types.ts';
import { useRefreshMemory } from './use-refresh-memory.ts';

const questions = {
  pin: 'Pin this item? It is in front of nixie on every turn.',
  unpin: 'Unpin this item? It stays in memory, and recalls still find it.',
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
  const refresh = useRefreshMemory();
  const reference = { itemID: props.item.itemID, version: props.version };

  const write = useMutation({
    // Returns whether something that quotes a forgotten item may stay.
    mutationFn: async (change: MemoryChange): Promise<boolean> => {
      const done = await match(change)
        .with('pin', () => runOperation(pin, { ...reference, isPinned: true }))
        .with('unpin', () => runOperation(pin, { ...reference, isPinned: false }))
        .with('retire', () => runOperation(retire, reference))
        .with('restore', () => runOperation(restore, reference))
        .with('forget', () =>
          runOperation(forget, { items: [{ ...reference, state: props.item.state }] }),
        )
        .exhaustive();

      return done.kind === 'ran' && 'mayLeaveQuotes' in done.value;
    },
    onSuccess: (mayLeaveQuotes, change) => {
      if (change === 'forget') {
        props.onForgotten(mayLeaveQuotes);
      }

      props.onClosed();
    },
    onSettled: refresh,
  });

  const isOff = isCatchingUp || write.isPending;

  const confirm = () => {
    write.mutate(props.change);
  };

  return (
    <div aria-label={confirmLabels[props.change]} className={pageStyles.confirmation} role="group">
      <span>
        {questions[props.change]} It applies to version {props.version}.
      </span>
      {props.change === 'forget' ? (
        <MemoryForgetButton
          isOff={isOff}
          itemID={props.item.itemID}
          label={confirmLabels.forget}
          onPress={confirm}
        />
      ) : (
        <button disabled={isOff} onClick={confirm} type="button">
          {confirmLabels[props.change]}
        </button>
      )}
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
