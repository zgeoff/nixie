import type { ComponentProps, ReactNode } from 'react';
import { focusRingStyles } from '../focus-ring/focus-ring-styles.ts';
import { PressButton } from '../press-button/press-button.tsx';
import { css, cx } from '../styled-system/css';

interface MoreButtonProps extends Omit<ComponentProps<'button'>, 'type'> {
  readonly 'aria-label': string;

  // a small picture of what it opens; three dots, when left out
  readonly children?: ReactNode;
}

const dots = css({
  display: 'inline-grid',
  placeItems: 'center',
  flexShrink: 0,
  minWidth: { base: '9', _touch: '11' },
  height: { base: '8', _touch: '11' },
  borderRadius: 'round',
  color: 'text.muted',
  cursor: 'pointer',
  _expanded: { backgroundColor: 'bg.slip', color: 'text' },
  _hoverable: { _hover: { backgroundColor: 'bg.slip', color: 'text' } },
});

export function MoreButton(props: MoreButtonProps): ReactNode {
  const { children, className, ...button } = props;

  return (
    <PressButton className={cx(dots, focusRingStyles, className)} {...button}>
      {children ?? (
        <svg aria-hidden="true" width="20" height="6" viewBox="0 0 20 6" fill="currentColor">
          <circle cx="3" cy="3" r="2" />
          <circle cx="10" cy="3" r="2" />
          <circle cx="17" cy="3" r="2" />
        </svg>
      )}
    </PressButton>
  );
}
