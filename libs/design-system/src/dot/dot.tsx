import type { ReactNode } from 'react';
import { cva } from '../styled-system/css';
import type { Tone } from '../types.ts';

const dotStyles = cva({
  base: {
    borderRadius: '4px',
    borderStyle: 'solid',
    borderWidth: '1px',
    display: 'inline-block',
    flexShrink: 0,
    height: '12px',
    width: '12px',
  },
  variants: {
    tone: {
      plain: { backgroundColor: 'bg.slip', borderColor: 'border.slip' },
      sky: { backgroundColor: 'bright.sky', borderColor: 'border.block' },
      pink: { backgroundColor: 'bright.pink', borderColor: 'border.block' },
      yellow: { backgroundColor: 'bright.yellow', borderColor: 'border.block' },
    },
  },
});

interface DotProps {
  readonly tone: Tone;
}

// A small block of colour. Write the state in words beside it, because a screen reader skips it.
export function Dot(props: DotProps): ReactNode {
  return <span aria-hidden="true" className={dotStyles({ tone: props.tone })} />;
}
