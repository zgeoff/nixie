import type { ReactNode } from 'react';
import { Pressable } from '../pressable/pressable.tsx';
import { css } from '../styled-system/css';

export interface ReadFailureProps {
  // what did not load
  readonly children: string;
  readonly reason?: string | undefined;
  readonly isRetrying?: boolean | undefined;
  readonly onRetry?: (() => void) | undefined;
}

// Says that a read failed, and offers to try again.
export function ReadFailure(props: ReadFailureProps): ReactNode {
  return (
    <div
      className={css({
        alignItems: 'flex-start',
        display: 'flex',
        flexDirection: 'column',
        gap: '2',
      })}
    >
      <p role="alert">{[props.children, props.reason].filter(Boolean).join(' ')}</p>
      {props.onRetry === undefined ? null : (
        <Pressable
          disabled={props.isRetrying}
          kind="plain"
          label={'Try again'}
          onClick={props.onRetry}
          size="small"
        />
      )}
    </div>
  );
}
