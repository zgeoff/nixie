import type { ReactNode } from 'react';
import { css } from '../styled-system/css';
import { isDrawn } from '../utils/is-drawn.ts';

const emptyStyles = css({
  color: 'text.muted',
  display: 'flex',
  flexDirection: 'column',
  gap: '2',
  minWidth: '0',
  overflowWrap: 'anywhere',
  textStyle: 'reason',
});

interface EmptyProps {
  readonly title?: string;
  readonly isSearch?: boolean;
  readonly children?: ReactNode;
}

// A list with nothing in it. An empty search is announced, because the person is typing elsewhere.
export function Empty(props: EmptyProps): ReactNode {
  return (
    <div className={emptyStyles} role={props.isSearch === true ? 'status' : undefined}>
      {isDrawn(props.title) && (
        <p className={css({ color: 'text', textStyle: 'panelTitle' })}>{props.title}</p>
      )}
      {isDrawn(props.children) && <div>{props.children}</div>}
    </div>
  );
}
