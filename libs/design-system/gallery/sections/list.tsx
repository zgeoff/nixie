import type { ReactNode } from 'react';
import { ActionMenu, Badge, Dot, List, Row, Stack } from '../../src/index.ts';

export default function ListSection(): ReactNode {
  return (
    <Stack gap="loose">
      <List aria-label="Seed orders">
        <Row title="Broad beans" facts="Ordered 3 March" end="£4.20" />
        <Row title="Runner beans" facts="Ordered 1 March" end="£3.80" />
      </List>
      <List aria-label="Recent seed lists" density="compact">
        <Row
          lead={<Dot tone="sky" />}
          title={<a href="#list">Spring sowing.pdf</a>}
          end="120 kB"
          linkArea="row"
        />
        <Row
          title={<a href="#list">Bed plan.png</a>}
          end="2 MB"
          linkArea="row"
          mark={<Badge tone="plain">New</Badge>}
        />
        <Row
          title="Old notes.txt"
          end={
            <ActionMenu
              label="Old notes actions"
              items={[{ label: 'Remove', onSelect: () => {} }]}
            />
          }
        />
      </List>
    </Stack>
  );
}
