import type { SubjectRef, WriteTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { WAIT_KINDS, WAIT_SUBJECT_TYPE } from '../constants.ts';
import type { Recent, ThreadsScope } from '../types.ts';
import type { Offer } from './collect-triggers.ts';
import { pickWaitChange } from './pick-wait-change.ts';
import { readRecent } from './read-recent.ts';
import { readStandingWait } from './read-standing-wait.ts';
import { readStarterCause } from './read-starter-cause.ts';
import { readWaitMatch } from './read-wait-match.ts';
import { readWaitRefusal } from './read-wait-refusal.ts';
import { toOfferedName } from './to-offered-name.ts';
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

  const change = pickWaitChange({
    standing,
    standingMatch: standing === null ? undefined : await readWaitMatch(tx, standing),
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

  const copies = collectOnce([...draft.copies, ...(await readMatchCopies(tx, offer, draft))]);

  await tx.append({
    kind: WAIT_KINDS.set,
    subject,
    copies,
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

  if (onWaitSet !== undefined && change.tellsSource) {
    await offer.offering
      .getBinding()
      .runPort(tx.wired, (own) => onWaitSet(own, { waitID: subject.id, ...when, copies }));
  }

  return {
    kind: 'set',
    waitID: subject.id,
    isNew: change.waitID === null,
    recent: await readRecent(tx, deps, offer, draft),
  };
}

function collectOnce(subjects: readonly SubjectRef[]): readonly SubjectRef[] {
  const once = new Map(subjects.map((subject) => [`${subject.type}/${subject.id}`, subject]));

  return [...once.values()].map((subject) => ({ type: subject.type, id: subject.id }));
}

// What the match is about, as the feature that offers the trigger finds it.
async function readMatchCopies(
  tx: WriteTx<ThreadsScope>,
  offer: Offer,
  draft: WaitDraft,
): Promise<readonly SubjectRef[]> {
  const options = offer.offering.options;

  if (options.readCopies === undefined) {
    return [];
  }

  const match: unknown = offer.trigger.match.parse(draft.when.match);

  const copies = await options.readCopies(offer.offering.getBinding().enterRead(tx.wired), {
    name: toOfferedName(offer),
    match,
  });

  return copies;
}
