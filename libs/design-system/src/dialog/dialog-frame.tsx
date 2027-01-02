import type { ReactNode } from 'react';
import { useLayoutEffect, useRef } from 'react';
import { css } from '../styled-system/css';
import { restoreFocus } from './restore-focus.ts';
import type { DialogSize, FocusTarget } from './types.ts';

interface DialogFrameProps {
  readonly heading: string;
  readonly describedBy?: string;
  readonly size: DialogSize;
  readonly closesOnOutsidePress: boolean;
  readonly onDismiss: (() => void) | null;
  readonly returnFocusTo: FocusTarget | undefined;
  readonly children: ReactNode;
}

const dialog = css({
  backgroundColor: 'transparent',
  borderWidth: '0',
  color: 'text',
  margin: 'auto',
  maxHeight: 'calc(100dvh - 1.5rem)',
  maxWidth: 'calc(100% - 1.5rem)',
  overflow: 'hidden',
  overflowWrap: 'anywhere',
  padding: '0',
  paddingInlineEnd: 'slipX',
  paddingBottom: 'slipY',
  width: '28rem',
  '&[open]': { display: 'flex' },
  '&[data-size=form]': { width: '42rem' },
  '&[data-size=wide]': { width: '60rem' },
  _backdrop: { backgroundColor: 'scrim' },
});

const outline = css({
  display: 'flex',
  flex: '1',
  minHeight: '0',
  minWidth: '0',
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

const card = css({
  position: 'relative',
  borderWidth: 'block',
  borderColor: 'border.card',
  borderRadius: 'panel',
  backgroundColor: 'bg.card',
  display: 'flex',
  flex: '1',
  flexDirection: 'column',
  minHeight: '0',
  minWidth: '0',
  overflow: 'hidden',
  textAlign: 'start',
  textStyle: 'listWords',
  _phone: { textStyle: 'listWordsPhone' },
});

// The box that every dialog stands in. It opens when it mounts and closes when it unmounts, so the
// caller alone decides when it goes.
export function DialogFrame(props: DialogFrameProps): ReactNode {
  const ref = useRef<HTMLDialogElement>(null);
  const hasPressBegunInside = useRef(false);
  const onDismiss = props.onDismiss;
  const returnFocusTo = props.returnFocusTo;

  useLayoutEffect(() => {
    const element = ref.current;

    if (element === null) {
      return () => {};
    }

    const opener = element.ownerDocument.activeElement;

    element.showModal();
    element.querySelector<HTMLElement>('[data-dialog-focus]')?.focus({ preventScroll: true });

    return () => {
      element.close();

      restoreFocus(opener, returnFocusTo);
    };
  }, [returnFocusTo]);

  return (
    <dialog
      aria-describedby={props.describedBy}
      aria-label={props.heading}
      className={dialog}
      data-size={props.size}
      ref={ref}
      onCancel={(event) => {
        // A file field's own cancel event bubbles up to here.
        if (event.target === event.currentTarget) {
          event.preventDefault();
          onDismiss?.();
        }
      }}
      onClose={(event) => {
        // A browser closes a dialog by force on a second Escape, whatever the page says.
        if (event.target === event.currentTarget && !event.currentTarget.open) {
          event.currentTarget.showModal();
          onDismiss?.();
        }
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.nativeEvent.isComposing) {
          return;
        }

        event.stopPropagation();

        // An option has the focus only while its list is open, and Escape then closes the list alone.
        if (!(event.target instanceof HTMLOptionElement)) {
          event.preventDefault();
          onDismiss?.();
        }
      }}
      onPointerDown={(event) => {
        hasPressBegunInside.current = event.target !== event.currentTarget;
      }}
      onClick={(event) => {
        // Selecting text can end outside, which is no press on the outside.
        const isOutside = event.target === event.currentTarget && !hasPressBegunInside.current;

        hasPressBegunInside.current = false;

        if (isOutside && props.closesOnOutsidePress) {
          onDismiss?.();
        }
      }}
    >
      <div className={outline}>
        <div className={card}>{props.children}</div>
      </div>
    </dialog>
  );
}
