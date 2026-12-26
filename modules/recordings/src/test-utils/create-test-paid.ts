import type { PaidPort } from '../types.ts';

// Stands in for whoever records what a question costs. It keeps each charge by its key.
export function createTestPaid() {
  const charges = new Map<
    string,
    { readonly dollars: number | null; readonly isGivenBack: boolean }
  >();

  const paid: PaidPort = {
    charge: (_wired, charge) => {
      charges.set(charge.key, { dollars: charge.dollars, isGivenBack: false });

      return Promise.resolve();
    },
    settle: (_wired, key, mayBeBilled) => {
      const charge = charges.get(key);

      if (charge !== undefined && !mayBeBilled) {
        charges.set(key, { ...charge, isGivenBack: true });
      }

      return Promise.resolve();
    },
  };

  return { paid, listCharges: () => [...charges.values()] };
}
