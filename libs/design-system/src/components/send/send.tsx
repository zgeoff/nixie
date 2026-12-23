import { css, cx } from '@heynixie/styled-system';
import type { ComponentProps } from 'react';
import { focusRingStyles } from '../focus-ring/focus-ring-styles.ts';
import { pressShellStyles } from '../press-travel/press-shell-styles.ts';
import { pressTravelStyles } from '../press-travel/press-travel-styles.ts';
import { Sheen } from '../sheen/sheen.tsx';

const buttonStyles = css({ _phone: { height: '38', width: '38' }, height: '44', width: '44' });
const shellStyles = css({ backgroundColor: 'lip.pink' });

const faceStyles = css({
  _phone: { height: '[33px]', width: '[33px]' },
  backgroundColor: 'bright.pink',
  borderRadius: 'round',
  height: '[39px]',
  left: '[0.5px]',
  position: 'absolute',
  top: '[-4.5px]',
  width: '[39px]',
});

const arrowStyles = css({
  _phone: { left: '7', top: '4' },
  fill: '[none]',
  height: '20',
  left: '10',
  position: 'absolute',
  stroke: 'text.onBright',
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  strokeWidth: '[2.6px]',
  top: '7',
  width: '20',
});

const desktopSheenStyles = css({ _phone: { display: 'none' } });
const phoneSheenStyles = css({ _phone: { display: 'contents' }, display: 'none' });

export type SendProps = Omit<ComponentProps<'button'>, 'children' | 'className' | 'style'>;

export function Send(props: SendProps) {
  return (
    <button
      aria-label="Send"
      type="button"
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
    </button>
  );
}
