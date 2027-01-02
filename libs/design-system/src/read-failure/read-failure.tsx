import type { ReactNode } from 'react';
import { Inline } from '../inline/inline.tsx';
import { Notice } from '../notice/notice.tsx';
import { Pressable } from '../pressable/pressable.tsx';
import { css } from '../styled-system/css';
import { TextAction } from '../text-action/text-action.tsx';

interface ReadFailureProps {
  readonly children: string;
  readonly reason?: string | undefined;
  readonly size?: 'block' | 'inline';
  readonly retryLabel?: string;
  readonly isRetrying?: boolean;
  readonly onRetry?: (() => void) | undefined;
}

// What did not load, and the way to ask again. Draw it beside the earlier content, which stays.
export function ReadFailure(props: ReadFailureProps): ReactNode {
  const retryLabel = props.retryLabel ?? 'Try again';
  const words = props.reason === undefined ? props.children : `${props.children} ${props.reason}`;

  // A button that turns off for real drops the focus of the person who pressed it.
  const retry = {
    'aria-disabled': props.isRetrying === true,
    onClick: () => {
      if (props.isRetrying !== true) {
        props.onRetry?.();
      }
    },
  };

  if (props.size === 'inline') {
    return (
      <Inline>
        <p className={css({ textStyle: 'note' })} role="alert">
          {words}
        </p>
        {props.onRetry !== undefined && (
          <TextAction {...retry} size="note">
            {retryLabel}
          </TextAction>
        )}
      </Inline>
    );
  }

  return (
    <Notice
      action={
        props.onRetry !== undefined && (
          <Pressable {...retry} kind="plain" label={retryLabel} size="small" />
        )
      }
      tone="yellow"
    >
      <p role="alert">{words}</p>
    </Notice>
  );
}
