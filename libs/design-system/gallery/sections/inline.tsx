import type { ReactNode } from 'react';
import { Inline, Pressable, Stack } from '../../src/index.ts';

export default function InlineSection(): ReactNode {
  return (
    <Stack>
      {(['tight', 'normal', 'loose'] as const).map((gap) => (
        <Inline gap={gap} key={gap}>
          <Pressable kind="sky" size="small" label="Sow" />
          <Pressable kind="plain" size="small" label="Water the beds" />
          <Pressable kind="plain" size="small" label="Put it off until next week" />
        </Inline>
      ))}
    </Stack>
  );
}
