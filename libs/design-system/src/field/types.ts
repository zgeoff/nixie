import type { ReactNode } from 'react';

export interface FieldFrameProps {
  readonly label: string;

  // above, when left out
  readonly labelPlacement?: 'above' | 'hidden' | 'side' | undefined;
  readonly hint?: ReactNode;
  readonly error?: string | undefined;
}
