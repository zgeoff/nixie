import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';

const bar = css({
  alignItems: 'center',
  display: 'flex',
  flexShrink: '0',
  gap: '3',
  justifyContent: 'flex-end',
  marginInline: 'auto',
  maxWidth: '3xl',
  minHeight: '14',
  paddingInline: '4',
  position: 'relative',
  width: 'full',
  '& > a': { _touch: { paddingBlock: '2.5' } },
});

// Lies over the messages, so the conversation keeps its room while the options are open.
const panel = css({
  backgroundColor: 'surface',
  borderRadius: '2xl',
  borderWidth: '1px',
  boxShadow: 'md',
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
  alignContent: 'center',
  borderRadius: 'full',
  color: 'text',
  cursor: 'pointer',
  fontFamily: 'name',
  paddingBlock: '2',
  paddingInline: '3',
  _hover: { backgroundColor: 'slip' },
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
