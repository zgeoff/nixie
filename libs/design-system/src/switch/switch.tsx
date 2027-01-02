import type { ReactNode } from 'react';
import { focusRingStyles } from '../focus-ring/focus-ring-styles.ts';
import { PressButton } from '../press-button/press-button.tsx';
import { css, cx } from '../styled-system/css';

type SwitchProps = {
  readonly isOn: boolean;
  readonly disabled?: boolean | undefined;
  readonly 'aria-describedby'?: string | undefined;
  readonly onChange: (isOn: boolean) => void;
} & (
  | { readonly label: string; readonly 'aria-labelledby'?: never }
  | { readonly label?: never; readonly 'aria-labelledby': string }
);

const button = css({
  alignItems: 'center',
  display: 'inline-flex',
  justifyContent: 'center',
  flexShrink: '0',
  borderRadius: 'round',
  minHeight: '44px',
  width: '54px',
  cursor: 'pointer',
  _disabled: { opacity: '0.6', cursor: 'not-allowed' },
});

const track = css({
  position: 'relative',
  display: 'block',
  borderRadius: 'round',
  width: '54px',
  height: '30px',
  borderStyle: 'solid',
  borderWidth: 'thin',
  borderColor: 'border.slip',
  backgroundColor: 'bg.slip',
  'button[aria-checked=true] > &': {
    borderColor: 'border.block',
    backgroundColor: 'bright.sky',
    boxShadow: 'inset 0 -3px 0 {colors.lip.sky}',
  },
});

const face = css({
  position: 'absolute',
  top: '50%',
  left: '2px',
  width: '22px',
  height: '22px',
  display: 'grid',
  placeItems: 'center',
  backgroundColor: 'bright.blank',
  borderRadius: 'round',
  borderStyle: 'solid',
  borderWidth: 'thin',
  borderColor: 'text.onBright',
  color: 'text.onBright',
  boxShadow: 'inset 0 -2px 0 rgb(0 0 0 / 12%)',
  transform: 'translateY(-50%)',
  'button[aria-checked=true] &': { transform: 'translate(24px, -50%)' },
  '@media (prefers-reduced-motion: no-preference)': {
    transition: 'transform {durations.settle} {easings.spring}',
  },
});

// A switch applies its change immediately. Its eyes match the monitor in the work window.
export function Switch(props: SwitchProps): ReactNode {
  return (
    <PressButton
      className={cx(button, focusRingStyles)}
      role="switch"
      aria-checked={props.isOn}
      aria-label={props.label}
      aria-labelledby={props['aria-labelledby']}
      aria-describedby={props['aria-describedby']}
      disabled={props.disabled}
      onClick={() => {
        props.onChange(!props.isOn);
      }}
    >
      <span className={track} aria-hidden="true">
        <span className={face}>
          <svg
            width="14"
            height="10"
            viewBox="0 0 14 10"
            fill="none"
            stroke="currentColor"
            strokeLinecap="round"
          >
            {props.isOn ? (
              <path strokeWidth="2.4" d="M3.5 3.3v2.5m7-2.5v2.5" />
            ) : (
              <path strokeWidth="1.7" d="M1.6 5q1.9 2.6 3.8 0m3.2 0q1.9 2.6 3.8 0" />
            )}
          </svg>
        </span>
      </span>
    </PressButton>
  );
}
