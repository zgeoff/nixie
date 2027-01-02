import type { ReactNode } from 'react';
import { Disclosure, Stack } from '../../src/index.ts';

export default function DisclosureSection(): ReactNode {
  return (
    <Stack>
      <Disclosure label="Removed beds" detail={2} open>
        The gravel bed and the one under the oak.
      </Disclosure>
      <Disclosure label="Seeds, tools and the cost" detail="12 things to buy">
        Two packets of beans, and a hoe.
      </Disclosure>
    </Stack>
  );
}
