import type { ReactNode } from 'react';
import { Dot, Inline } from '../../src/index.ts';

export default function DotSection(): ReactNode {
  return (
    <Inline gap="loose">
      <Inline>
        <Dot tone="plain" /> Resting
      </Inline>
      <Inline>
        <Dot tone="sky" /> Watering
      </Inline>
      <Inline>
        <Dot tone="pink" /> Needs you
      </Inline>
      <Inline>
        <Dot tone="yellow" /> Dry
      </Inline>
    </Inline>
  );
}
