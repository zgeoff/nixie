import { isDeepStrictEqual } from 'node:util';
import type { JsonValue, WriteTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import type { z } from 'zod';
import { WAIT_KINDS, WAIT_SUBJECT_TYPE } from '../constants.ts';
import type { Recent, ThreadsScope } from '../types.ts';
import { pickWaitChange } from './pick-wait-change.ts';
import { readRecent } from './read-recent.ts';
import { readStandingWait } from './read-standing-wait.ts';
import { readStarterCause } from './read-starter-cause.ts';
import { readWaitMatch } from './read-wait-match.ts';
import { readWaitRefusal } from './read-wait-refusal.ts';
import type { Refused, TriggerDeps, WaitDraft } from './types.ts';
import { writeWaitStopped } from './write-wait-stopped.ts';

export type WrittenWait =
  | {
      readonly kind: 'set';
      readonly waitID: string;

      // false when a wait for the same stood already and goes on.
      readonly isNew: boolean;
      readonly recent: readonly Recent[];
    }
  | Refused;

// Sets a wait under its owner's key. One that stands there for the same trigger and thread goes on:
// asked for the same match it keeps its start, and asked for another it hears from now on. A wait for
// another trigger or thread ends the old one.
export async function writeWaitSet(
  tx: WriteTx<ThreadsScope>,
  deps: TriggerDeps,
  draft: WaitDraft,
): Promise<WrittenWait> {
  const refused = await readWaitRefusal(tx, deps, draft);

  if (refused !== null) {
    return refused;
  }

  const when = draft.when;
  const offer = deps.getKnown().offers.get(when.on);

  invariant(offer !== undefined, `${when.on} passed the check of a wait, so a feature offers it`);

  const standing = await readStandingWait(tx, draft);

  const standingMatch = standing === null ? undefined : await readWaitMatch(tx, standing);

  const change = pickWaitChange({
    standing,
    standingMatch,
    draft,
    nowMs: tx.nowMs,
  });

  if (standing !== null && change.endsStanding) {
    await writeWaitStopped(tx, deps, standing);
  }

  // A forget takes the old wait out of sight before the worker can end it. Retire it here
  // so it can't warn the waiter later, even if this new wait has gone by then too.
  if (draft.owner === 'waiter' && standing === null) {
    const forgotten = await tx.db
      .selectFrom('threads_waits')
      .selectAll()
      .where('owner', '=', draft.owner)
      .where('feature', '=', draft.feature)
      .where('key', '=', draft.key)
      .where('is_forgotten', '=', 1)
      .execute();

    for (const row of forgotten) {
      await writeWaitStopped(tx, deps, row);
    }
  }

  const subject =
    change.waitID === null
      ? tx.newSubject(WAIT_SUBJECT_TYPE)
      : ({ type: WAIT_SUBJECT_TYPE, id: change.waitID } as const);

  const cause = await readStarterCause(tx, draft.cause);

  await tx.append({
    kind: WAIT_KINDS.set,
    subject,

    clear: {
      owner: draft.owner,
      feature: draft.feature,
      key: draft.key,
      threadID: draft.threadID,
      on: when.on,
      kind: draft.grant.kind,
      operations: draft.grant.operations === null ? null : [...draft.grant.operations],
      ceiling:
        draft.grant.ceiling === null
          ? null
          : { kind: draft.grant.ceiling.kind, withheld: [...draft.grant.ceiling.withheld] },
      onlyUses: draft.grant.onlyUses.map((limit) => ({ type: limit.type, in: [...limit.in] })),
      cause: cause.map((one) => ({ type: one.type, id: one.id })),
      sinceMs: change.sinceMs,
      untilMs: change.untilMs,
      windowMs: draft.windowMs ?? 0,
    },
    payload: { match: when.match },
  });

  const onWaitSet = offer.offering.options.onWaitSet;

  if (
    onWaitSet !== undefined &&
    change.tellsSource &&
    (change.waitID === null ||
      standing?.broken !== null ||
      standingMatch === undefined ||
      offer.offering.options.readNextAtMs === undefined ||
      !isSameTiming(offer.trigger.match, standingMatch, when.match))
  ) {
    await offer.offering
      .getBinding()
      .runPort(tx.wired, (own) =>
        onWaitSet(own, { waitID: subject.id, ...when, subjects: draft.subjects }),
      );
  }

  return {
    kind: 'set',
    waitID: subject.id,
    isNew: change.waitID === null,
    recent: await readRecent(tx, deps, offer, draft),
  };
}

// A source can give different spellings of a schedule the same meaning. Keep its pending
// time without changing the match the waiter wrote or the window in which it hears a firing.
function isSameTiming(schema: z.ZodType, before: JsonValue, after: JsonValue): boolean {
  const kept = schema.safeParse(before);
  const asked = schema.safeParse(after);

  return kept.success && asked.success && isDeepStrictEqual(kept.data, asked.data);
}
