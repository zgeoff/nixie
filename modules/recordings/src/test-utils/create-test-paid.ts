import type { PaidPort, Room } from '../types.ts';

// Stands in for whoever keeps the allowance. It keeps each charge by its key, and has room until the
// test says otherwise.
export function createTestPaid() {
  const charges = new Map<string, { readonly dollars: number; readonly isGivenBack: boolean }>();

  const state: { room: Room } = { room: { kind: 'room' } };

  const paid: PaidPort = {
    readRoom: () => Promise.resolve(state.room),
    charge: (_wired, charge) => {
      if (state.room.kind === 'room') {
        charges.set(charge.key, { dollars: charge.dollars, isGivenBack: false });
      }

      return Promise.resolve(state.room);
    },
    settle: (_wired, key, mayBeBilled) => {
      const charge = charges.get(key);

      if (charge !== undefined && !mayBeBilled) {
        charges.set(key, { ...charge, isGivenBack: true });
      }

      return Promise.resolve();
    },
  };

  return {
    paid,
    listCharges: () => [...charges.values()],
    setRoom: (room: Room) => {
      state.room = room;
    },
  };
}
