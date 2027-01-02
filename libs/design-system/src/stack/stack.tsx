import type { ComponentProps, ReactNode } from 'react';
import { cva } from '../styled-system/css';

const stackStyles = cva({
  base: { display: 'flex', flexDirection: 'column', minWidth: '0' },
  variants: { gap: { tight: { gap: '2' }, normal: { gap: '4' }, loose: { gap: '6' } } },
});

export interface StackProps extends Omit<ComponentProps<'div'>, 'className' | 'style'> {
  readonly gap?: 'tight' | 'normal' | 'loose';
}

// Sets parts one under another.
export function Stack(props: StackProps): ReactNode {
  const { gap = 'normal', ...divProps } = props;

  return <div {...divProps} className={stackStyles({ gap })} />;
}
