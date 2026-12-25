import type { NextWake, ReadTx, Worker } from '@heynixie/kernel';
import {
  AWAKE_AFTER_USE_MS,
  COMPUTER_KINDS,
  DESKTOP_SUBJECT_TYPE,
  HAND_BACK_AFTER_MS,
} from '../constants.ts';
import { askHandBack } from '../control/ask-hand-back.ts';
import type { ControlPlan } from '../control/build-take-over.ts';
import { tellThread, toSentenceStart } from '../control/tell-thread.ts';
import type { LiveHolder } from '../control/types.ts';
import { writeHandBack } from '../control/write-hand-back.ts';
import type { HandBackRead } from '../control/write-hand-back.ts';
import { connectWith, openWithLast } from '../session/open-desktop.ts';
import type { Desktop, DesktopPlan } from '../session/open-desktop.ts';
import { startTimeLimit } from '../session/start-time-limit.ts';
import { readControl } from '../state/read-control.ts';
import { readLastUse } from '../state/read-last-use.ts';
import type { LastUse } from '../state/read-last-use.ts';
import { readOpenings } from '../state/read-openings.ts';
import type { ComputerScope, ControlRow } from '../types.ts';

export interface StayAwakePlan extends ControlPlan {
  readonly desktop: DesktopPlan;
  readonly handBackAfterMs: number | undefined;
}

interface Kept {
  desktop: Desktop | null;

  // Where the last use stood when the guest ended, so nixie starts no new one for nobody.
  endedSeq: number;

  // When a round last found somebody holding the desktop, which counts as use of it.
  heldAtMs: number;
}

const ROUND_MS = 60_000;

// Keeps the desktop awake while somebody uses it, and ends its guest in order once nobody does. The
// host puts a sandbox to sleep a minute after the last connection, whatever runs in it.
export function createStayAwake(plan: StayAwakePlan): Worker<ComputerScope> {
  const kept: Kept = { desktop: null, endedSeq: 0, heldAtMs: 0 };

  return {
    name: 'stay-awake',
    everyMs: ROUND_MS,
    runsWhileHeld: true,
    wakesOn: {
      kinds: [
        COMPUTER_KINDS.opened,
        COMPUTER_KINDS.viewed,
        COMPUTER_KINDS.takenOver,
        COMPUTER_KINDS.asked,
      ],
    },
    work: async (context): Promise<NextWake> => {
      await endTakeOver(plan, kept, context);
      await endLapsedAsk(plan, context);
      await tellClosed(plan, context);

      const facts = await context.read(readFacts);

      const untilMs = findAwakeUntilMs(plan, kept, facts, context.atMs);

      await (untilMs === null ? endDesktop(plan, kept) : keepDesktop(plan, kept, facts, context));

      return { nextAtMs: pickNextAtMs(plan, facts, untilMs) };
    },
  };
}

type WorkerContext = Parameters<Worker<ComputerScope>['work']>[0];

// Ends a take-over that nixie's restart cut off, one whose page closed, and one that nobody used for a
// while.
async function endTakeOver(plan: StayAwakePlan, kept: Kept, context: WorkerContext): Promise<void> {
  const control = await context.read(readControl);

  const heldBy = control?.held_by ?? null;

  if (heldBy === null) {
    return;
  }

  kept.heldAtMs = context.atMs;

  const holder = plan.live.holder;

  if (holder?.connectionID !== heldBy) {
    await context.write((tx) => writeHandBack(tx, plan, { how: 'lost', read: null, heldBy }));

    return;
  }

  if (!holder.hasInput || context.atMs < getEndsAtMs(plan, holder)) {
    return;
  }

  const how = holder.closedAtMs === null ? 'idle' : 'closed';

  holder.hasInput = false;

  const watch = plan.live.watches.get(heldBy);

  await watch?.releaseInput();

  const guest = watch?.guest ?? kept.desktop?.guest ?? null;
  const read = guest === null ? null : await readIdle(plan, guest);

  await context.write((tx) => writeHandBack(tx, plan, { how, read, heldBy }));
}

// How long a page of the user has to take over again, once the page that held the desktop closed.
const CLOSED_FOR_MS = 60_000;

function getEndsAtMs(plan: StayAwakePlan, holder: LiveHolder): number {
  return holder.closedAtMs === null
    ? holder.lastInputAtMs + (plan.handBackAfterMs ?? HAND_BACK_AFTER_MS)
    : holder.closedAtMs + CLOSED_FOR_MS;
}

const GUEST_LIMIT_MS = 10_000;

// Leaves the words of the window out, because no rule judged its site here. The assistant reads the
// page for them.
async function readIdle(
  plan: StayAwakePlan,
  guest: Desktop['guest'],
): Promise<HandBackRead | null> {
  using limit = startTimeLimit(plan.desktop.sleep, GUEST_LIMIT_MS);

  try {
    const read = await askHandBack(guest, limit.signal);

    const front = read.front;

    return {
      ...read,
      front: front.kind === 'terminal' ? front : { ...front, title: '' },
      text: '',
    };
  } catch {
    // The computer comes back whatever its guest says.
    return null;
  }
}

