import type { PaidPort, Room } from '../types.ts';

// Stands in for whoever keeps the allowance. It keeps each charge by its key, and has room until the
// test says otherwise.
export function createTestPaid() {
  const charges = new Map<string, number>();

  const state: { room: Room } = { room: { kind: 'room' } };

  const paid: PaidPort = {
    readRoom: () => Promise.resolve(state.room),
    charge: (_wired, charge) => {
      if (state.room.kind === 'room') {
        charges.set(charge.key, charge.dollars);
      }

      return Promise.resolve(state.room);
    },
  };

  return {
    paid,
    charges,
    setRoom: (room: Room) => {
      state.room = room;
    },
  };
}
