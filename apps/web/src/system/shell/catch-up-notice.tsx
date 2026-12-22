import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { useCatchingUp } from '../live/use-catching-up.ts';
import { useReachFailure } from '../session/use-reach-failure.ts';

const notice = css({
  color: 'textMuted',
  flexShrink: '0',
  fontSize: 'sm',
  marginInlineEnd: 'auto',
  whiteSpace: 'nowrap',
});

// Says that the page may still show an old state. It stands in the bar, whose height is fixed, so no
// button of the page moves as it goes. A page that can't reach nixie says that instead.
export function CatchUpNotice(): ReactNode {
  const isCatchingUp = useCatchingUp();
  const failure = useReachFailure();

  return isCatchingUp && failure === null ? (
    <span className={notice} role="status">
      Catching up…
    </span>
  ) : null;
}
