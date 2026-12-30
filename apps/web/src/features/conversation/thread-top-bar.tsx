import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';

const bar = css({
  alignItems: 'center',
  borderBottomWidth: '1px',
  display: 'flex',
  flexShrink: '0',
  gap: '3',
  justifyContent: 'flex-end',
  marginInline: 'auto',
  maxWidth: '3xl',
  minHeight: '12',
  paddingInline: '4',
  position: 'relative',
  width: 'full',
  '& > a': { _touch: { paddingBlock: '2.5' } },
});

// Lies over the messages, so the conversation keeps its room while the options are open.
const panel = css({
  backgroundColor: 'canvas',
  borderBottomWidth: '1px',
  display: 'flex',
  flexDirection: 'column',
  gap: '2',
  insetInline: '0',
  maxHeight: '60dvh',
  overflowY: 'auto',
  overscrollBehavior: 'contain',
  paddingBlock: '3',
  position: 'absolute',
  top: '100%',
  zIndex: '4',
});

const summary = css({
  alignContent: 'center',
  color: 'link',
  cursor: 'pointer',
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
