import type { ReactNode } from 'react';
import { Badge, FactList } from '../../src/index.ts';

export default function FactListSection(): ReactNode {
  return (
    <FactList
      facts={[
        { label: 'Bed', value: 'By the back door' },
        { label: 'State', value: <Badge tone="sky">Watering</Badge> },
        {
          label: 'Seed list',
          value: 'https://seeds.example/lists/spring/beans-and-peas-for-a-cold-garden',
        },
      ]}
    />
  );
}
