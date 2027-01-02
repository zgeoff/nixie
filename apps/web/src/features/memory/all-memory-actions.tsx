import { useIsMutating } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { ConfirmationDialog } from '../../system/design/confirmation-dialog/confirmation-dialog.tsx';
import { MoreButton } from '../../system/design/more-button/more-button.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { MEMORY_FORGET_KEY } from './constants.ts';
import { ForgetEverything } from './forget-everything.tsx';
import { MemoryExport } from './memory-export.tsx';

export function AllMemoryActions(): ReactNode {
  const [open, setOpen] = useState(false);
  const isForgetting = useIsMutating({ mutationKey: MEMORY_FORGET_KEY }) > 0;

  const close = () => {
    setOpen(false);
  };

  return (
    <>
      <MoreButton
        aria-label="All of memory"
        title="All of memory"
        aria-haspopup="dialog"
        onClick={() => {
          setOpen(true);
        }}
      />
      {open ? (
        <ConfirmationDialog heading="All of memory" onDismiss={isForgetting ? null : close}>
          <p>
            Export or forget all agents’ memories, including retired items. Filters and selections
            don’t apply.
          </p>
          <MemoryExport />
          <ForgetEverything />
          <Pressable
            kind="plain"
            size="small"
            label="Close memory actions"
            disabled={isForgetting}
            onClick={close}
          />
        </ConfirmationDialog>
      ) : null}
    </>
  );
}
