import { useState } from 'react';
import { ConfirmDialog, Pressable } from '../../src/index.ts';

export default function ConfirmDialogSection() {
  const [isOpen, setIsOpen] = useState(false);

  const close = () => {
    setIsOpen(false);
  };

  return (
    <div>
      <Pressable
        kind="plain"
        label="Remove the bed"
        onClick={() => {
          setIsOpen(true);
        }}
        size="medium"
      />
      {isOpen ? (
        <ConfirmDialog
          cancelLabel="Keep it"
          confirmLabel="Remove"
          heading="Remove Herb spiral?"
          isPending={false}
          onCancel={close}
          onConfirm={close}
        >
          Its plants leave the watering plan. You can't bring the bed back.
        </ConfirmDialog>
      ) : null}
    </div>
  );
}
