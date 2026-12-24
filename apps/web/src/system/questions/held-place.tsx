import type { ReactNode } from 'react';
import { useRef } from 'react';
import { css } from '../../styled-system/css';
import { useHeldHeight } from './use-held-height.ts';

export interface HeldPlaceProps {
  // whether the card has left for the end of the page
  readonly isLeft: boolean;
  readonly children: ReactNode;
}

// as tall as the line of a closed card
const line = css({
  alignItems: 'center',
  borderRadius: 'lg',
  borderWidth: '1px',
  color: 'textMuted',
  display: 'flex',
  fontSize: 'sm',
  minHeight: '4.875rem',
  paddingInline: '4',
});

// The place of a card, which stays as tall as the card was once the card came back at the end of the
// page, so nothing below it moves.
export function HeldPlace(props: HeldPlaceProps): ReactNode {
  const placeRef = useRef<HTMLDivElement | null>(null);

  useHeldHeight(placeRef, props.isLeft);

  return (
    <div ref={placeRef}>
      {props.isLeft ? (
        <p className={line}>This came back. It stands at the end of the page.</p>
      ) : (
        props.children
      )}
    </div>
  );
}
