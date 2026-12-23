import { css, cx } from '@heynixie/styled-system';
import type { ComponentProps } from 'react';
import { focusRingStyles } from '../focus-ring/focus-ring-styles.ts';
import { pressShellStyles } from '../press-travel/press-shell-styles.ts';
import { pressTravelStyles } from '../press-travel/press-travel-styles.ts';
import { Sheen } from '../sheen/sheen.tsx';

const buttonStyles = css({
  _phone: { height: '44' },
  borderRadius: 'chip',
  height: '46',
  maxWidth: 'full',
  minWidth: '[0]',
});

const shellStyles = css({
  backgroundColor: 'lip.yellow',
  borderRadius: 'chip',
  minWidth: '[0]',
});

const faceStyles = css({
  _phone: {
    height: '[calc(39px - 2 * {borderWidths.press})]',
    lineHeight: '[calc(39px - 2 * {borderWidths.press})]',
    paddingInline: '[calc(14px - {borderWidths.press})]',
    textStyle: 'memoryBlockPhone',
  },
  backgroundColor: 'bright.yellow',
  borderBottomRadius: '[calc(13px - {borderWidths.press})]',
  color: 'text.onBright',
  flexShrink: 0,
  height: '[calc(41px - 2 * {borderWidths.press})]',
  lineHeight: '[calc(41px - 2 * {borderWidths.press})]',
  overflow: 'hidden',
  paddingInline: '[calc(17px - {borderWidths.press})]',
  textOverflow: 'ellipsis',
  textStyle: 'memoryBlock',
  whiteSpace: 'nowrap',
});

export interface MemoryBlockProps extends Omit<
  ComponentProps<'button'>,
  'children' | 'className' | 'style'
> {
  readonly label: string;
}

export function MemoryBlock(props: MemoryBlockProps) {
  const { label, ...buttonProps } = props;

  return (
    <button
      type="button"
      {...buttonProps}
      className={cx(pressTravelStyles, focusRingStyles, buttonStyles)}
    >
      <span className={cx(pressShellStyles, shellStyles)}>
        <span className={faceStyles}>{label}</span>
        <Sheen shape="block" size="46" tone="bright" />
      </span>
    </button>
  );
}
