import type { ReactNode } from 'react';
import { Badge, Inline } from '../../src/index.ts';

export default function BadgeSection(): ReactNode {
  return (
    <Inline>
      <Badge tone="plain">Current</Badge>
      <Badge tone="sky">Watering</Badge>
      <Badge tone="pink">Needs you</Badge>
      <Badge tone="yellow">Dry</Badge>
    </Inline>
  );
}
