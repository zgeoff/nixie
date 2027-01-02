import type { ComponentProps } from 'react';
import { focusRingStyles } from '../focus-ring/focus-ring-styles.ts';
import { PressButton } from '../press-button/press-button.tsx';
import { pressShellStyles } from '../press-travel/press-shell-styles.ts';
import { pressTravelStyles } from '../press-travel/press-travel-styles.ts';
import { Sheen } from '../sheen/sheen.tsx';
import { css, cx } from '../styled-system/css';

const buttonStyles = css({
  _phone: {
    height: '38px',
    width: '38px',
    minHeight: '0',
    _before: { content: '""', position: 'absolute', inset: '-3px' },
  },
  borderRadius: 'round',
  height: '44px',
  width: '44px',
});

const shellStyles = css({ backgroundColor: 'lip.pink', borderRadius: 'round' });

// a circle as wide as the button, less the ring of a light one, and 5 up, so the lip shows under it
const faceStyles = css({
  _phone: {
    height: 'calc(38px - 2.5 * {borderWidths.press})',
    width: 'calc(38px - 2.5 * {borderWidths.press})',
  },
  backgroundColor: 'bright.pink',
  borderRadius: 'round',
  height: 'calc(44px - 2.5 * {borderWidths.press})',
  left: 'calc(0.25 * {borderWidths.press})',
  position: 'absolute',
  top: 'calc(0.25 * {borderWidths.press} - 5px)',
  width: 'calc(44px - 2.5 * {borderWidths.press})',
});

const arrowStyles = css({
  _phone: {
    left: 'calc(9px - {borderWidths.press})',
    top: 'calc(6px - {borderWidths.press})',
  },
  fill: 'none',
  height: '20px',
  left: 'calc(12px - {borderWidths.press})',
  position: 'absolute',
  stroke: 'text.onBright',
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  strokeWidth: '2.6px',
  top: 'calc(9px - {borderWidths.press})',
  width: '20px',
});

const desktopSheenStyles = css({ _phone: { display: 'none' } });
const phoneSheenStyles = css({ _phone: { display: 'contents' }, display: 'none' });

type SendProps = Omit<ComponentProps<'button'>, 'children' | 'className' | 'style'>;

export function Send(props: SendProps) {
  return (
    <PressButton
      aria-label="Send"
      {...props}
      className={cx(pressTravelStyles, focusRingStyles, buttonStyles)}
    >
      <span className={cx(pressShellStyles, shellStyles)}>
        <span className={faceStyles} />
        <svg aria-hidden="true" className={arrowStyles} viewBox="0 0 20 20">
          <path d="M10 17v-13m-5.5 5.5l5.5-5.5 5.5 5.5" />
        </svg>
        <span className={desktopSheenStyles}>
          <Sheen size="44" tone="bright" />
        </span>
        <span className={phoneSheenStyles}>
          <Sheen size="38" tone="bright" />
        </span>
      </span>
    </PressButton>
  );
}
