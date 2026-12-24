import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { COMPUTER_KINDS, DESKTOP_SUBJECT_TYPE } from '../constants.ts';
import { readControl } from '../state/read-control.ts';
import type { ComputerScope } from '../types.ts';
import { controlRefusal } from './control-refusal.ts';
import type { ControlRefusal } from './control-refusal.ts';

const input = z.strictObject({});
const output = z.object({ kind: z.literal('withdrawn') });

const NOT_ASKED: ControlRefusal = {
  kind: 'not-asked',
  message: 'No ask to take over the computer stands.',
};

export function buildCancelHandOver(): Operation<
  ComputerScope,
  z.infer<typeof input>,
  z.infer<typeof output>,
  ControlRefusal
> {
  return {
    description:
      'Withdraws your ask for {{ owner.name }} to take over the computer. Use it when you got past the problem, or gave up on it. To end a take-over that has started, use computer_take_back.',
    input,
    output,
    refusal: controlRefusal,
    describeRefusal: (refusal) => refusal.message,
    effects: ['computer.cancel-hand-over'],
    impact: () => ({
      changesData: true,
      undoable: true,
      widensAccess: false,
      destinations: [],
      effects: ['computer.cancel-hand-over'],
    }),
    describe: () => ({ sentence: 'Withdraw the ask to take over the computer', fields: [] }),
    apply: async (tx) => {
      const control = await readControl(tx);

      if (control === null || control.ask_event_id === null) {
        return refuse(NOT_ASKED);
      }

      await tx.append({
        kind: COMPUTER_KINDS.askEnded,
        subject: { type: DESKTOP_SUBJECT_TYPE, id: control.desktop_id },
        clear: { how: 'withdrawn' },
      });

      return done({ kind: 'withdrawn' } as const);
    },
  };
}
