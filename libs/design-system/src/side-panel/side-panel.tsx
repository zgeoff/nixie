import type { ReactNode } from 'react';
import { DialogFrame } from '../dialog/dialog-frame.tsx';
import type { DialogPlacement } from '../dialog/types.ts';
import { Pressable } from '../pressable/pressable.tsx';
import { css } from '../styled-system/css';

const columnStyles = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '4',
  minHeight: '0',
  overflowY: 'auto',
  overscrollBehavior: 'contain',
  padding: '4',
  scrollbarWidth: 'thin',
});

const headStyles = css({
  alignItems: 'center',
  display: 'flex',
  flexShrink: 0,
  gap: '3',
  justifyContent: 'space-between',
});

interface SidePanelProps {
  readonly heading: string;
  readonly placement: Exclude<DialogPlacement, { readonly kind: 'centre' }>;
  readonly onClose: () => void;
  readonly children: ReactNode;
}

// What a button at the edge of the window opens over the page, such as a menu. Mount it to open it.
export function SidePanel(props: SidePanelProps): ReactNode {
  return (
    <DialogFrame
      closesOnOutsidePress
      heading={props.heading}
      onDismiss={props.onClose}
      placement={props.placement}
      returnFocusTo={undefined}
      size="question"
    >
      <div className={columnStyles}>
        <div className={headStyles}>
          <h2 className={css({ textStyle: 'panelTitle' })}>{props.heading}</h2>
          <Pressable
            aria-label="Close"
            icon="close"
            kind="plain"
            onClick={props.onClose}
            shape="round"
            size="small"
          />
        </div>
        {props.children}
      </div>
    </DialogFrame>
  );
}
