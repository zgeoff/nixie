import type { SubjectRef, WriteTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { WAIT_KINDS, WAIT_SUBJECT_TYPE } from '../constants.ts';
import type { Recent, ThreadsScope } from '../types.ts';
import type { Offer } from './collect-triggers.ts';
import { formatSortedJSON } from './format-sorted-json.ts';
import { readRecent } from './read-recent.ts';
import { readStandingWait } from './read-standing-wait.ts';
import { readWaitMatch } from './read-wait-match.ts';
import { readWaitRefusal } from './read-wait-refusal.ts';
import { toOfferedName } from './to-offered-name.ts';
import type { Refused, TriggerDeps, WaitDraft, WaitRow } from './types.ts';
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

  const goesOn =
    standing !== null && standing.trigger_name === when.on && standing.thread_id === draft.threadID;

  if (standing !== null && !goesOn) {
    await writeWaitStopped(tx, deps, standing);
  }

  const row = goesOn ? standing : null;

  const isSameMatch = await probeSameMatch(tx, row, draft);

  const subject =
    row === null
      ? tx.newSubject(WAIT_SUBJECT_TYPE)
      : ({ type: WAIT_SUBJECT_TYPE, id: row.wait_id } as const);

  const copies = [...draft.copies, ...(await readMatchCopies(tx, offer, draft))];

  await tx.append({
    kind: WAIT_KINDS.set,
    subject,
    references: collectOnce(copies).map((target) => ({ role: 'copies', target })),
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
      cause: draft.cause.map((one) => ({ type: one.type, id: one.id })),
      sinceMs: row !== null && isSameMatch ? row.since_ms : tx.nowMs,
      untilMs: draft.untilMs ?? pickKeptEnd(row, draft, isSameMatch),
      windowMs: draft.windowMs ?? 0,
    },
    payload: { match: when.match },
  });

  const onWaitSet = offer.offering.options.onWaitSet;

  // A wait that broke may have lost what its source kept for it.
  if (onWaitSet !== undefined && (!isSameMatch || row?.broken !== null)) {
    await offer.offering
      .getBinding()
      .runPort(tx.wired, (own) => onWaitSet(own, { waitID: subject.id, ...when }));
  }

  return {
    kind: 'set',
    waitID: subject.id,
    isNew: row === null,
    recent: await readRecent(tx, deps, offer, draft),
  };
}

async function probeSameMatch(
  tx: WriteTx<ThreadsScope>,
  row: WaitRow | null,
  draft: WaitDraft,
): Promise<boolean> {
  const kept = row === null ? undefined : await readWaitMatch(tx, row);

  return kept !== undefined && formatSortedJSON(kept) === formatSortedJSON(draft.when.match);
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

function collectOnce(subjects: readonly SubjectRef[]): readonly SubjectRef[] {
  const once = new Map(subjects.map((subject) => [`${subject.type}/${subject.id}`, subject]));

  return [...once.values()].map((subject) => ({ type: subject.type, id: subject.id }));
}

// The end that the asker's feature gave the wait, which asking for the same again leaves as it is.
function pickKeptEnd(row: WaitRow | null, draft: WaitDraft, isSameMatch: boolean): number | null {
  return row !== null && isSameMatch && draft.owner === 'asker' ? row.until_ms : null;
}
