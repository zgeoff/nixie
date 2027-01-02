import type { ReactNode } from 'react';
import { useLayoutEffect, useRef } from 'react';
import { css } from '../../../styled-system/css';

interface ConfirmationDialogProps {
  readonly heading: string;
  readonly children: ReactNode;
  readonly size?: 'form';

  // Keep the choice on screen while the operation is in flight.
  readonly onDismiss: (() => void) | null;
}

const dialog = css({
  backgroundColor: 'transparent',
  borderWidth: '0',
  color: 'text',
  margin: 'auto',
  maxHeight: 'calc(100dvh - 1.5rem)',
  maxWidth: 'calc(100% - 1.5rem)',
  overflowY: 'auto',
  overscrollBehavior: 'contain',
  overflowWrap: 'anywhere',
  padding: '0',
  paddingInlineEnd: 'slipX',
  paddingBottom: 'slipY',
  width: '28rem',
  '&[data-size=form]': { width: '42rem' },
  _backdrop: { backgroundColor: 'scrim' },
});

const outline = css({
  position: 'relative',
  _before: {
    content: '""',
    position: 'absolute',
    inset: 0,
    transform: 'translate(4px, 4px)',
    borderRadius: 'panel',
    borderWidth: 'thin',
    borderColor: 'border.card',
    backgroundColor: 'bg.slip',
    pointerEvents: 'none',
  },
});

const content = css({
  position: 'relative',
  borderWidth: 'block',
  borderColor: 'border.card',
  borderRadius: 'panel',
  backgroundColor: 'bg.card',
  display: 'flex',
  flexDirection: 'column',
  gap: '4',
  padding: { base: '4', md: '6' },
  textAlign: 'start',
  textStyle: 'listWords',
  _phone: { textStyle: 'listWordsPhone' },
});

const heading = css({
  textStyle: 'listTitle',
  _phone: { textStyle: 'listTitlePhone' },
});

// Put data-dialog-focus on the safe choice so Enter never confirms on opening.
export function ConfirmationDialog(props: ConfirmationDialogProps): ReactNode {
  const ref = useRef<HTMLDialogElement>(null);

  useLayoutEffect(() => {
    const element = ref.current;

    if (element === null) {
      return () => {};
    }

    const trigger = element.ownerDocument.activeElement;

    element.showModal();
    element.querySelector<HTMLElement>('[data-dialog-focus]')?.focus({ preventScroll: true });

    return () => {
      element.close();

      if (trigger instanceof HTMLElement && trigger.isConnected) {
        trigger.focus({ preventScroll: true });
      }
    };
  }, []);

  return (
    <dialog
      aria-label={props.heading}
      data-size={props.size}
      className={dialog}
      ref={ref}
      onCancel={(event) => {
        event.preventDefault();
        props.onDismiss?.();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
          event.preventDefault();
          event.stopPropagation();
          props.onDismiss?.();
        }
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          props.onDismiss?.();
        }
      }}
    >
      <div className={outline}>
        <div className={content}>
          <h2 className={heading}>{props.heading}</h2>
          {props.children}
        </div>
      </div>
    </dialog>
  );
}
