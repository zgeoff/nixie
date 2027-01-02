import type { ReactNode, RefObject } from 'react';
import { useLayoutEffect, useRef } from 'react';
import { cva } from '../styled-system/css';
import { restoreFocus } from './restore-focus.ts';
import type { DialogPlacement, DialogSize, FocusTarget } from './types.ts';

interface DialogFrameProps {
  readonly heading: string;
  readonly describedBy?: string;
  readonly size: DialogSize;

  // centre, when left out
  readonly placement?: DialogPlacement;
  readonly closesOnOutsidePress: boolean;
  readonly onDismiss: (() => void) | null;
  readonly returnFocusTo: FocusTarget | undefined;

  // for a caller that measures the dialog
  readonly frameRef?: RefObject<HTMLDialogElement | null> | undefined;
  readonly children: ReactNode;
}

const dialog = cva({
  base: {
    backgroundColor: 'transparent',
    borderWidth: '0',
    color: 'text',
    overflow: 'hidden',
    overflowWrap: 'anywhere',
    padding: '0',
    '&[open]': { display: 'flex' },
    _backdrop: { backgroundColor: 'scrim' },
  },
  variants: {
    placement: {
      anchor: {
        bottom: 'auto',
        insetInlineEnd: '3',
        insetInlineStart: 'auto',
        margin: '0',
        maxHeight: 'calc(100dvh - 5rem)',
        maxWidth: 'calc(100vw - 1.5rem)',
        paddingBottom: 'slipY',
        paddingInlineEnd: 'slipX',
        position: 'fixed',
        top: '4rem',
        width: '19rem',
        '@supports (position-anchor: --any)': {
          insetInlineEnd: 'clamp(12px, anchor(right), max(12px, calc(100vw - 19rem - 12px)))',
          maxHeight: 'calc(100dvh - anchor(bottom) - 16px)',
          top: 'min(calc(anchor(bottom) + 8px), 25dvh)',
        },
      },
      beside: {
        insetBlock: { base: 'auto 0', md: '0' },
        insetInline: '0',
        margin: { base: '0 auto', md: 'auto' },
        maxHeight: { base: '82dvh', md: 'calc(100dvh - 2rem)' },
        maxWidth: 'full',
        paddingBottom: 'slipY',
        paddingInlineEnd: 'slipX',
        width: { base: 'full', md: 'clamp(20rem, 30vw, 26rem)' },

        // leaves what the dialog is about in the light
        _backdrop: { clipPath: 'var(--dialog-cutout, none)' },
        '&[data-side=left]': { marginLeft: '16px' },
        '&[data-side=right]': { marginRight: '16px' },
      },
      centre: {
        margin: 'auto',
        maxHeight: 'calc(100dvh - 1.5rem)',
        paddingBottom: 'slipY',
        paddingInlineEnd: 'slipX',
        width: '28rem',

        // stronger than a width that the dialog's parent sets on each of its children
        '&[open]': { maxWidth: 'calc(100% - 1.5rem)' },
        '&[data-size=form]': { width: '42rem' },
        '&[data-size=wide]': { width: '60rem' },
      },
      start: {
        height: '100dvh',
        insetInlineStart: '0',
        margin: '0',
        maxHeight: '100dvh',
        maxWidth: '85vw',
        width: '18rem',
        _open: {
          transition: 'inset-inline-start 200ms ease-out',
          _motionReduce: { transition: 'none' },
          _starting: { insetInlineStart: '-100%' },
        },
      },
    },
  },
});

const outline = cva({
  base: { display: 'flex', flex: '1', minHeight: '0', minWidth: '0', position: 'relative' },
  variants: {
    isRaised: {
      false: {},
      true: {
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
      },
    },
  },
});

const card = cva({
  base: {
    position: 'relative',
    borderColor: 'border.card',
    display: 'flex',
    flex: '1',
    flexDirection: 'column',
    minHeight: '0',
    minWidth: '0',
    overflow: 'hidden',
    textAlign: 'start',
    textStyle: 'listWords',
    _phone: { textStyle: 'listWordsPhone' },
  },
  variants: {
    isRaised: {
      false: { backgroundColor: 'canvas', borderInlineEndWidth: '1px' },
      true: { backgroundColor: 'bg.card', borderRadius: 'panel', borderWidth: 'block' },
    },
  },
});

// The box that every dialog stands in. It opens when it mounts and closes when it unmounts, so the
// caller alone decides when it goes.
export function DialogFrame(props: DialogFrameProps): ReactNode {
  const ownRef = useRef<HTMLDialogElement>(null);
  const ref = props.frameRef ?? ownRef;
  const hasPressBegunInside = useRef(false);
  const onDismiss = props.onDismiss;
  const placement = props.placement ?? { kind: 'centre' };
  const isRaised = placement.kind !== 'start';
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
  }, [ref, returnFocusTo]);

  return (
    <dialog
      aria-describedby={props.describedBy}
      aria-label={props.heading}
      className={dialog({ placement: placement.kind })}
      data-side={placement.kind === 'beside' ? (placement.side ?? undefined) : undefined}
      data-size={props.size}
      ref={ref}
      style={placement.kind === 'anchor' ? { positionAnchor: placement.name } : undefined}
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
      <div className={outline({ isRaised })}>
        <div className={card({ isRaised })}>{props.children}</div>
      </div>
    </dialog>
  );
}
