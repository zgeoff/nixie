import type { ReactNode } from 'react';
import { css } from '../styled-system/css';

interface LoadingProps {
  readonly children: string;
}

// What the page waits for, announced once the screen reader is quiet
export function Loading(props: LoadingProps): ReactNode {
  return (
    <p className={css({ color: 'text.muted', textStyle: 'note' })} role="status">
      {props.children}
    </p>
  );
}
