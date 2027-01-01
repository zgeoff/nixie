import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { css, cx } from '../../../styled-system/css';
import { focusRingStyles } from '../../../system/design/focus-ring/focus-ring-styles.ts';
import { Icon } from '../../../system/design/icon/icon.tsx';
import { pressShellStyles } from '../../../system/design/press-travel/press-shell-styles.ts';
import { pressTravelStyles } from '../../../system/design/press-travel/press-travel-styles.ts';
import { Sheen } from '../../../system/design/sheen/sheen.tsx';

const buttonStyles = css({
  borderRadius: 'round',
  height: '44px',
});

const shellStyles = css({ backgroundColor: 'lip.sky', borderRadius: 'round' });

const faceStyles = css({
  alignItems: 'center',
  backgroundColor: 'bright.sky',
  borderBottomRadius: 'calc(22px - {borderWidths.press})',
  color: 'text.onBright',
  display: 'flex',
  flexShrink: 0,
  gap: '7px',
  height: 'calc(39px - 2 * {borderWidths.press})',
  justifyContent: 'center',
  textStyle: 'pressBright',
  whiteSpace: 'nowrap',
});

interface NewThreadLinkProps {
  readonly compact?: boolean;
}

// Keep a real link so you can open a separate tab without losing your place.
export function NewThreadLink(props: NewThreadLinkProps): ReactNode {
  const compact = props.compact === true;

  return (
    <Link
      aria-label={compact ? 'Start a new thread' : 'New thread'}
      title="New thread"
      className={cx(
        pressTravelStyles,
        focusRingStyles,
        buttonStyles,
        compact && css({ width: '44px' }),
      )}
      to="/threads/new"
    >
      <span className={cx(pressShellStyles, shellStyles)}>
        <span
          className={cx(
            faceStyles,
            !compact && css({ paddingInline: 'calc(18.5px - {borderWidths.press})' }),
          )}
        >
          <Icon name="add" size="21" />
          {compact ? null : 'New thread'}
        </span>
        <Sheen size="44" tone="bright" />
      </span>
    </Link>
  );
}
