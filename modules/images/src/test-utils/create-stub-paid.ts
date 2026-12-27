import type { PaidPort } from '../types.ts';

export interface StubPaid {
  readonly paid: PaidPort;

  // The dollars of each charge that was not taken back, in order. null is an unknown price.
  readonly listCharges: () => readonly (number | null)[];
}

// The records of what drawing costs, in memory, for whoever fills the port.
export function createStubPaid(): StubPaid {
  const charges = new Map<string, number | null>();

  return {
    listCharges: () => [...charges.values()],
    paid: {
      charge: (_wired, charge) => {
        charges.set(charge.key, charge.dollars);

        return Promise.resolve();
      },
      settle: (_wired, key, mayBeBilled, reportedDollars) => {
        if (reportedDollars !== undefined) {
          charges.set(key, reportedDollars);
        }

        if (!mayBeBilled) {
          charges.delete(key);
        }

        return Promise.resolve();
      },
    },
  };
}