async function endLapsedAsk(plan: StayAwakePlan, context: WorkerContext): Promise<void> {
  const control = await context.read(readControl);

  const lapsesAtMs = control?.ask_lapses_at_ms ?? null;

  if (control === null || lapsesAtMs === null || lapsesAtMs > context.atMs) {
    return;
  }

  await context.write(async (tx) => {
    const now = await readControl(tx);

    // Somebody took over, or the assistant asked again, since.
    if (now === null || now.ask_event_id === null || now.ask_event_id !== control.ask_event_id) {
      return;
    }

    const ended = await tx.append({
      kind: COMPUTER_KINDS.askEnded,
      subject: { type: DESKTOP_SUBJECT_TYPE, id: now.desktop_id },
      clear: { how: 'lapsed' },
    });

    const minutes = Math.round((lapsesAtMs - (now.asked_at_ms ?? lapsesAtMs)) / 60_000);

    await tellThread(plan, now.ask_thread, (threadID) =>
      plan.deliver(tx.wired, threadID, 'askLapsed', {
        key: `ask-lapsed/${ended.eventID}`,
        value: { minutes },
        copies: [],
        wake: true,
      }),
    );
  });
}

// How long a page has to open its connection once its operation ran.
const EXPECTED_FOR_MS = 60_000;

// Tells the assistant that nobody watches any more. A page that loads again closes its view for a
// moment only, so this waits for the next round.
async function tellClosed(plan: StayAwakePlan, context: WorkerContext): Promise<void> {
  const live = plan.live;

  const isExpected = [...live.expected.values()].some(
    (expected) => expected.atMs + EXPECTED_FOR_MS > context.atMs,
  );

  if (!live.isToldWatched || live.watches.size > 0 || isExpected) {
    return;
  }

  await context.write((tx) =>
    tellThread(plan, null, (threadID) =>
      plan.deliver(tx.wired, threadID, 'watched', {
        key: `unwatched/${tx.newID()}`,
        value: { ownerName: toSentenceStart(plan.ownerName), isWatched: false },
        copies: [],
        wake: false,
      }),
    ),
  );

  live.isToldWatched = false;
}

interface Facts {
  readonly control: ControlRow | null;
  readonly lastUse: LastUse | null;

  // whether a card waits for the user with an act on what the desktop shows
  readonly hasCard: boolean;
}

async function readFacts(tx: ReadTx<ComputerScope>): Promise<Facts> {
  const control = await readControl(tx);

  const cards =
    control === null
      ? []
      : await tx.readOpenQuestions({
          uses: { type: DESKTOP_SUBJECT_TYPE, id: control.desktop_id },
        });

  return { control, lastUse: await readLastUse(tx), hasCard: cards.length > 0 };
}

// How long the desktop has to stay awake, Infinity while something open needs it, or null when
// nobody does.
function findAwakeUntilMs(
  plan: StayAwakePlan,
  kept: Kept,
  facts: Facts,
  nowMs: number,
): number | null {
  const isNeeded =
    facts.hasCard ||
    plan.live.watches.size > 0 ||
    (facts.control !== null &&
      (facts.control.held_by !== null || facts.control.ask_event_id !== null));

  if (isNeeded) {
    return Infinity;
  }

  const untilMs = Math.max(facts.lastUse?.atMs ?? 0, kept.heldAtMs) + AWAKE_AFTER_USE_MS;

  return untilMs > nowMs ? untilMs : null;
}

async function endDesktop(plan: StayAwakePlan, kept: Kept): Promise<void> {
  const desktop = kept.desktop;

  if (desktop === null) {
    return;
  }

  kept.desktop = null;

  using limit = startTimeLimit(plan.desktop.sleep, GUEST_LIMIT_MS);

  try {
    // Closes the browser in order, so it keeps the sign-ins.
    await desktop.guest.ask({ kind: 'end' }, { signal: limit.signal });
  } catch {
    // The connection ends as the guest does.
  } finally {
    await desktop[Symbol.asyncDispose]();
  }
}

async function keepDesktop(
  plan: StayAwakePlan,
  kept: Kept,
  facts: Facts,
  context: WorkerContext,
): Promise<void> {
  const usedSeq = facts.lastUse?.seq ?? 0;

  if (kept.desktop !== null || usedSeq <= kept.endedSeq) {
    return;
  }

  const openings = await context.read(readOpenings);
  const sandbox = await openWithLast(plan.desktop, openings);

  // Whoever acts next hears why.
  if (sandbox === 'none' || sandbox === null) {
    return;
  }

  const desktop = await connectWith(plan.desktop, sandbox, context);

  kept.desktop = desktop;
  void forgetEnded(kept, desktop, usedSeq);
}

// A guest that ended by itself took its tabs along.
async function forgetEnded(kept: Kept, desktop: Desktop, usedSeq: number): Promise<void> {
  await desktop.guest.ended;

  if (kept.desktop === desktop) {
    kept.desktop = null;
    kept.endedSeq = usedSeq;

    await desktop[Symbol.asyncDispose]();
  }
}

// When something here is due next, or null for nothing before the next round.
function pickNextAtMs(plan: StayAwakePlan, facts: Facts, untilMs: number | null): number | null {
  const holder = plan.live.holder;

  const times = [
    facts.control?.ask_lapses_at_ms ?? Infinity,
    holder === null ? Infinity : getEndsAtMs(plan, holder),
    untilMs ?? Infinity,
  ];

  const nextAtMs = Math.min(...times);

  return Number.isFinite(nextAtMs) ? nextAtMs : null;
}
