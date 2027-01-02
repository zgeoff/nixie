import type { ReactNode } from 'react';
import { Inline, Wordmark } from '../../src/index.ts';

export default function WordmarkSection(): ReactNode {
  return (
    <Inline gap="loose">
      <Wordmark size="large" />
      <Wordmark size="small" />
    </Inline>
  );
}
