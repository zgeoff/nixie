import { Dialog, Pressable } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { useState } from 'react';

interface PickerDialogProps {
  readonly openLabel: string;
  readonly heading: string;
  readonly closeLabel: string;
  readonly isDisabled?: boolean;
  readonly children: ReactNode;
}

// A button that opens a list to pick from. Each tick counts at once, so the dialog only closes.
export function PickerDialog(props: PickerDialogProps): ReactNode {
  const [isOpen, setOpen] = useState(false);

  const close = () => {
    setOpen(false);
  };

  return (
    <div>
      <Pressable
        aria-haspopup="dialog"
        disabled={props.isDisabled}
        icon="search"
        kind="plain"
        label={props.openLabel}
        onClick={() => {
          setOpen(true);
        }}
        size="small"
      />
      {isOpen ? (
        <Dialog
          footer={<Pressable kind="sky" label={props.closeLabel} onClick={close} size="medium" />}
          heading={props.heading}
          onDismiss={close}
          size="form"
        >
          {props.children}
        </Dialog>
      ) : null}
    </div>
  );
}
