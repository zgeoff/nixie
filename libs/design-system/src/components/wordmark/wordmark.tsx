import { css, cva, cx } from '@heynixie/styled-system';
import type { ComponentProps } from 'react';

const markStyles = cva({
  base: {
    display: 'block',
    fontFamily: 'name',
    fontWeight: '[600]',
    letterSpacing: '[-0.012em]',
    position: 'relative',
    whiteSpace: 'nowrap',
  },
  variants: {
    size: {
      large: {
        fontSize: '[56px]',
        height: '[67.2px]',
        lineHeight: '[67.2px]',
        width: '[118.08px]',
      },
      small: { fontSize: '[40px]', height: '48', lineHeight: '[48px]', width: '[84.2px]' },
    },
  },
});

export interface WordmarkProps extends Omit<
  ComponentProps<'span'>,
  'children' | 'className' | 'style'
> {
  readonly size: 'large' | 'small';
}

export function Wordmark(props: WordmarkProps) {
  const { size, ...spanProps } = props;

  return (
    <span aria-label="nixie" role="img" {...spanProps} className={markStyles({ size })}>
      <WordmarkCopy layer="slip" size={size} />
      <WordmarkCopy layer="name" size={size} />
    </span>
  );
}

const copyStyles = cva({
  base: { position: 'absolute' },
  variants: {
    layer: { name: { color: 'text', left: '0', top: '0' }, slip: { color: 'bright.pink' } },
    size: { large: {}, small: {} },
  },
  compoundVariants: [
    { css: { left: '[3.08px]', top: '[3.234px]' }, layer: 'slip', size: 'large' },
    { css: { left: '[2.2px]', top: '[2.31px]' }, layer: 'slip', size: 'small' },
  ],
});

const dotStyles = css({ backgroundColor: '[currentColor]', position: 'absolute' });

const squareDotStyles = cva({
  variants: {
    size: {
      large: {
        borderRadius: '[2.9px]',
        height: '[10.36px]',
        left: '[32.32px]',
        top: '[13.16px]',
        width: '[10.36px]',
      },
      small: {
        borderRadius: '[2.07px]',
        height: '[7.4px]',
        left: '[23.3px]',
        top: '[9.4px]',
        width: '[7.4px]',
      },
    },
  },
});

const roundDotStyles = cva({
  base: { borderRadius: 'round' },
  variants: {
    size: {
      large: { height: '[10.36px]', left: '[73.32px]', top: '[9.8px]', width: '[10.36px]' },
      small: { height: '[7.4px]', left: '[52.8px]', top: '7', width: '[7.4px]' },
    },
  },
});

interface WordmarkCopyProps {
  readonly layer: 'name' | 'slip';
  readonly size: WordmarkProps['size'];
}

// dotless letters, so the two dots can be drawn with their own shapes
function WordmarkCopy(props: WordmarkCopyProps) {
  return (
    <span aria-hidden="true" className={copyStyles({ layer: props.layer, size: props.size })}>
      nıxıe
      <span className={cx(dotStyles, squareDotStyles({ size: props.size }))} />
      <span className={cx(dotStyles, roundDotStyles({ size: props.size }))} />
    </span>
  );
}
