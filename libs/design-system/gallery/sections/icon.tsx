import type { ReactNode } from 'react';
import { Icon, Inline } from '../../src/index.ts';

export default function IconSection(): ReactNode {
  return (
    <Inline>
      {(
        [
          'add',
          'back',
          'call',
          'close',
          'download',
          'menu',
          'mic',
          'pause',
          'pin',
          'search',
          'tick',
        ] as const
      ).map((name) => (
        <Icon key={name} name={name} size="24" />
      ))}
    </Inline>
  );
}
