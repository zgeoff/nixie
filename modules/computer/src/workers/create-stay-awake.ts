import type { NextWake, ReadTx, Worker } from '@heynixie/kernel';
import { AWAKE_AFTER_USE_MS, COMPUTER_KINDS, DESKTOP_SUBJECT_TYPE } from '../constants.ts';
import { askHandBack } from '../control/ask-hand-back.ts';
import { tellThread } from '../control/tell-thread.ts';
import type { LiveHolder } from '../control/types.ts';
import { writeHandBack } from '../control/write-hand-back.ts';
import type { HandBackPlan, HandBackRead } from '../control/write-hand-back.ts';
import { connectWith, openWithLast } from '../session/open-desktop.ts';
import type { Desktop, DesktopPlan } from '../session/open-desktop.ts';
import { startTimeLimit } from '../session/start-time-limit.ts';
import { readControl } from '../state/read-control.ts';
import { readLastUse } from '../state/read-last-use.ts';
import type { LastUse } from '../state/read-last-use.ts';
import { readOpenings } from '../state/read-openings.ts';
import type { ComputerScope, ControlRow } from '../types.ts';

export interface StayAwakePlan extends HandBackPlan {
  readonly desktop: DesktopPlan;
  readonly handBackAfterMs: number;
}

interface Kept {
  desktop: Desktop | null;

  // Where the last use stood when nixie started, the guest ended or its opening was forgotten. No use
  // up to there keeps the desktop awake.
  endedSeq: number;

  // Of the last use, as a round last read it, or 0.
  usedSeq: number;

  // Of the newest opening, as a round last read it, or 0.
  openingSeq: number;

  // When a round last found somebody holding the desktop, which counts as use of it.
  heldAtMs: number;
}

const NEVER = -Infinity;
const ROUND_MS = 60_000;

// Keeps the desktop awake while somebody uses it, and ends its guest in order once nobody does. The
// host puts a sandbox to sleep a minute after the last connection, whatever runs in it.
export function createStayAwake(plan: StayAwakePlan): Worker<ComputerScope> {
  const kept: Kept = {
    desktop: null,
    endedSeq: 0,
    usedSeq: 0,
    openingSeq: 0,
    heldAtMs: NEVER,
  };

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
      forgets: true,
    },
    work: async (context): Promise<NextWake> => {
      await endTakeOver(plan, kept, context);
      await endLapsedAsk(plan, context);

      const pending = plan.live.pendingConnection;

      const facts = await context.read((tx) => readFacts(tx, plan.desktop));

      noteUse(plan, kept, facts);
      noteOpening(kept, facts);

      const untilMs = findAwakeUntilMs(plan, kept, facts, context.atMs);

      await (untilMs === null ? endDesktop(plan, kept) : keepDesktop(plan, kept, context, facts));

      if (
        pending !== null &&
        (kept.desktop !== null || (!facts.hasPendingPage && plan.desktop.acts.open === 0))
      ) {
        plan.live.pendingConnection = null;

        await pending[Symbol.asyncDispose]();
      }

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
  const read = guest === null ? null : await readLeft(plan, guest);

  await context.write((tx) => writeHandBack(tx, plan, { how, read, heldBy }));
}

// How long a page of the user has to take over again, once the page that held the desktop closed.
const CLOSED_FOR_MS = 60_000;

function getEndsAtMs(plan: StayAwakePlan, holder: LiveHolder): number {
  return holder.closedAtMs === null
    ? holder.lastInputAtMs + plan.handBackAfterMs
    : holder.closedAtMs + CLOSED_FOR_MS;
}

const GUEST_LIMIT_MS = 10_000;

async function readLeft(
  plan: StayAwakePlan,
  guest: Desktop['guest'],
): Promise<HandBackRead | null> {
  using limit = startTimeLimit(plan.desktop.sleep, GUEST_LIMIT_MS);

  try {
    const read = await askHandBack(guest, limit.signal);

    // Nobody handed this page back, so its words stay out, whatever its site.
    const isBrowser =
      read.front.kind === 'browser' ||
      (read.front.kind === 'other' && read.front.isBrowser === true);

    return isBrowser ? { ...read, text: '' } : read;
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

interface Facts {
  readonly control: ControlRow | null;
  readonly lastUse: LastUse | null;

  // of the newest opening, or 0
  readonly openingSeq: number;

  // whether a card waits for the user with an act on what the desktop shows
  readonly hasCard: boolean;
  readonly hasPendingPage: boolean;
}

async function readFacts(tx: ReadTx<ComputerScope>, desktop: DesktopPlan): Promise<Facts> {
  const control = await readControl(tx);

  const cards =
    control === null
      ? []
      : await tx.readOpenQuestions({
          uses: { type: DESKTOP_SUBJECT_TYPE, id: control.desktop_id },
        });

  const opening = await tx.db
    .selectFrom('computer_openings')
    .select('seq')
    .orderBy('seq', 'desc')
    .limit(1)
    .executeTakeFirst();

  const lastUse = await readLastUse(tx);

  // Forgetting an action can erase its intent, so the kernel skips its record.
  const id = desktop.acts.pendingPageActionID;
  const isErased = id === null ? false : await tx.readIsErased({ type: 'kernel.action', id });

  if (isErased && desktop.acts.pendingPageActionID === id) {
    desktop.acts.pendingPageActionID = null;
  }

  return {
    hasPendingPage: desktop.acts.pendingPageActionID !== null,
    control,
    lastUse,
    openingSeq: opening?.seq ?? 0,
    hasCard: cards.length > 0,
  };
}

function noteUse(plan: StayAwakePlan, kept: Kept, facts: Facts): void {
  kept.usedSeq = facts.lastUse?.seq ?? 0;

  const acts = plan.desktop.acts;

  // No act has begun since nixie started, so the last use is from before that.
  if (acts.open === 0 && acts.lastEndedAtMs === NEVER) {
    kept.endedSeq = kept.usedSeq;
  }
}

// Forgetting the conversation behind the newest opening lets the desktop go, so that conversation's
// pages don't stay open.
function noteOpening(kept: Kept, facts: Facts): void {
  if (facts.openingSeq < kept.openingSeq) {
    kept.endedSeq = kept.usedSeq;
    kept.heldAtMs = NEVER;
  }

  kept.openingSeq = facts.openingSeq;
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
    facts.hasPendingPage ||
    plan.desktop.acts.pendingPageActionID !== null ||
    plan.desktop.acts.open > 0 ||
    plan.live.opening.size > 0 ||
    plan.live.watches.size > 0 ||
    (facts.control !== null &&
      (facts.control.held_by !== null || facts.control.ask_event_id !== null));

  if (isNeeded) {
    return Infinity;
  }

  const lastUse = facts.lastUse;
  const usedAtMs = lastUse !== null && lastUse.seq > kept.endedSeq ? lastUse.atMs : NEVER;
  const untilMs = Math.max(usedAtMs, kept.heldAtMs) + AWAKE_AFTER_USE_MS;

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
  context: WorkerContext,
  facts: Facts,
): Promise<void> {
  // An open live view runs a guest already, so joining it starts none.
  const isRunning =
    facts.hasPendingPage || kept.usedSeq > kept.endedSeq || plan.live.watches.size > 0;

  if (kept.desktop !== null || !isRunning) {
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
  void forgetEnded(kept, desktop);
}

// A guest that ended by itself took its tabs along.
async function forgetEnded(kept: Kept, desktop: Desktop): Promise<void> {
  await desktop.guest.ended;

  if (kept.desktop === desktop) {
    kept.desktop = null;
    kept.endedSeq = kept.usedSeq;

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
