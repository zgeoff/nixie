import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';

export interface OfferWarningsProps {
  readonly warnings: readonly string[];
}

const warned = css({
  borderColor: 'borderStrong',
  borderInlineStartWidth: '4px',
  fontSize: 'sm',
  paddingInlineStart: '3',
});

// What you should know before you approve a card, such as that its place is blocked now.
export function OfferWarnings(props: OfferWarningsProps): ReactNode {
  return props.warnings.map((warning) => (
    <p className={warned} key={warning} role="alert">
      {warning}
    </p>
  ));
}
