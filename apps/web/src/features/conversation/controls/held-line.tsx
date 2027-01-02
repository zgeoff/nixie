import type { ReactNode } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../../styled-system/css';
import type { HeldThread } from './collect-thread-holds.ts';
import { useHoldState } from './use-hold-state.ts';

const line = css({
  color: 'textMuted',
  fontSize: 'sm',
  marginInline: 'auto',
  maxWidth: '3xl',
  paddingBlock: '2',
  paddingInline: '4',
  width: 'full',
});

export interface HeldLineProps extends HeldThread {
  // a turn runs or waits for its model
  readonly hasTurn: boolean;
}

// The button that lets a held conversation go on stands in the options, so this says where to look.
export function HeldLine(props: HeldLineProps): ReactNode {
  const state = useHoldState(props);

  const text = match(state)
    .with(null, 'none', 'paused-by-nixie', () => null)
    .with('paused', () =>
      props.hasTurn
        ? 'Pause requested. Open Options to resume the conversation.'
        : 'This conversation is paused. Open Options to resume it.',
    )
    .exhaustive();

  return text === null ? null : <p className={line}>{text}</p>;
}
