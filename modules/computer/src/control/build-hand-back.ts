import { done, refuse } from '@heynixie/kernel';
import type { AttemptContext, Operation, ReadTx } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { buildDeskSend } from '../act/build-desk-send.ts';
import { ACT_LIMIT_MS, PAST_LIMIT_MS } from '../constants.ts';
import { findSiteHost } from '../page/find-site-host.ts';
import { openDesktop } from '../session/open-desktop.ts';
import type { DesktopPlan } from '../session/open-desktop.ts';
import type { GuestConnection } from '../session/types.ts';
import { readControl } from '../state/read-control.ts';
import type { ComputerScope } from '../types.ts';
import { askHandBack } from './ask-hand-back.ts';
import type { ControlPlan } from './build-take-over.ts';
import { controlRefusal } from './control-refusal.ts';
import type { ControlRefusal } from './control-refusal.ts';
import { writeHandBack } from './write-hand-back.ts';
import type { HandBackRead } from './write-hand-back.ts';

export interface HandBackPlan extends ControlPlan {
  readonly desktop: DesktopPlan;
}

const NOT_HERE: ControlRefusal = {
  kind: 'not-held',
  message: 'This page does not hold the computer.',
};

const handBackInput = z.strictObject({ connectionID: z.string() });

export function buildHandBack(plan: HandBackPlan) {
  return buildEnding(plan, {
    how: 'handed-back',
    description: 'Hands the computer back to the assistant, from the page that holds it.',
    input: handBackInput,
    effect: 'computer.hand-back',
    sentence: 'Hand the computer back to the assistant',
    readRefusal: async (tx, asked) => {
      const control = await readControl(tx);

      return control?.held_by === asked.connectionID ? null : NOT_HERE;
    },
  });
}

const takeBackInput = z.strictObject({});

export function buildTakeBack(plan: HandBackPlan) {
  return buildEnding(plan, {
    how: 'taken-back',
    description:
      'Takes the computer back from {{ owner.name }} at once, and their input stops reaching it. Use it only when you can no longer wait, because they are at the screen and may lose what they were doing, such as a half-solved puzzle. When nobody holds the computer, it is refused.',
    input: takeBackInput,
    effect: 'computer.take-back',
    sentence: 'Take the computer back from you',
    readRefusal: async (tx) => {
      const control = await readControl(tx);

      return control === null || control.held_by === null ? NOT_HELD : null;
    },
  });
}

interface Ending<Input> {
  readonly how: 'handed-back' | 'taken-back';
  readonly description: string;
  readonly input: z.ZodType<Input>;
  readonly effect: 'computer.hand-back' | 'computer.take-back';
  readonly sentence: string;
  readonly readRefusal: (tx: ReadTx<ComputerScope>, asked: Input) => Promise<ControlRefusal | null>;
}

const output = z.object({ heldForMs: z.number() });

const intentSchema = z.object({
  desktopID: z.string(),
  connectionID: z.string(),
  heldSinceMs: z.number(),
});

type HandBackIntent = z.infer<typeof intentSchema>;

const GUEST_LIMIT_MS = 20_000;

const NOT_HELD: ControlRefusal = {
  kind: 'not-held',
  message: 'Nobody holds the computer now.',
};

// The desktop comes back whatever the guest says, so a computer that died is never kept.
function buildEnding<Input>(
  plan: HandBackPlan,
  ending: Ending<Input>,
): Operation<
  ComputerScope,
  Input,
  z.infer<typeof output>,
  ControlRefusal,
  undefined,
  HandBackIntent,
  HandBackRead
> {
  return {
    description: ending.description,
    input: ending.input,
    output,
    refusal: controlRefusal,
    describeRefusal: (refusal) => refusal.message,
    effects: [ending.effect],
    check: async (asked, tx) => {
      const refusal = await ending.readRefusal(tx, asked);

      return refusal === null ? undefined : refuse(refusal);
    },
    impact: () => ({
      changesData: true,
      undoable: false,
      widensAccess: false,
      destinations: [],
      contacts: 'any',
      effects: [ending.effect],
      uses: [],
      price: 0,
    }),
    describe: () => ({ sentence: ending.sentence, fields: [] }),
    apply: async (tx, asked) => {
      const refusal = await ending.readRefusal(tx, asked);

      if (refusal !== null) {
        return refuse(refusal);
      }

      const control = await readControl(tx);

      if (control === null || control.held_by === null) {
        return refuse(NOT_HELD);
      }

      return tx.send({
        desktopID: control.desktop_id,
        connectionID: control.held_by,
        heldSinceMs: control.held_since_ms ?? tx.nowMs,
      });
    },
    send: {
      // The caller also waits out an act that still runs, which goes first.
      ...buildDeskSend(GUEST_LIMIT_MS, ACT_LIMIT_MS + GUEST_LIMIT_MS + PAST_LIMIT_MS),
      intent: intentSchema,
      runsWhileHeld: true,
      attempt: (intent, context) => readHandBack(plan, intent, context),
      record: async (tx, intent, outcome) => {
        const read = outcome.kind === 'done' ? outcome.sent : null;

        const hasEnded = await writeHandBack(tx, plan, {
          how: ending.how,
          read,
          heldBy: intent.connectionID,
        });

        return match(outcome.kind)
          .with('done', () =>
            hasEnded ? done({ heldForMs: tx.nowMs - intent.heldSinceMs }) : refuse(NOT_HELD),
          )
          .otherwise(() => {});
      },
    },
  };
}

// Stops the page's input first, so nothing lands on the desktop after what the guest says of it.
async function readHandBack(
  plan: HandBackPlan,
  intent: HandBackIntent,
  context: AttemptContext<ComputerScope>,
): Promise<HandBackRead> {
  const live = plan.live;
  const watch = live.watches.get(intent.connectionID);

  if (live.holder?.connectionID === intent.connectionID) {
    live.holder.hasInput = false;
  }

  await watch?.releaseInput();

  const read = await readFromGuest(plan, context, watch?.guest ?? null);

  // The words of a page on a denied site stay out of what the assistant hears.
  const address = read.front.kind === 'browser' ? read.front.address : '';

  if (findSiteHost(address) === null) {
    return read;
  }

  const ruling = await context.checkDestination(address);

  return ruling.kind === 'deny' ? { ...read, text: '' } : read;
}

async function readFromGuest(
  plan: HandBackPlan,
  context: AttemptContext<ComputerScope>,
  guest: Pick<GuestConnection, 'ask'> | null,
): Promise<HandBackRead> {
  if (guest !== null) {
    return askHandBack(guest, context.signal);
  }

  await using desktop = await openDesktop(plan.desktop, context, 'last');

  return await askHandBack(desktop.guest, context.signal);
}
