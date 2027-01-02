import type { ReactNode } from 'react';
import { PressButton } from '../press-button/press-button.tsx';
import { css } from '../styled-system/css';

interface SegmentedControlProps<Value> {
  readonly label: string;
  readonly options: readonly { readonly label: string; readonly value: Value }[];
  readonly value: Value;
  readonly isDisabled?: boolean | undefined;
  readonly onChange: (value: Value) => void;
}

const track = css({
  display: 'inline-flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  alignSelf: 'flex-start',
  width: 'fit-content',
  maxWidth: 'full',
  gap: '2px',
  padding: '4px',
  borderRadius: 'bar',
  backgroundColor: 'bg.slip',
});

const segment = css({
  borderRadius: '16px',
  color: 'text',
  textStyle: 'pressSmall',
  flex: '1 0 auto',
  maxWidth: 'full',
  minHeight: { base: '38px', _touch: '44px' },
  paddingInline: { base: '12px', md: '16px' },
  paddingBlock: '5px',

  // the smallest phones, where four short options then share one line
  '@media (max-width: 22rem)': { paddingInline: '6px' },
  borderWidth: '1.5px',
  borderColor: 'transparent',
  cursor: 'pointer',
  overflowWrap: 'anywhere',
  _disabled: { cursor: 'not-allowed', opacity: '0.45' },
  _hoverable: {
    '&:hover:not([aria-pressed=true], :disabled, [aria-disabled=true])': {
      backgroundColor: 'bg.raised',
    },
  },
  _pressed: {
    backgroundColor: 'bright.sky',
    color: 'text.onBright',
    borderColor: 'border.block',
    boxShadow: 'inset 0 -3px 0 {colors.lip.sky}',
    paddingBottom: '8px',
    paddingTop: '2px',
  },
  _focusVisible: { position: 'relative', zIndex: 1 },
});

export function SegmentedControl<Value>(props: SegmentedControlProps<Value>): ReactNode {
  return (
    <div role="group" aria-label={props.label} className={track}>
      {props.options.map((option) => (
        <PressButton
          key={option.label}
          className={segment}
          aria-pressed={option.value === props.value}
          disabled={props.isDisabled}
          onClick={() => {
            props.onChange(option.value);
          }}
        >
          {option.label}
        </PressButton>
      ))}
    </div>
  );
}
