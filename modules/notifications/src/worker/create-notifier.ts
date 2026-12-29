import type { ActionResult, NextWake, ReadTx, WorkerContext, WriteTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { KEYS_SUBJECT_TYPE, NOTICE_SUBJECT_TYPE } from '../constants.ts';
import { pickPlan } from '../decide/pick-plan.ts';
import type { Plan } from '../decide/pick-plan.ts';
import { pickQuietHeld } from '../decide/pick-quiet-held.ts';
import { readHoldFacts } from '../decide/read-hold-facts.ts';
import { readSources } from '../decide/read-sources.ts';
import { writePushEnd } from '../push/write-push-end.ts';
import { readQuietEndMs } from '../settings/read-quiet-end-ms.ts';
import { readKeys } from '../state/read-keys.ts';
import { readTellState } from '../state/read-tell-state.ts';
import type { TellState } from '../state/read-tell-state.ts';
import { toStoredCovers } from '../state/to-stored-covers.ts';
import type {
  NotificationsKit,
  NotificationsOptions,
  NotificationsScope,
  PushRow,
} from '../types.ts';

// The one decision of when to tell your browsers. Each round compares what waits with what the last
// notice told, and both are in the store, so a restart loses nothing but the wait for more.
export function createNotifier(kit: NotificationsKit, options: NotificationsOptions) {
  // When a round first found something due, or null when none has since the last notice.
  const memory: { firstDueAtMs: number | null } = { firstDueAtMs: null };

  return {
    runRound: async (context: WorkerContext<NotificationsScope>): Promise<NextWake> => {
      await writeMissingKeys(kit, context);

      const heldUntilMs = await runAskedPushes(options, context);
      const looked = await context.read((tx) => readPlan(tx, options, memory.firstDueAtMs));

      // Decided again in the write, because something may have changed since the look.
      const decided = isWritten(looked.plan)
        ? await context.write(async (tx) => {
            const again = await readPlan(tx, options, memory.firstDueAtMs);

            await writePlan(tx, again);

            return again;
          })
        : looked;

      memory.firstDueAtMs = decided.plan.kind === 'wait' ? decided.plan.firstDueAtMs : null;

      if (decided.plan.kind === 'notify') {
        await runAskedPushes(options, context);
      }

      return {
        nextAtMs: pickEarliest([decided.nextAtMs, pickPlanTime(decided), heldUntilMs]),
      };
    },
  };
}

async function writeMissingKeys(
  kit: NotificationsKit,
  context: WorkerContext<NotificationsScope>,
): Promise<void> {
  const keys = await context.read(readKeys);

  if (keys !== null) {
    return;
  }

  await context.write(async (tx) => {
    const made = await kit.uses.pushKeys.put(tx, { make: 'key-pair', label: 'web push' });

    if (made.publicKey === null) {
      throw new Error('a new key pair has a public key');
    }

    await tx.append({
      kind: 'notifications.keys-made',
      subject: tx.newSubject(KEYS_SUBJECT_TYPE),
      clear: { keyRef: made.ref, publicKey: made.publicKey },
    });
  });
}

// Acts each push with no outcome yet. The key makes a push that was acted before answer as it did, so
// this also goes on with what a crash left. A message that quiet hours hold isn't acted, so it stays
// asked, and this returns when they end.
async function runAskedPushes(
  options: NotificationsOptions,
  context: WorkerContext<NotificationsScope>,
): Promise<number | null> {
  const held = await context.read(async (tx) => {
    const asked = await tx.db
      .selectFrom('notifications_pushes as push')
      .innerJoin('notifications_notices as notice', 'notice.notice_id', 'push.notice_id')
      .selectAll('push')
      .select(['notice.kind', 'notice.is_urgent'])
      .where('push.state', '=', 'asked')
      .orderBy('push.notice_seq')
      .orderBy('push.browser_id')
      .execute();

    const quietEndMs = await readQuietEndMs(tx, options);

    return pickQuietHeld(asked, quietEndMs);
  });

  for (const push of held.due) {
    const result = await context.act(
      'notifications.push',
      { noticeID: push.notice_id, browserID: push.browser_id },
      { once: buildPushKey(push) },
    );

    if (!isUnderWay(result)) {
      await context.write((tx) =>
        writePushEnd(tx, options, {
          noticeID: push.notice_id,
          browserID: push.browser_id,
          outcome: 'refused',
          toldCount: null,
        }),
      );
    }
  }

  return held.untilMs;
}

function buildPushKey(push: PushRow): string {
  return `${push.notice_id} ${push.browser_id}`;
}

// Whether the push has still to go or to end. A send records its own end, and one that nixie's stop
// cut short goes at the next start.
function isUnderWay(result: ActionResult): boolean {
  return match(result.kind)
    .with('sending', 'asked', 'stopped', 'unreachable', () => true)
    .with(
      'done',
      'sent',
      'refused',
      'denied',
      'rejected',
      'withdrawn',
      'expired',
      'invalid',
      'revoked',
      'failed',
      'diverged',
      () => false,
    )
    .exhaustive();
}

interface PlanRead {
  readonly plan: Plan;
  readonly state: TellState;
  readonly nowMs: number;

  // When a source's answer changes with no event, or null.
  readonly nextAtMs: number | null;
}

async function readPlan(
  tx: ReadTx<NotificationsScope>,
  options: NotificationsOptions,
  firstDueAtMs: number | null,
): Promise<PlanRead> {
  const state = await readTellState(tx);

  if (state.browserIDs.length === 0) {
    return { plan: { kind: 'nothing-due' }, state, nowMs: tx.nowMs, nextAtMs: null };
  }

  const read = await readSources(tx.wired, options.sources);
  const hold = await readHoldFacts(tx, options);

  return {
    plan: pickPlan({
      ...hold,
      ...state,
      items: read.items,
      firstDueAtMs,
      batchMs: options.batchSeconds * 1000,
    }),
    state,
    nowMs: tx.nowMs,
    nextAtMs: read.nextAtMs,
  };
}

function isWritten(plan: Plan): boolean {
  return match(plan)
    .with({ kind: 'nothing-due' }, () => false)
    .with({ kind: 'wait' }, (wait) => wait.startsHold)
    .with({ kind: 'drop-held' }, { kind: 'notify' }, () => true)
    .exhaustive();
}

async function writePlan(tx: WriteTx<NotificationsScope>, read: PlanRead): Promise<void> {
  await match(read.plan)
    .with({ kind: 'nothing-due' }, () => {})
    .with({ kind: 'wait' }, async (wait) => {
      if (wait.startsHold) {
        await writeHeld(tx, read.state, tx.nowMs);
      }
    })
    .with({ kind: 'drop-held' }, () => writeHeld(tx, read.state, null))
    .with({ kind: 'notify' }, async (notify) => {
      await tx.append({
        kind: 'notifications.decided',
        subject: tx.newSubject(NOTICE_SUBJECT_TYPE),
        clear: {
          ...notify.notice,
          covers: toStoredCovers(notify.notice.covers),
          browserIDs: [...read.state.browserIDs],
        },
      });
    })
    .exhaustive();
}

// Says since when an alert is held, on the last notice, so the next one ends it. null: it has nothing
// left to tell of.
async function writeHeld(
  tx: WriteTx<NotificationsScope>,
  state: TellState,
  sinceMs: number | null,
): Promise<void> {
  invariant(state.noticeID !== null, 'the first browser that is on brings a notice');

  await tx.append({
    kind: 'notifications.held',
    subject: { type: NOTICE_SUBJECT_TYPE, id: state.noticeID },
    clear: { sinceMs },
  });
}

function pickEarliest(times: readonly (number | null)[]): number | null {
  const known = times.filter((time) => time !== null);

  return known.length === 0 ? null : Math.min(...known);
}

// A round that drops a held alert looks again at once, because your browsers may still show a count.
function pickPlanTime(read: PlanRead): number | null {
  return match(read.plan)
    .with({ kind: 'nothing-due' }, { kind: 'notify' }, () => null)
    .with({ kind: 'drop-held' }, () => read.nowMs)
    .with({ kind: 'wait' }, (wait) => wait.untilMs)
    .exhaustive();
}
