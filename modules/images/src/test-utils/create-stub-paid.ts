import type { PaidPort, Room } from '../types.ts';

export interface StubPaid {
  readonly paid: PaidPort;

  // The dollars of each charge that was not given back, in order.
  readonly listCharges: () => readonly number[];

  // Refuses every later charge with this.
  readonly refuseWith: (room: Extract<Room, { kind: 'no-room' }>) => void;
}

// An allowance in memory, for whoever fills the port.
export function createStubPaid(): StubPaid {
  const charges = new Map<string, number>();

  const state: { room: Room } = { room: { kind: 'room' } };

  return {
    listCharges: () => [...charges.values()],
    refuseWith: (room) => {
      state.room = room;
    },
    paid: {
      readRoom: () => Promise.resolve(state.room),
      charge: (_wired, charge) => {
        if (state.room.kind === 'room') {
          charges.set(charge.key, charge.dollars);
        }

        return Promise.resolve(state.room);
      },
      settle: (_wired, key, mayBeBilled) => {
        if (!mayBeBilled) {
          charges.delete(key);
        }

        return Promise.resolve();
      },
    },
  };
}
