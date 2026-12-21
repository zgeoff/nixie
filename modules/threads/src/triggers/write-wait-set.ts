import type { WriteTx } from '@heynixie/kernel';
import { WAIT_KINDS, WAIT_SUBJECT_TYPE } from '../constants.ts';
import type { NewWait, SetWait, ThreadsScope } from '../types.ts';
import { findTimingRefusal } from './find-timing-refusal.ts';
import { findWhenRefusal } from './find-when-refusal.ts';
import { pickWaitTriggers } from './pick-wait-triggers.ts';
import { readNewGrant } from './read-new-grant.ts';
import { readWaitRow } from './read-wait-row.ts';
import type { TriggerDeps } from './types.ts';
import { writeWaitStopped } from './write-wait-stopped.ts';

// Sets the waiter's wait under its key, or asks for something else under it, after the same checks
// as a check. A wait for another trigger ends the old one, which tells its feature.
export async function writeWaitSet(
  tx: WriteTx<ThreadsScope>,
  deps: TriggerDeps,
  feature: string,
  wait: NewWait,
): Promise<SetWait> {
  const known = deps.getKnown();

  const grant = await readNewGrant(tx, deps.operationsFor, feature, wait);

  const allowed = pickWaitTriggers(grant, deps.operationsFor, (name) => known.offers.has(name));

  const refused =
    findWhenRefusal(wait.when, allowed, known.offers) ?? findTimingRefusal(wait, tx.nowMs);

  if (refused !== null) {
    return refused;
  }

  const row = await readWaitRow(tx, feature, wait.key);

  const isSame = row?.trigger_name === wait.when.on;

  if (row !== null && !isSame) {
    await writeWaitStopped(tx, deps, row);
  }

  const subject =
    row !== null && isSame
      ? ({ type: WAIT_SUBJECT_TYPE, id: row.wait_id } as const)
      : tx.newSubject(WAIT_SUBJECT_TYPE);

  await tx.append({
    kind: WAIT_KINDS.set,
    subject,
    references: (wait.copies ?? []).map((target) => ({ role: 'copies', target })),
    clear: {
      feature,
      key: wait.key,
      on: wait.when.on,
      kind: grant.kind,
      operations: grant.operations === null ? null : [...grant.operations],
      ceiling:
        grant.ceiling === null
          ? null
          : { kind: grant.ceiling.kind, withheld: [...grant.ceiling.withheld] },
      cause: wait.cause.map((one) => ({ type: one.type, id: one.id })),
      sinceMs: tx.nowMs,
      untilMs: wait.untilMs ?? null,
      windowMs: wait.windowMs ?? 0,
    },
    payload: { match: wait.when.match },
  });

  const offering = known.offers.get(wait.when.on)?.offering;
  const onWaitSet = offering?.options.onWaitSet;

  if (offering !== undefined && onWaitSet !== undefined) {
    await offering
      .getBinding()
      .runPort(tx.wired, (own) => onWaitSet(own, { waitID: subject.id, ...wait.when }));
  }

  return { kind: 'set', waitID: subject.id };
}
