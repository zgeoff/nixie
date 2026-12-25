import type { PaidPort } from '../types.ts';

// Stands in for whoever keeps the costs. It keeps each charge by its key.
export function createTestPaid() {
  const charges = new Map<string, number | null>();

  const paid: PaidPort = {
    charge: (_wired, charge) => {
      charges.set(charge.key, charge.dollars);

      return Promise.resolve();
    },
  };

  return { paid, charges };
}
