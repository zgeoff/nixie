import type { ReactNode } from 'react';
import { CopyValue, Stack } from '../../src/index.ts';

export default function CopyValueSection(): ReactNode {
  return (
    <Stack>
      <CopyValue
        label="Calendar address"
        value="https://garden.example/calendar/3f9a7c21-spring-sowing.ics"
      />
      <CopyValue label="Code" value="BEAN-4410" />
    </Stack>
  );
}
