import type { ReactNode } from 'react';
import { useLayoutEffect, useRef } from 'react';
import { css } from '../../styled-system/css';
import { SlippedCard } from '../design/slipped-card/slipped-card.tsx';
import { pageStyles } from '../shell/page-styles.ts';

interface AccessDialogProps {
  readonly heading: string;
  readonly children: ReactNode;
  readonly onDismiss: (() => void) | null;
}

const dialog = css({
  backgroundColor: 'transparent',
  borderWidth: '0',
  color: 'text',
  margin: 'auto',
  maxHeight: 'calc(100dvh - 1rem)',
  maxWidth: 'calc(100% - 1rem)',
  overflowY: 'auto',
  overflowWrap: 'anywhere',
  padding: '0',
  paddingInlineEnd: 'slipX',
  paddingBottom: 'slipY',
  width: '28rem',
  _backdrop: { backgroundColor: 'scrim' },
});

const content = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '4',
  padding: { base: '4', md: '6' },
  textStyle: 'listWords',
  _phone: { textStyle: 'listWordsPhone' },
});

export function AccessDialog(props: AccessDialogProps): ReactNode {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useLayoutEffect(() => {
    const element = dialogRef.current;

    element?.showModal();
    element?.querySelector<HTMLElement>('[data-dialog-focus]')?.focus();

    return () => {
      element?.close();
    };
  }, []);

  return (
    <dialog
      aria-label={props.heading}
      className={dialog}
      ref={dialogRef}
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
    >
      <SlippedCard variant="panel">
        <div className={content}>
          <h2 className={pageStyles.subheading}>{props.heading}</h2>
          {props.children}
        </div>
      </SlippedCard>
    </dialog>
  );
}
