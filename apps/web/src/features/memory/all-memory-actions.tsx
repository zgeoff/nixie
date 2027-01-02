import { ActionMenu } from '@heynixie/design-system';
import { useIsMutating } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { MEMORY_FORGET_KEY } from './constants.ts';
import { ForgetEverything } from './forget-everything.tsx';
import { MemoryExport } from './memory-export.tsx';

export function AllMemoryActions(): ReactNode {
  const [open, setOpen] = useState<'export' | 'forget' | null>(null);
  const isForgetting = useIsMutating({ mutationKey: MEMORY_FORGET_KEY }) > 0;

  const close = () => {
    setOpen(null);
  };

  return (
    <>
      <ActionMenu
        items={[
          {
            label: 'Export',
            onSelect: () => {
              setOpen('export');
            },
          },
          {
            label: 'Forget everything',
            disabled: isForgetting,
            onSelect: () => {
              setOpen('forget');
            },
          },
        ]}
        label="All of memory"
      />
      {open === 'export' ? <MemoryExport onClose={close} /> : null}
      {open === 'forget' ? <ForgetEverything onClose={close} /> : null}
    </>
  );
}
