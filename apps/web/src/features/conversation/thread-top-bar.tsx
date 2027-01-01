import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';

const bar = css({
  alignItems: 'center',
  display: 'flex',
  flexShrink: '0',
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

// Lies over the messages, so the conversation keeps its room while the options are open.
const panel = css({
  backgroundColor: 'bg.card',
  borderRadius: 'panel',
  borderWidth: 'thin',
  borderColor: 'border.slip',
  boxShadow: 'inset 0 0 0 0.75px {colors.border.slip}, 5px 5px {colors.bg.slip}',
  display: 'flex',
  flexDirection: 'column',
  gap: '2',
  insetInline: '3',
  maxHeight: '60dvh',
  overflowY: 'auto',
  overscrollBehavior: 'contain',
  paddingBlock: '4',
  position: 'absolute',
  top: '100%',
  zIndex: '4',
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

  // the controls you rarely need, which open over the messages
  readonly children: ReactNode;
}

export function ThreadTopBar(props: ThreadTopBarProps): ReactNode {
  return (
    <div className={bar}>
      {props.header}
      <details>
        <summary className={summary}>Options</summary>
        <div className={panel}>{props.children}</div>
      </details>
    </div>
  );
}
