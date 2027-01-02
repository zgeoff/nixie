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
          'code',
          'copy',
          'down',
          'download',
          'edit',
          'menu',
          'mic',
          'pause',
          'pin',
          'search',
          'stop',
          'tick',
          'up',
        ] as const
      ).map((name) => (
        <Icon key={name} name={name} size="24" />
      ))}
    </Inline>
  );
}
