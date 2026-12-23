import { css } from '@heynixie/styled-system';
import type { ComponentProps } from 'react';
import { Icon } from '../icon/icon.tsx';

const rootStyles = css({
  display: 'inline-flex',
  flexShrink: 0,
  height: '24',
  position: 'relative',
  width: '24',
});

// the real tick box, unseen and 44 each way to the touch
const inputStyles = css({
  appearance: 'none',
  cursor: 'pointer',
  height: '44',
  left: '[-10px]',
  margin: '0',
  outline: '[none]',
  position: 'absolute',
  top: '[-10px]',
  width: '44',
});

const boxStyles = css({
  'input:checked + &': {
    '& > svg': { visibility: 'visible' },
    backgroundColor: 'bright.sky',
    borderColor: 'border.block',
    borderWidth: 'picture',
    boxShadow: '[none]',
    opacity: '[1]',
  },
  'input:is(:focus-visible, [data-focus-visible]) + &': {
    outlineColor: 'border.focus',
    outlineOffset: '3',
    outlineStyle: 'solid',
    outlineWidth: '[3px]',
  },
  'input:is(:hover, [data-hover]) + &': { _hoverable: { opacity: '[1]' } },
  '& > svg': { visibility: 'hidden' },
  alignItems: 'center',
  borderColor: 'border.slip',
  borderRadius: 'tick',
  borderStyle: 'solid',
  borderWidth: 'thin',
  boxShadow: '[inset 0 0 0 0.75px {colors.border.slip}]',
  color: 'text.onBright',
  display: 'flex',
  height: 'full',
  justifyContent: 'center',
  opacity: '[0.5]',
  pointerEvents: 'none',
  width: 'full',
});

export interface TickBoxProps extends Omit<
  ComponentProps<'input'>,
  'aria-label' | 'checked' | 'className' | 'onChange' | 'size' | 'style' | 'type'
> {
  readonly isTicked: boolean;
  readonly label: string;
  readonly onTick: (isTicked: boolean) => void;
}

export function TickBox(props: TickBoxProps) {
  const { isTicked, label, onTick, ...inputProps } = props;

  return (
    <span className={rootStyles}>
      <input
        {...inputProps}
        aria-label={label}
        checked={isTicked}
        className={inputStyles}
        onChange={(event) => {
          onTick(event.target.checked);
        }}
        type="checkbox"
      />
      <span aria-hidden="true" className={boxStyles}>
        <Icon name="tick" size="17" />
      </span>
    </span>
  );
}
