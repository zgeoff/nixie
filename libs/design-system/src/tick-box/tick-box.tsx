import type { ComponentProps } from 'react';
import { Icon } from '../icon/icon.tsx';
import { css } from '../styled-system/css';

const rootStyles = css({
  display: 'inline-flex',
  flexShrink: 0,
  height: '24px',
  position: 'relative',
  width: '24px',
});

// the real tick box, unseen and 44 each way to the touch
const inputStyles = css({
  appearance: 'none',
  _disabled: { cursor: 'not-allowed' },
  cursor: 'pointer',
  height: '44px',
  left: '-10px',
  margin: '0',
  outline: 'none',
  position: 'absolute',
  top: '-10px',
  width: '44px',
});

const boxStyles = css({
  'input:checked + &': {
    '& > svg': { visibility: 'visible' },
    backgroundColor: 'bright.sky',
    borderColor: 'border.block',
    borderWidth: 'picture',
    boxShadow: 'none',
    opacity: '1',
  },
  'input:is(:focus-visible, [data-focus-visible]) + &': {
    outlineColor: 'border.focus',
    outlineOffset: '3px',
    outlineStyle: 'solid',
    outlineWidth: '3px',
  },
  'input:is(:hover, [data-hover]) + &': { _hoverable: { opacity: '1' } },
  'input[aria-invalid=true]:not(:checked) + &': {
    borderColor: 'bright.pink',
    boxShadow: 'inset 0 0 0 0.75px {colors.bright.pink}',
    opacity: '1',
  },
  '& > svg': { visibility: 'hidden' },
  alignItems: 'center',
  borderColor: 'border.slip',
  borderRadius: 'tick',
  borderStyle: 'solid',
  borderWidth: 'thin',
  boxShadow: 'inset 0 0 0 0.75px {colors.border.slip}',
  color: 'text.onBright',
  display: 'flex',
  height: 'full',
  justifyContent: 'center',
  opacity: '0.5',
  pointerEvents: 'none',
  width: 'full',
});

export type TickBoxProps = Omit<
  ComponentProps<'input'>,
  'aria-label' | 'checked' | 'className' | 'onChange' | 'size' | 'style' | 'type'
> & {
  // Omit when a surrounding label supplies the accessible name.
  readonly label?: string;
} & (
    | { readonly isTicked: boolean; readonly onTick: (isTicked: boolean) => void }
    | { readonly isTicked?: never; readonly onTick?: never }
  );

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
          onTick?.(event.target.checked);
        }}
        type="checkbox"
      />
      <span aria-hidden="true" className={boxStyles}>
        <Icon name="tick" size="17" />
      </span>
    </span>
  );
}
