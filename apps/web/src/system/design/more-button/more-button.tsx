import type { ComponentProps, ReactNode } from 'react';
import { css, cx } from '../../../styled-system/css';
import { focusRingStyles } from '../focus-ring/focus-ring-styles.ts';

interface MoreButtonProps extends Omit<ComponentProps<'button'>, 'type' | 'children'> {
  readonly 'aria-label': string;
}

const dots = css({
  display: 'inline-grid',
  placeItems: 'center',
  flexShrink: 0,
  width: { base: '9', _touch: '11' },
  height: { base: '8', _touch: '11' },
  borderRadius: 'round',
  color: 'text.muted',
  cursor: 'pointer',
  _expanded: { backgroundColor: 'bg.slip', color: 'text' },
  _hoverable: { _hover: { backgroundColor: 'bg.slip', color: 'text' } },
});

export function MoreButton(props: MoreButtonProps): ReactNode {
  const { className, ...button } = props;

  return (
    <button type="button" className={cx(dots, focusRingStyles, className)} {...button}>
      <svg aria-hidden="true" width="20" height="6" viewBox="0 0 20 6" fill="currentColor">
        <circle cx="3" cy="3" r="2" />
        <circle cx="10" cy="3" r="2" />
        <circle cx="17" cy="3" r="2" />
      </svg>
    </button>
  );
}
