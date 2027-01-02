import type { ReactNode } from 'react';
import { Disclosure } from '../../src/index.ts';

export default function DisclosureSection(): ReactNode {
  return (
    <Disclosure label="Removed beds" detail={2} open>
      The gravel bed and the one under the oak.
    </Disclosure>
  );
}
