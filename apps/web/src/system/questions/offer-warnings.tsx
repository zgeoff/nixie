import { Notice } from '@heynixie/design-system';
import type { ReactNode } from 'react';

export interface OfferWarningsProps {
  readonly warnings: readonly string[];
}

// What you should know before you approve a card, such as that its place is blocked now.
export function OfferWarnings(props: OfferWarningsProps): ReactNode {
  return props.warnings.map((warning) => (
    <Notice key={warning} tone="yellow">
      <p role="alert">{warning}</p>
    </Notice>
  ));
}
