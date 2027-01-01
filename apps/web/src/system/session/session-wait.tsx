import type { ReactNode } from 'react';
import { Pressable } from '../design/pressable/pressable.tsx';
import { pageStyles } from '../shell/page-styles.ts';
import { AccessPanel } from './access-panel.tsx';

export interface SessionWaitProps {
  // what went wrong, in the owner's words
  readonly text: string;
  readonly onRetry: () => void;
}

// nixie did not say whether this browser is signed in. The tab keeps its session and looks again.
export function SessionWait(props: SessionWaitProps): ReactNode {
  return (
    <main>
      <AccessPanel heading="Waiting for nixie">
        <p role="alert">{props.text}</p>
        <p id="session-retry" className={pageStyles.muted}>
          This browser stays signed in and tries again by itself.
        </p>
        <Pressable
          aria-describedby="session-retry"
          size="medium"
          kind="sky"
          label="Try now"
          onClick={props.onRetry}
        />
      </AccessPanel>
    </main>
  );
}
