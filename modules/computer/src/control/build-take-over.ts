import { SendRefusedError, done, refuse } from '@heynixie/kernel';
import type { Operation, WriteTx } from '@heynixie/kernel';
import type { ReadActionThread } from '@heynixie/threads';
import { z } from 'zod';
import { buildDeskSend } from '../act/build-desk-send.ts';
import { SOLVE_LIMIT_MS } from '../challenge/types.ts';
import {
  ACT_LIMIT_MS,
  COMPUTER_KINDS,
  DESKTOP_SUBJECT_TYPE,
  PAST_LIMIT_MS,
  TAKEN_OVER,
} from '../constants.ts';
import type { DesktopPlan } from '../session/open-desktop.ts';
import { isAskStanding } from '../state/is-ask-standing.ts';
import { readControl } from '../state/read-control.ts';
import type { ComputerScope, ControlRow } from '../types.ts';
import { controlRefusal } from './control-refusal.ts';
import type { ControlRefusal } from './control-refusal.ts';
import { writeHolder } from './create-live-desk.ts';
import { readTakenThread } from './read-taken-thread.ts';
import { requireDesktop } from './require-desktop.ts';
import { tellThread, toSentenceStart } from './tell-thread.ts';
import type { TellPlan } from './tell-thread.ts';
import type { LiveDesk } from './types.ts';

export interface ControlPlan extends TellPlan {
  readonly live: LiveDesk;
  readonly readActionThread: ReadActionThread;
}

const input = z.strictObject({ connectionID: z.string() });
const output = z.object({ takenOverAtMs: z.number() });
const intentSchema = z.object({ connectionID: z.string(), desktopID: z.string() });

type TakeOverIntent = z.infer<typeof intentSchema>;

// How long a take-over waits for the act under way to end, which may have a challenge solved.
const TAKE_OVER_WAIT_MS = ACT_LIMIT_MS + SOLVE_LIMIT_MS + PAST_LIMIT_MS;
const GUEST_LIMIT_MS = 20_000;

const HELD: ControlRefusal = {
  kind: 'held',
  message: 'Another open page holds the computer. Hand it back there first.',
};

const PAGE_CLOSED: ControlRefusal = {
  kind: 'page-closed',
  message: 'The page with the live view is closed. Open it, and take over there.',
};

// Gives the desktop to the page that asks, once the assistant's act under way has ended. From the
// moment it is asked, no new act starts.
export function buildTakeOver(
  plan: ControlPlan & { readonly desktop: DesktopPlan },
): Operation<
  ComputerScope,
  z.infer<typeof input>,
  z.infer<typeof output>,
  ControlRefusal,
  undefined,
  TakeOverIntent,
  null
