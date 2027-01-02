import type { ReactNode } from 'react';
import type { StackProps } from '../stack/stack.tsx';
import { cva } from '../styled-system/css';

const inlineStyles = cva({
  base: {
    '& > *': { maxWidth: 'full' },
    alignItems: 'center',
    display: 'flex',
    flexWrap: 'wrap',
    minWidth: '0',
  },
  variants: { gap: { tight: { gap: '1' }, normal: { gap: '2' }, loose: { gap: '4' } } },
});

type InlineProps = StackProps;

// Sets parts side by side, and on a new line when they don't fit.
export function Inline(props: InlineProps): ReactNode {
  const { gap = 'normal', ...divProps } = props;

  return <div {...divProps} className={inlineStyles({ gap })} />;
}
