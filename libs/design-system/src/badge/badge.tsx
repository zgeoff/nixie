import type { ReactNode } from 'react';
import { cva } from '../styled-system/css';
import type { Tone } from '../types.ts';

const badgeStyles = cva({
  base: {
    borderRadius: 'tick',
    display: 'inline-block',
    maxWidth: 'full',
    overflowWrap: 'anywhere',
    paddingBlock: '3px',
    paddingInline: '9px',
    textStyle: 'noteStrong',
  },
  variants: {
    tone: {
      plain: { backgroundColor: 'bg.slip', color: 'text' },
      sky: { backgroundColor: 'bright.sky', color: 'text.onBright' },
      pink: { backgroundColor: 'bright.pink', color: 'text.onBright' },
      yellow: { backgroundColor: 'bright.yellow', color: 'text.onBright' },
    },
  },
});

interface BadgeProps {
  readonly tone: Tone;
  readonly children: ReactNode;
}

// How a thing stands, in a word or two. It has no lip, because nothing happens when you press it.
export function Badge(props: BadgeProps): ReactNode {
  return <span className={badgeStyles({ tone: props.tone })}>{props.children}</span>;
}
