import { cva } from '@heynixie/styled-system';
import type { ComponentProps } from 'react';

const rootStyles = cva({
  base: {
    display: 'flex',
    flexDirection: 'column',
    maxWidth: 'full',
    position: 'relative',
  },
  variants: {
    variant: {
      bubble: { width: '[fit-content]' },
      card: { width: '[fit-content]' },
      panel: { width: 'full' },
    },
  },
});

// the slip takes no room in the layout, so a parent leaves room for it
const slipStyles = cva({
  base: {
    backgroundColor: 'bg.slip',
    height: 'full',
    left: 'slipX',
    position: 'absolute',
    top: 'slipY',
    width: 'full',
  },
  variants: {
    variant: {
      bubble: { borderRadius: 'bubble' },
      card: { borderRadius: 'card' },
      panel: { borderRadius: 'panel' },
    },
  },
});

// A browser draws a border in whole pixels, rounding down, so each part that has a finer line adds the
// rest of its width as a ring of shadow inside the border.
const boxStyles = cva({
  base: { borderStyle: 'solid', position: 'relative' },
  variants: {
    variant: {
      bubble: {
        borderColor: 'border.slip',
        borderRadius: 'bubble',
        borderWidth: 'thin',
        boxShadow: '[inset 0 0 0 0.75px {colors.border.slip}]',
      },
      card: {
        backgroundColor: 'bg.card',
        borderColor: 'border.card',
        borderRadius: 'card',
        borderWidth: 'block',
        boxShadow: '[inset 0 0 0 0.25px {colors.border.card}]',
      },
      panel: {
        backgroundColor: 'bg.card',
        borderColor: 'border.slip',
        borderRadius: 'panel',
        borderWidth: 'thin',
        boxShadow: '[inset 0 0 0 0.75px {colors.border.slip}]',
      },
    },
  },
});

export interface SlippedCardProps extends Omit<ComponentProps<'div'>, 'className' | 'style'> {
  readonly variant: 'bubble' | 'card' | 'panel';
}

export function SlippedCard(props: SlippedCardProps) {
  const { children, variant, ...divProps } = props;

  return (
    <div {...divProps} className={rootStyles({ variant })}>
      <div aria-hidden="true" className={slipStyles({ variant })} />
      <div className={boxStyles({ variant })}>{children}</div>
    </div>
  );
}
