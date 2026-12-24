import { done, field, refuse } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import { THREAD_SUBJECT_TYPE, findAskingThread } from '@heynixie/threads';
import { z } from 'zod';
import { COMPUTER_KINDS, HAND_OVER_LAPSES_AFTER_MS } from '../constants.ts';
import { readAsk } from '../state/read-ask.ts';
import { readControl } from '../state/read-control.ts';
import type { ComputerScope } from '../types.ts';
import type { ControlPlan } from './build-take-over.ts';
import { controlRefusal } from './control-refusal.ts';
import type { ControlRefusal } from './control-refusal.ts';
import { requireDesktop } from './require-desktop.ts';

export interface HandOverPlan extends Pick<ControlPlan, 'threadID'> {
  readonly lapsesAfterMs: number | undefined;
}

const MAX_REASON_CHARACTERS = 500;

const input = z.strictObject({
  reason: z
    .string()
    .min(1)
    .max(MAX_REASON_CHARACTERS)
    .describe(
      'What they will find and why it needs them, up to 500 characters, such as "The shop asks for a puzzle to be solved".',
    ),
});

const output = z.object({ lapsesAtMs: field.time() });

export function buildHandOver(
  plan: HandOverPlan,
): Operation<ComputerScope, z.infer<typeof input>, z.infer<typeof output>, ControlRefusal> {
  return {
    description:
      'Asks {{ owner.name }} to take over your computer, and shows your reason on every page of nixie. Use it for what only a person can do, such as a puzzle that proves a person, a check by their bank, or a sign-up that sends a code to their phone. The computer stays yours until they take over. A message tells you when they hand it back, or when the ask lapses after an hour. One ask stands at a time.',
    input,
    output,
    refusal: controlRefusal,
    describeRefusal: (refusal) => refusal.message,
    effects: ['computer.hand-over'],
    content: ['reason'],
    check: async (_asked, tx) => {
      const refusal = await readRefusal(tx);

      return refusal === null ? undefined : refuse(refusal);
    },
    impact: () => ({
      changesData: true,
      undoable: true,
      widensAccess: false,
      destinations: [],
      effects: ['computer.hand-over'],
    }),
    describe: (asked) => ({
      sentence: 'Ask you to take over the computer',
      fields: [{ label: 'Reason', value: asked.reason }],
    }),
    apply: async (tx, asked) => {
      const refusal = await readRefusal(tx);

      if (refusal !== null) {
        return refuse(refusal);
      }

      const threadID = findAskingThread(tx.action.cause) ?? plan.threadID;
      const lapsesAtMs = tx.nowMs + (plan.lapsesAfterMs ?? HAND_OVER_LAPSES_AFTER_MS);

      await tx.append({
        kind: COMPUTER_KINDS.asked,
        subject: await requireDesktop(tx),
        references: [{ role: 'copies', target: { type: THREAD_SUBJECT_TYPE, id: threadID } }],
        clear: { thread: threadID, lapsesAtMs },
        payload: { reason: asked.reason },
      });

      return done({ lapsesAtMs });
    },
  };
}

async function readRefusal(tx: ReadTx<ComputerScope>): Promise<ControlRefusal | null> {
  const control = await readControl(tx);

  if (control !== null && control.held_by !== null) {
    return { kind: 'held', message: 'A person holds the computer already.' };
  }

  const ask = await readAsk(tx);

  return ask === null
    ? null
    : {
        kind: 'already-asked',
        message:
          'You asked already, and that still stands. Wait, or withdraw it with computer_cancel_hand_over.',
      };
}
