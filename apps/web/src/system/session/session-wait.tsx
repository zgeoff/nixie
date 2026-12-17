import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';

export interface SessionWaitProps {
  // what went wrong, in the owner's words
  readonly text: string;
  readonly onRetry: () => void;
}

const page = css({ marginInline: 'auto', maxWidth: 'md', padding: '4' });
const muted = css({ color: 'textMuted', fontSize: 'sm' });

const button = css({
  borderColor: 'borderStrong',
  borderWidth: '1px',
  marginTop: '3',
  paddingBlock: '1',
  paddingInline: '3',
});

// nixie did not say whether this browser is signed in. The tab keeps its session and looks again.
export function SessionWait(props: SessionWaitProps): ReactNode {
  return (
    <main className={page}>
      <p role="alert">{props.text}</p>
      <p className={muted}>This browser stays signed in and tries again by itself.</p>
      <button className={button} onClick={props.onRetry} type="button">
        Try now
      </button>
    </main>
  );
}
