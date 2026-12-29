import type { ReactNode } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../../styled-system/css';
import { useHoldState } from '../../../system/timeline/use-hold-state.ts';

const line = css({
  color: 'textMuted',
  fontSize: 'sm',
  marginInline: 'auto',
  maxWidth: '3xl',
  paddingBlock: '2',
  paddingInline: '4',
  width: 'full',
});

// The button that lets a held conversation go on stands in the options, so this says where to look.
export function HeldLine(): ReactNode {
  const state = useHoldState();

  const text = match(state)
    .with(null, 'none', 'paused-by-nixie', () => null)
    .with('paused', () => 'This conversation is paused. Open Options to resume it.')
    .with('stopped', () => 'This conversation is stopped. Open Options to restart it.')
    .exhaustive();

  return text === null ? null : <p className={line}>{text}</p>;
}
