import type { ReactNode } from 'react';
import { List, Row, Section, Stack, TextAction } from '../../src/index.ts';

export default function SectionSection(): ReactNode {
  return (
    <Stack gap="loose">
      <Section
        title="Ready to pick"
        detail={2}
        actions={<TextAction size="detail">Pick all</TextAction>}
      >
        <List>
          <Row title="Peas" />
          <Row title="Radishes" />
        </List>
      </Section>
      <Section title="Resting" level={3} size="group">
        <p>The far bed is under cover until March.</p>
      </Section>
    </Stack>
  );
}
