import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { match } from 'ts-pattern';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { ConfirmButtons } from '../../system/design/confirm-buttons/confirm-buttons.tsx';
import { ConfirmationDialog } from '../../system/design/confirmation-dialog/confirmation-dialog.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import {
  BACKUPS_KEEP_FORGOTTEN_TEXT,
  PROVIDER_KEEPS_FORGOTTEN_TEXT,
  REPEATS_KEEP_FORGOTTEN_TEXT,
} from '../../system/forget/constants.ts';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { MemoryChange, MemoryItem } from './types.ts';
import { useRefreshMemory } from './use-refresh-memory.ts';

const questions = {
  retire: 'Retire this item? Recalls stop finding it, and you can restore it.',
  restore: 'Restore this item? Recalls find it again.',
  forget: `Forget this item for good? You cannot undo it. Its text goes from every version. ${REPEATS_KEEP_FORGOTTEN_TEXT} ${PROVIDER_KEEPS_FORGOTTEN_TEXT} ${BACKUPS_KEEP_FORGOTTEN_TEXT}`,
} as const satisfies Record<MemoryChange, string>;

const confirmLabels = {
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
  readonly state: MemoryItem['state'];
  readonly onClosed: () => void;
  readonly onForgotten: () => void;
}

export function MemoryChangeConfirmation(props: MemoryChangeConfirmationProps): ReactNode {
  const retire = usePress('memory.retire', props.item);
  const restore = usePress('memory.restore', props.item);
  const forget = usePress('memory.forget', props.item);
  const presses = [retire, restore, forget];
  const isCatchingUp = useCatchingUp('memory.recall');
  const refresh = useRefreshMemory();
  const reference = { itemID: props.item.itemID, version: props.version };

  const write = useMutation({
    mutationFn: async (change: MemoryChange): Promise<void> => {
      await match(change)
        .with('retire', () => runOperation(retire, reference))
        .with('restore', () => runOperation(restore, reference))
        .with('forget', () =>
          runOperation(forget, {
            items: [{ ...reference, state: props.state }],
          }),
        )
        .exhaustive();
    },
    onSuccess: (_done, change) => {
      if (change === 'forget') {
        props.onForgotten();
      }

      props.onClosed();
    },
    onSettled: refresh,
  });

  return (
    <ConfirmationDialog
      heading={confirmLabels[props.change]}
      onDismiss={write.isPending ? null : props.onClosed}
    >
      <div className={pageStyles.stack} role="group" aria-label={confirmLabels[props.change]}>
        <span>
          {questions[props.change]} It applies to version {props.version}.
        </span>
        <ConfirmButtons
          confirmLabel={confirmLabels[props.change]}
          cancelLabel="Keep it as it is"
          onCancel={props.onClosed}
          onConfirm={() => {
            write.mutate(props.change);
          }}
          disabled={isCatchingUp || write.isPending}
          pending={write.isPending}
        />
        {presses.map((press) => (
          <PressWait key={press.name} press={press} />
        ))}
        {write.isError ? (
          <p role="alert">{describePressError('The change did not finish.', write.error)}</p>
        ) : null}
      </div>
    </ConfirmationDialog>
  );
}
