import type { ActionResult, WriteTx } from '@heynixie/kernel';
import { THREAD_KINDS, THREAD_SUBJECT_TYPE } from '../constants.ts';
import type { OverLimit, ThreadsScope } from '../types.ts';
import type { RunLimit } from './collect-run-limits.ts';
import { isPlaceKept } from './is-place-kept.ts';

export interface Counting {
  readonly threadID: string;
  readonly operation: string;

  // The key as the kernel has it, which names the thread too.
  readonly once: string;
  readonly limits: readonly RunLimit[];
}

// Takes the action's place in each limit before it begins, in one transaction, so two steps that act at
// once can't both take the last one. A key that has its place takes no other. hasBegun: an action
// began under the key before, and gave its place back, so it takes none either.
export async function writeActionCounted(
  tx: WriteTx<ThreadsScope>,
  counting: Counting,
  hasBegun: boolean,
): Promise<OverLimit | null> {
  const operation = counting.operation;
  const keyDigest = tx.fingerprint(counting.once);
  const uncounted: RunLimit[] = [];

  for (const limit of counting.limits) {
    const places = await readPlaces(tx, limit, operation);

    if (places.some((place) => place.key_digest === keyDigest)) {
      continue;
    }

    if (hasBegun) {
      return null;
    }

    if (places.length >= limit.max) {
      return { kind: 'over-limit', operation, max: limit.max };
    }

    uncounted.push(limit);
  }

  if (uncounted.length > 0) {
    await tx.append({
      kind: THREAD_KINDS.actionCounted,
      subject: { type: THREAD_SUBJECT_TYPE, id: counting.threadID },
      clear: { runs: uncounted.map((limit) => toRun(limit)), operation, keyDigest },
    });
  }

  return null;
}

export interface Settling {
  readonly result: ActionResult;

  // The action began before this call of act, such as in a step that a crash cut.
  readonly hasBegun: boolean;
}

// Keeps the action's place or gives it back, the first time a step has its result. A failure keeps the
// place when the step moved on before it came, or a crash cut the action, since part of it may have run.
export async function writeActionSettled(
  tx: WriteTx<ThreadsScope>,
  counting: Counting,
  settling: Settling,
): Promise<void> {
  const result = settling.result;
  const operation = counting.operation;
  const keyDigest = tx.fingerprint(counting.once);
  const taken: RunLimit[] = [];

  for (const limit of counting.limits) {
    const places = await readPlaces(tx, limit, operation);

    if (places.some((place) => place.key_digest === keyDigest && place.state === 'taken')) {
      taken.push(limit);
    }
  }

  if (taken.length === 0) {
    return;
  }

  const isLate = await readIsLate(tx, result);

  const isCut = settling.hasBegun && result.kind === 'failed';
  const isKept = isLate || isCut || isPlaceKept(result);

  await tx.append({
    kind: THREAD_KINDS.actionSettled,
    subject: { type: THREAD_SUBJECT_TYPE, id: counting.threadID },
    clear: { runs: taken.map((limit) => toRun(limit)), operation, keyDigest, isKept },
  });
}

function readPlaces(tx: WriteTx<ThreadsScope>, limit: RunLimit, operation: string) {
  return tx.db
    .selectFrom('threads_counted')
    .select(['key_digest', 'state'])
    .where('run_type', '=', limit.run.type)
    .where('run_id', '=', limit.run.id)
    .where('operation', '=', operation)
    .execute();
}

// Whether the kernel told of the result later, which it does only for an action that waited.
async function readIsLate(tx: WriteTx<ThreadsScope>, result: ActionResult): Promise<boolean> {
  if (!('actionID' in result)) {
    return false;
  }

  const late = await tx.db
    .selectFrom('threads_messages')
    .select('message_id')
    .where('action_id', '=', result.actionID)
    .executeTakeFirst();

  return late !== undefined;
}

function toRun(limit: RunLimit) {
  return { type: limit.run.type, id: limit.run.id };
}
