import type { ActionResult, NextWake, ReadTx, WorkerContext, WriteTx } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { KEYS_SUBJECT_TYPE, NOTICE_SUBJECT_TYPE } from '../constants.ts';
import { pickPlan } from '../decide/pick-plan.ts';
import type { Plan } from '../decide/pick-plan.ts';
import { readHoldFacts } from '../decide/read-hold-facts.ts';
import { readSources } from '../decide/read-sources.ts';
import { writePushEnd } from '../push/write-push-end.ts';
import { notificationsSettings } from '../settings/notifications-settings.ts';
import { readKeys } from '../state/read-keys.ts';
import { readTellState } from '../state/read-tell-state.ts';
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
      await runAskedPushes(options, context);

      const looked = await context.read((tx) => readPlan(tx, options, memory.firstDueAtMs));

      if (looked.plan.kind !== 'notify') {
        memory.firstDueAtMs = looked.plan.kind === 'wait' ? looked.plan.firstDueAtMs : null;

        return { nextAtMs: pickEarliest([looked.nextAtMs, pickPlanTime(looked.plan)]) };
      }

      // Decided again in the write, because something may have changed since the look.
      const decided = await context.write(async (tx) => {
        const again = await readPlan(tx, options, memory.firstDueAtMs);

        if (again.plan.kind === 'notify') {
          await writeNotice(tx, again.plan);
        }

        return again;
      });

      if (decided.plan.kind === 'nothing-due' || pickPlanTime(decided.plan) === null) {
        memory.firstDueAtMs = null;
      }

      await runAskedPushes(options, context);

      return { nextAtMs: pickEarliest([decided.nextAtMs, pickPlanTime(decided.plan)]) };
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
// this also goes on with what a crash left.
async function runAskedPushes(
  options: NotificationsOptions,
  context: WorkerContext<NotificationsScope>,
): Promise<void> {
  const asked = await context.read((tx) =>
    tx.db
      .selectFrom('notifications_pushes')
      .selectAll()
      .where('state', '=', 'asked')
      .orderBy('notice_seq')
      .orderBy('browser_id')
      .execute(),
  );

  for (const push of asked) {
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
          shownCount: null,
        }),
      );
    }
  }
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

  // When a source's answer changes with no event, or null.
  readonly nextAtMs: number | null;
}

async function readPlan(
  tx: ReadTx<NotificationsScope>,
  options: NotificationsOptions,
  firstDueAtMs: number | null,
): Promise<PlanRead> {
  const state = await readTellState(tx);

  if (state.browsers.length === 0) {
    return { plan: { kind: 'nothing-due' }, nextAtMs: null };
  }

  const read = await readSources(tx.wired, options.sources);
  const settings = await notificationsSettings.read(tx);
  const hold = await readHoldFacts(tx, options);

  return {
    plan: pickPlan({
      ...hold,
      ...state,
      items: read.items,
      firstDueAtMs,
      batchMs: settings.values.batchSeconds * 1000,
    }),
    nextAtMs: read.nextAtMs,
  };
}

function pickEarliest(times: readonly (number | null)[]): number | null {
  const known = times.filter((time) => time !== null);

  return known.length === 0 ? null : Math.min(...known);
}

function pickPlanTime(plan: Plan): number | null {
  return match(plan)
    .with({ kind: 'nothing-due' }, () => null)
    .with({ kind: 'wait' }, (wait) => wait.untilMs)
    .with({ kind: 'notify' }, (notify) => notify.heldUntilMs)
    .exhaustive();
}

async function writeNotice(
  tx: WriteTx<NotificationsScope>,
  plan: Extract<Plan, { kind: 'notify' }>,
): Promise<void> {
  await tx.append({
    kind: 'notifications.decided',
    subject: tx.newSubject(NOTICE_SUBJECT_TYPE),
    clear: {
      ...plan.notice,
      covers: toStoredCovers(plan.notice.covers),
      browserIDs: [...plan.notice.browserIDs],
    },
  });
}
