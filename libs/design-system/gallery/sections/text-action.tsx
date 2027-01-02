import type { ReactNode } from 'react';
import { Inline, TextAction } from '../../src/index.ts';

export default function TextActionSection(): ReactNode {
  return (
    <Inline gap="loose">
      {(['medium', 'quiet', 'detail', 'note'] as const).map((size) => (
        <TextAction key={size} size={size}>
          {size}
        </TextAction>
      ))}
    </Inline>
  );
}