> {
  const live = plan.live;

  return {
    description: 'Takes over the computer from the assistant, in the page that shows it live.',
    input,
    output,
    refusal: controlRefusal,
    describeRefusal: (refusal) => refusal.message,
    effects: ['computer.take-over'],
    impact: () => ({
      changesData: true,
      undoable: true,
      widensAccess: false,
      destinations: [],
      contacts: 'any',
      effects: ['computer.take-over'],
      uses: [],
      price: 0,
    }),
    describe: () => ({ sentence: 'Take over the computer', fields: [] }),
    apply: async (tx, asked) => {
      const control = await readControl(tx);

      if (!live.watches.has(asked.connectionID)) {
        return refuse(PAGE_CLOSED);
      }

      const heldSinceMs = pickHeldSince(control, asked.connectionID);

      if (heldSinceMs !== null) {
        return done({ takenOverAtMs: heldSinceMs });
      }

      if (readIsHeld(live, control)) {
        return refuse(HELD);
      }

      const desktop = await requireDesktop(tx);

      await tx.hold(desktop, TAKEN_OVER);

      tx.afterCommit(() => {
        if (live.watches.has(asked.connectionID)) {
          plan.desktop.acts.takeOver.abort('take-over');
        }
      });

      return tx.send({ connectionID: asked.connectionID, desktopID: desktop.id });
    },
    send: {
      // The caller also waits out the act under way, which goes first.
      ...buildDeskSend(GUEST_LIMIT_MS, TAKE_OVER_WAIT_MS + GUEST_LIMIT_MS + PAST_LIMIT_MS),
      intent: intentSchema,
      startBeforeMs: (_intent, times) => times.queuedAtMs + TAKE_OVER_WAIT_MS,
      runsWhileHeld: true,
      attempt: async (intent, context) => {
        const watch = live.watches.get(intent.connectionID);

        if (watch === undefined) {
          throw new SendRefusedError(PAGE_CLOSED.message, { changed: 'nothing' });
        }

        const control = await context.read((tx) => readControl(tx));

        // A page that pressed twice has it already, and asking the guest again would drop the sites
        // that it noted since.
        if (pickHeldSince(control, intent.connectionID) !== null) {
          return null;
        }

        const reply = await watch.guest.ask(
          { kind: 'take-over', isGoingOn: isGoingOn(control) },
          { signal: context.signal },
        );

        if (reply.kind !== 'done') {
          throw new Error(`the desktop answered take-over with ${reply.kind}`);
        }

        return null;
      },
      record: async (tx, intent, outcome) => {
        // The lane has drained any open claimed before this take-over.
        tx.afterCommit(() => {
          plan.desktop.acts.takeOver = new AbortController();
        });

        const control = await readControl(tx);

        const isHere = live.watches.has(intent.connectionID);
        const heldSinceMs = pickHeldSince(control, intent.connectionID);

        if (outcome.kind === 'done' && isHere && heldSinceMs !== null) {
          return done({ takenOverAtMs: heldSinceMs });
        }

        if (outcome.kind === 'done' && isHere && !readIsHeld(live, control)) {
          // An earlier take-over that ended meanwhile, or another that failed, lifted the one hold
          // that a desktop has.
          await tx.hold({ type: DESKTOP_SUBJECT_TYPE, id: intent.desktopID }, TAKEN_OVER);

          await writeTakenOver(tx, plan, intent);

          return done({ takenOverAtMs: control?.held_since_ms ?? tx.nowMs });
        }

        // Of 2 pages that asked at once, the first one's hold stands.
        if (control?.held_by === null) {
          await tx.release({ type: DESKTOP_SUBJECT_TYPE, id: intent.desktopID }, TAKEN_OVER);
        }

        const refusal = isHere ? HELD : PAGE_CLOSED;

        return outcome.kind === 'done' ? refuse(refusal) : undefined;
      },
    },
  };
}

// When the page's own take-over began, or null when it does not hold the desktop.
function pickHeldSince(control: ControlRow | null, connectionID: string): number | null {
  return control?.held_by === connectionID ? control.held_since_ms : null;
}

// Whether a page that is still open holds the desktop. One that closed may be followed by another.
function readIsHeld(live: LiveDesk, control: ControlRow | null): boolean {
  const holder = control?.held_by ?? null;

  return holder !== null && live.watches.has(holder);
}

// Whether a new take-over is the same one still, which another page of the user goes on with after
// the page that held the desktop closed.
function isGoingOn(control: ControlRow | null): boolean {
  return control !== null && control.held_by !== null;
}

async function writeTakenOver(
  tx: WriteTx<ComputerScope>,
  plan: ControlPlan,
  intent: TakeOverIntent,
): Promise<void> {
  const control = await readControl(tx);

  const desktop = { type: DESKTOP_SUBJECT_TYPE, id: intent.desktopID } as const;
  const isSame = isGoingOn(control);

  // An ask from no thread stands too, and the take-over ends it.
  const isAsked = !isSame && isAskStanding(control, tx.nowMs);

  const threadID = await readTakenThread(tx, plan.readActionThread, control);

  const taken = await tx.append({
    kind: COMPUTER_KINDS.takenOver,
    subject: desktop,
    clear: { connection: intent.connectionID, thread: threadID },
  });

  tx.afterCommit(() => {
    writeHolder(plan.live, intent.connectionID, tx.nowMs);
  });

  if (isSame) {
    return;
  }

  if (isAsked) {
    await tx.append({
      kind: COMPUTER_KINDS.askEnded,
      subject: desktop,
      clear: { how: 'taken-over' },
    });
  }

  await tellThread(threadID, (told) =>
    plan.deliver(tx.wired, told, 'takenOver', {
      key: `taken-over/${taken.eventID}`,
      value: { ownerName: toSentenceStart(plan.ownerName) },

      wake: false,
    }),
  );
}
