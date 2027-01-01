import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { barPopoverStyles } from '../../system/shell/bar-popover-styles.ts';

const bar = css({
  alignItems: 'center',
  display: 'flex',
  flexShrink: '0',
  flexWrap: 'wrap',
  gap: '3',
  justifyContent: 'flex-end',
  marginInline: 'auto',
  maxWidth: '696px',
  minHeight: '14',
  paddingInline: '4',
  position: 'relative',
  width: 'full',
  '& > a': { _touch: { paddingBlock: '2.5' } },
});

const summary = css({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '9px',
  listStyle: 'none',
  '&::-webkit-details-marker': { display: 'none' },
  _after: {
    content: '""',
    width: '8px',
    height: '8px',
    borderInlineEndWidth: '2px',
    borderBottomWidth: '2px',
    borderColor: 'currentColor',
    transform: 'translateY(-2px) rotate(45deg)',
  },
  backgroundColor: 'surface',
  borderRadius: 'full',
  color: 'text',
  cursor: 'pointer',
  textStyle: 'menuPlace',
  minHeight: '44px',
  paddingBlock: '2',
  paddingInline: '3',
  _hover: { backgroundColor: 'bg.slip' },
  'details[open] > &': {
    backgroundColor: 'bg.slip',
    _after: { transform: 'translateY(2px) rotate(225deg)' },
  },
  whiteSpace: 'nowrap',
});

export interface ThreadTopBarProps {
  // the way back and the thread's subject
  readonly header?: ReactNode;

  // What other modules add: a control in the bar, or a row of their own under it.
  readonly panels?: ReactNode;

  // the controls you rarely need, which open over the messages
  readonly children: ReactNode;
}

export function ThreadTopBar(props: ThreadTopBarProps): ReactNode {
  return (
    <div className={bar}>
      {props.header}
      {props.panels}
      <details>
        <summary className={summary}>Options</summary>
        <div className={barPopoverStyles}>{props.children}</div>
      </details>
    </div>
  );
}
