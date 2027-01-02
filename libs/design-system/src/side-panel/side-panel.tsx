import type { ReactNode, RefObject } from 'react';
import { DialogFrame } from '../dialog/dialog-frame.tsx';
import type { DialogPlacement } from '../dialog/types.ts';
import { Pressable } from '../pressable/pressable.tsx';
import { css } from '../styled-system/css';
import { isDrawn } from '../utils/is-drawn.ts';

const headStyles = css({ flexShrink: 0, padding: '4' });

const rowStyles = css({
  alignItems: 'flex-start',
  display: 'flex',
  gap: '2',
  justifyContent: 'space-between',
});

const factsStyles = css({ color: 'text.muted', marginTop: '1', textStyle: 'note' });
const actionsStyles = css({ display: 'flex', flexShrink: 0, gap: '1' });

const bodyStyles = css({
  display: 'flex',
  flex: '1 1 auto',
  flexDirection: 'column',
  gap: '4',
  minHeight: '0',
  overflowY: 'auto',
  overscrollBehavior: 'contain',
  paddingBottom: '4',
  paddingInline: '4',
  scrollbarWidth: 'thin',
});

const footStyles = css({
  alignItems: 'center',
  borderColor: 'border.hairline',
  borderTopWidth: '1px',
  display: 'flex',
  flexShrink: 0,
  gap: '2',
  paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))',
  paddingInline: '4',
  paddingTop: '3',
});

interface SidePanelProps {
  readonly heading: string;
  readonly placement: Exclude<DialogPlacement, { readonly kind: 'centre' }>;

  // a muted line under the heading
  readonly facts?: ReactNode;

  // beside the button that closes it
  readonly actions?: ReactNode;

  // stays in view while the rest scrolls
  readonly footer?: ReactNode;

  // Close, when left out
  readonly closeLabel?: string;

  // for a caller that measures the dialog
  readonly panelRef?: RefObject<HTMLDialogElement | null>;
  readonly onClose: () => void;
  readonly children: ReactNode;
}

// What a button opens over the page with the page still in view, such as a menu at the edge of the
// window or the details of a reply beside it. Mount it to open it.
export function SidePanel(props: SidePanelProps): ReactNode {
  return (
    <DialogFrame
      closesOnOutsidePress
      frameRef={props.panelRef}
      heading={props.heading}
      onDismiss={props.onClose}
      placement={props.placement}
      returnFocusTo={undefined}
      size="question"
    >
      <div className={headStyles}>
        <div className={rowStyles}>
          <h2 className={css({ minWidth: '0', paddingTop: '2', textStyle: 'panelTitle' })}>
            {props.heading}
          </h2>
          <div className={actionsStyles}>
            {props.actions}
            <Pressable
              aria-label={props.closeLabel ?? 'Close'}
              data-dialog-focus=""
              icon="close"
              kind="plain"
              onClick={props.onClose}
              shape="round"
              size="small"
            />
          </div>
        </div>
        {isDrawn(props.facts) && <div className={factsStyles}>{props.facts}</div>}
      </div>
      <div className={bodyStyles}>{props.children}</div>
      {isDrawn(props.footer) && <div className={footStyles}>{props.footer}</div>}
    </DialogFrame>
  );
}
