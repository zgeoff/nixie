import type { ReactNode } from 'react';
import { css, cva } from '../styled-system/css';
import type { DialogSize } from './types.ts';

interface DialogFooterProps {
  readonly size: DialogSize;
  readonly status?: ReactNode;
  readonly children: ReactNode;
}

const footer = cva({
  base: {
    display: 'flex',
    flexDirection: 'column',
    flexShrink: 0,
    gap: '3',
    minWidth: '0',
    paddingBottom: { base: '4', md: '6' },
    paddingInline: { base: '4', md: '6' },
  },
  variants: {
    size: {
      form: { borderTopWidth: '1px', borderColor: 'border.hairline', paddingTop: '4' },
      question: { paddingTop: '3' },
      wide: { borderTopWidth: '1px', borderColor: 'border.hairline', paddingTop: '4' },
    },
  },
});

const statusStyles = css({
  alignItems: 'flex-start',
  display: 'flex',
  flexDirection: 'column',
  gap: '2',
  maxHeight: '30dvh',
  minWidth: '0',
  overflowY: 'auto',
  textStyle: 'note',
  _empty: { display: 'none' },
});

// The part of a dialog that stays in view while its body scrolls.
export function DialogFooter(props: DialogFooterProps): ReactNode {
  return (
    <div className={footer({ size: props.size })} data-size={props.size}>
      <div className={statusStyles}>{props.status}</div>
      {props.children}
    </div>
  );
}
