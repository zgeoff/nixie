import type { ReactNode } from 'react';
import { css } from '../styled-system/css';

interface DialogAnswersProps {
  readonly children: ReactNode;
}

const row = css({
  alignItems: 'center',
  display: 'flex',
  flexShrink: 0,
  flexWrap: 'wrap',
  gap: '12px',
  maxWidth: 'full',
});

// The row of buttons that ends a dialog, with the one that acts first.
export function DialogAnswers(props: DialogAnswersProps): ReactNode {
  return <div className={row}>{props.children}</div>;
}
