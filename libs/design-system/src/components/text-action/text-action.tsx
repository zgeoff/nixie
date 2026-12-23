import { css, cva, cx } from '@heynixie/styled-system';
import type { ComponentProps } from 'react';

// 44 high to the touch, and 8 past the words on each side, with the extra pulled back, so it takes
// the room of its words alone. The
// ring goes round the words.
const actionStyles = css({
  '&:is(:focus-visible, [data-focus-visible]) > span': {
    outlineColor: 'border.focus',
    outlineOffset: '4',
    outlineStyle: 'solid',
    outlineWidth: '[2px]',
  },
  _disabled: { cursor: 'not-allowed', opacity: '[0.45]' },
  _focusVisible: { outline: '[none]' },
  alignItems: 'center',
  backgroundColor: '[transparent]',
  color: 'text',
  cursor: 'pointer',
  display: 'inline-flex',
  flexShrink: 0,
  height: '44',
  marginBlock: '[calc((1lh - 44px) / 2)]',
  marginInline: '[-8px]',
  paddingBlock: '0',
  paddingInline: '8',
  whiteSpace: 'nowrap',
});

const sizeStyles = cva({
  variants: {
    size: {
      detail: { textStyle: 'listAction' },
      medium: { textStyle: 'more' },
      note: { textStyle: 'noteStrong' },
      quiet: { textStyle: 'quietAction' },
    },
  },
});

const wordsStyles = css({
  'button:enabled:is(:hover, [data-hover]) > &': {
    _hoverable: {
      textDecorationLine: 'underline',
      textDecorationThickness: '[1.5px]',
      textUnderlineOffset: '[4px]',
    },
  },
  borderRadius: '[4px]',
});

export interface TextActionProps extends Omit<ComponentProps<'button'>, 'className' | 'style'> {
  readonly size: 'detail' | 'medium' | 'note' | 'quiet';
}

export function TextAction(props: TextActionProps) {
  const { children, size, ...buttonProps } = props;

  return (
    <button type="button" {...buttonProps} className={cx(actionStyles, sizeStyles({ size }))}>
      <span className={wordsStyles}>{children}</span>
    </button>
  );
}
