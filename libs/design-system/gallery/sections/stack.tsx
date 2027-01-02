import type { ReactNode } from 'react';
import { Badge, Stack } from '../../src/index.ts';

export default function StackSection(): ReactNode {
  return (
    <Stack gap="loose">
      {(['tight', 'normal', 'loose'] as const).map((gap) => (
        <Stack gap={gap} key={gap}>
          <div>
            <Badge tone="plain">{gap}</Badge>
          </div>
          <div>
            <Badge tone="plain">Beans</Badge>
          </div>
          <div>
            <Badge tone="plain">Peas</Badge>
          </div>
        </Stack>
      ))}
    </Stack>
  );
}
