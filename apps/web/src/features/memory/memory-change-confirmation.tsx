import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { match } from 'ts-pattern';
import { PressError } from '../../system/act/press-error.tsx';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import {
  BACKUPS_KEEP_FORGOTTEN_TEXT,
  PROVIDER_KEEPS_FORGOTTEN_TEXT,
  REPEATS_KEEP_FORGOTTEN_TEXT,
} from '../../system/forget/constants.ts';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { ChangeDialog } from './change-dialog.tsx';
import type { MemoryChange, MemoryItem } from './types.ts';
import { useRefreshMemory } from './use-refresh-memory.ts';

const headings = {
  retire: 'Retire this item?',
  restore: 'Restore this item?',
  forget: 'Forget this item for good?',
} as const satisfies Record<MemoryChange, string>;

const consequences = {
  retire: 'Recalls stop finding it, and you can restore it.',
  restore: 'Recalls find it again.',
  forget: `You cannot undo it. Its text goes from every version. ${REPEATS_KEEP_FORGOTTEN_TEXT} ${PROVIDER_KEEPS_FORGOTTEN_TEXT} ${BACKUPS_KEEP_FORGOTTEN_TEXT}`,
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
    <ChangeDialog
      cancelLabel="Keep it as it is"
      change={props.change}
      confirmLabel={confirmLabels[props.change]}
      heading={headings[props.change]}
      isDisabled={isCatchingUp || write.isPending}
      isPending={write.isPending && presses.every((press) => press.openSheet === null)}
      onCancel={props.onClosed}
      onConfirm={() => {
        write.mutate(props.change);
      }}
      status={
        <>
          {presses.map((press) => (
            <PressWait key={press.name} press={press} />
          ))}
          <PressError error={write.error}>The change did not finish.</PressError>
        </>
      }
    >
      <p>
        {consequences[props.change]} It applies to version {props.version}.
      </p>
    </ChangeDialog>
  );
}
