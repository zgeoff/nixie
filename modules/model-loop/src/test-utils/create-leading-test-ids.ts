import type { IDSource } from '@heynixie/kernel';
import { createTestIDs } from '@heynixie/kernel/test-utils';

// Counting test IDs that differ in their first group, where a block ID reads them, so two records
// never share a block ID by accident of the test's source.
export function createLeadingTestIDs(): IDSource {
  const base = createTestIDs();
  let drawn = 0;

  return {
    uuid: () => {
      drawn += 1;

      return `${drawn.toString(16).padStart(8, '0')}-0000-4000-8000-000000000000`;
    },
    bytes: base.bytes,
  };
}
