import { isUseAllowed } from '@heynixie/kernel';
import type { WriteTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { WAIT_KINDS, WAIT_SUBJECT_TYPE } from '../constants.ts';
import { SUBJECT_LIST } from '../state/thread-schemas.ts';
import type { FireResult, Fired, Firing, ThreadsScope, WaitBreak } from '../types.ts';
import { canWaitFire } from './can-wait-fire.ts';
import type { KnownTriggers, Offer } from './collect-triggers.ts';
import { pickHearings } from './pick-hearings.ts';
import { pickLastingBreak } from './pick-lasting-break.ts';
import { readWaitMatch } from './read-wait-match.ts';
import { toWaitGrant } from './to-wait-grant.ts';
import type { HearTarget, Heard, TriggerDeps, WaitRow } from './types.ts';
import { writeWaitBroken } from './write-wait-broken.ts';
import { writeWaitMended } from './write-wait-mended.ts';
import { writeWaitStopped } from './write-wait-stopped.ts';

export interface FiringRequest {
  // The feature that offers the trigger, which the service knows from the use.
  readonly feature: string;
  readonly name: string;
  readonly firing: Firing;
}

// Delivers a firing, in the firing feature's commit, to the thread of each wait that hears it: news
// from inside the wait's time that it asks for and may use, once for each key, while its cause runs.
// A waiter that is busy hears nothing, so the same key fired again reaches it.
export async function writeFiring(
  tx: WriteTx<ThreadsScope>,
  deps: TriggerDeps,
  request: FiringRequest,
): Promise<FireResult> {
  const on = `${request.feature}.${request.name}`;
  const offer = deps.getKnown().offers.get(on);

  invariant(
    offer !== undefined && offer.type !== null,
    `${request.feature} fires only what it offers, and not ${request.name}`,
  );

  const firing = request.firing;
  const value = z.json().parse(offer.trigger.message.value.parse(firing.message.value));
  const keyDigest = tx.fingerprint(firing.message.key);

  const listeners = await readListeners(tx, deps, { offer, firing, keyDigest });

  // The wake each thread got from this firing, which a later wait on the same thread joins.
  const wakes = new Map<string, number | null>();

  let isBusy = false;

  for (const hearing of pickHearings(listeners, tx.nowMs)) {
    const row = hearing.wait;
    const isLast = firing.isLast?.(row.wait_id) ?? false;

    const said = {
      sender: offer.feature,
      type: offer.type,
      delivery: {
        key: firing.message.key,
        value,
        wakeChain: { kind: 'reset' },

        ...(firing.message.dueAtMs === undefined ? {} : { dueAtMs: firing.message.dueAtMs }),
        wake: hearing.wakeAtMs <= tx.nowMs ? true : { atMs: hearing.wakeAtMs },
      },
    } as const;

    const hearers =
      row.thread_id === null
        ? []
        : await deps.targets?.readHearers?.(tx.wired, { on, inboxID: row.thread_id });

    // The wait's own record keeps what came of the first hearer.
    const [first, ...others] = hearers ?? [];

    const heard = await deps.hear(tx.wired, {
      ...said,
      target:
        first === undefined
          ? getHearTarget(deps.getKnown(), row, {
              whileRunning: offer.trigger.whileRunning,
              dueAtMs: firing.message.dueAtMs ?? null,
              isLast,
            })
          : { kind: 'thread', threadID: first },
    });

    const outcome = pickHeardOutcome(heard, hearing.wakeAtMs, wakes);

    if (outcome === null) {
      isBusy = true;
      continue;
    }

    if (outcome.threadID !== null && outcome.refused === null && !wakes.has(outcome.threadID)) {
      wakes.set(outcome.threadID, outcome.wakeAtMs);
    }

    for (const threadID of others) {
      await deps.hear(tx.wired, { ...said, target: { kind: 'thread', threadID } });
    }

    if (
      outcome.threadID !== null &&
      outcome.refused === null &&
      typeof row.imported_brief_id === 'string'
    ) {
      for (const inboxID of [outcome.threadID, ...others]) {
        await deps.targets?.writeImportedBrief?.(tx.wired, {
          waitID: row.wait_id,
          inboxID,
          briefID: row.imported_brief_id,
        });
      }
    }

    await tx.append({
      kind: WAIT_KINDS.heard,
      subject: { type: WAIT_SUBJECT_TYPE, id: row.wait_id },
      clear: { keyDigest, ...outcome },
    });

    if (outcome.refused !== null) {
      await writeBreakTold(tx, deps, row, 'refused');
    } else if (isLast) {
      await writeLastHeard(tx, deps, row);
    }
  }

  return { kind: isBusy ? 'busy' : 'fired' };
}

interface Listening {
  readonly offer: Offer;
  readonly firing: Firing;
  readonly keyDigest: string;
}

interface Listener extends WaitRow {
  // For pickHearings.
  readonly windowMs: number;
  readonly lastWakeAtMs: number | null;
  readonly lastWakeSetAtMs: number | null;
}

// The waits that hear this firing, oldest first. A wait whose match no longer fits the trigger is
// marked broken on the way, and one whose match fits again is mended.
async function readListeners(
  tx: WriteTx<ThreadsScope>,
  deps: TriggerDeps,
  listening: Listening,
): Promise<Listener[]> {
  const offer = listening.offer;
  const firing = listening.firing;
  const known = deps.getKnown();

  const rows = await tx.db
    .selectFrom('threads_waits')
    .selectAll()
    .where('trigger_name', '=', offer.on)
    .where('is_forgotten', '=', 0)
    .where('since_ms', '<=', firing.atMs)

    // By when the news happened and never by the clock, so a source that looks late still wakes a
    // wait whose end has passed since.
    .where((eb) =>
      eb.or([eb('until_ms', 'is', null), eb('until_ms', '>', firing.fromMs ?? firing.atMs)]),
    )
    .orderBy('since_ms')
    .orderBy('wait_id')
    .execute();

  const listeners: Listener[] = [];

  for (const row of rows) {
    const hasHearer = row.thread_id !== null || known.waiters.has(row.feature);
    const onlyUses = toWaitGrant(row).onlyUses;

    const isAllowed =
      canWaitFire(deps, row) && (firing.uses ?? []).every((used) => isUseAllowed(onlyUses, used));

    if (!hasHearer || !isAllowed) {
      await writeLastMissed(tx, deps, listening, row);

      continue;
    }

    const isListening = await probeListening(tx, row, listening.keyDigest);

    const stored = isListening ? await readWaitMatch(tx, row) : undefined;

    if (stored === undefined) {
      continue;
    }

    const matched = offer.trigger.match.safeParse(stored);

    if (!matched.success) {
      await writeBreakTold(tx, deps, row, 'match');

      continue;
    }

    // A refusal later in this firing checks the mark as this mend leaves it, so it tells the waiter.
    const broken = await writeWaitMended(tx, row);

    if (firing.isMatch(matched.data, row.wait_id)) {
      listeners.push({
        ...row,
        gone_since_ms: null,
        broken,
        windowMs: row.window_ms,
        lastWakeAtMs: row.last_wake_at_ms,
        lastWakeSetAtMs: row.last_wake_set_at_ms,
      });
    }
  }

  return listeners;
}

// Marks a wait that may not hear its last firing now. Its source has nothing more to send, so the
// wait would never fire, though the table may allow its trigger again.
async function writeLastMissed(
  tx: WriteTx<ThreadsScope>,
  deps: TriggerDeps,
  listening: Listening,
  row: WaitRow,
): Promise<void> {
  const firing = listening.firing;

  if (firing.isLast?.(row.wait_id) !== true) {
    return;
  }

  const isListening = await probeListening(tx, row, listening.keyDigest);

  const stored = isListening ? await readWaitMatch(tx, row) : undefined;

  if (stored === undefined) {
    return;
  }

  const matched = listening.offer.trigger.match.safeParse(stored);

  if (matched.success && firing.isMatch(matched.data, row.wait_id)) {
    // Its trigger is offered and its match fits, so a mark for either no longer holds.
    const broken = pickLastingBreak(row.broken);

    await writeBreakTold(tx, deps, { ...row, broken }, 'missed');
  }
}

// Whether the wait still listens for the key: it never heard it, and its cause runs.
async function probeListening(
  tx: WriteTx<ThreadsScope>,
  row: Pick<WaitRow, 'wait_id' | 'cause'>,
  keyDigest: string,
): Promise<boolean> {
  const heard = await tx.db
    .selectFrom('threads_heard')
    .select('wait_id')
    .where('wait_id', '=', row.wait_id)
    .where('key_digest', '=', keyDigest)
    .executeTakeFirst();

  if (heard !== undefined) {
    return false;
  }

  const state = await tx.readCauseState(SUBJECT_LIST.parse(JSON.parse(row.cause)));

  return state.stopped === null;
}

// Marks the wait broken and tells its waiter. A waiter that throws must not take the source's commit
// with it: the wait stays unmarked, so the waiter hears at the next break. Threads has no log to
// record the throw in.
async function writeBreakTold(
  tx: WriteTx<ThreadsScope>,
  deps: TriggerDeps,
  row: WaitRow,
  reason: WaitBreak,
): Promise<void> {
  try {
    await writeWaitBroken(tx, deps, row, reason);
  } catch {
    // The waiter's port rolled back its own writes, and nothing was marked.
  }
}

// Who hears the wait: its thread, or its waiter.
function getHearTarget(
  known: KnownTriggers,
  row: WaitRow,
  facts: Pick<Fired, 'whileRunning' | 'dueAtMs' | 'isLast'>,
): HearTarget {
  if (row.thread_id !== null) {
    return { kind: 'thread', threadID: row.thread_id };
  }

  const waiter = known.waiters.get(row.feature);

  invariant(waiter !== undefined, `${row.feature} waits, so it lists a use of waits`);

  return { kind: 'waiter', waiter, fired: { key: row.key, waitID: row.wait_id, ...facts } };
}

interface HeardOutcome {
  readonly threadID: string | null;
  readonly wakeAtMs: number | null;
  readonly refused: Extract<Heard, { readonly kind: 'refused' }>['refused'] | null;
}

// What the wait's record keeps of a firing, or null for a busy waiter, which heard nothing. The
// thread wakes at the time this wait asked for, or the time an earlier wait of this firing gave it.
function pickHeardOutcome(
  heard: Heard,
  wakeAtMs: number,
  wakes: ReadonlyMap<string, number | null>,
): HeardOutcome | null {
  return match(heard)
    .with({ kind: 'busy' }, () => null)
    .with({ kind: 'skipped' }, () => ({ threadID: null, wakeAtMs: null, refused: null }))
    .with({ kind: 'refused' }, (one) => ({
      threadID: one.threadID,
      wakeAtMs: null,
      refused: one.refused,
    }))
    .with({ kind: 'delivered', delivered: { isRepeat: true } }, (one) => ({
      threadID: one.threadID,
      wakeAtMs: wakes.get(one.threadID) ?? null,
      refused: null,
    }))
    .with({ kind: 'delivered' }, (one) => ({
      threadID: one.threadID,
      wakeAtMs: one.delivered.wakes ? wakeAtMs : null,
      refused: null,
    }))
    .exhaustive();
}

// Stops a wait that heard its last firing, unless its waiter stopped it or set it again as it heard.
async function writeLastHeard(
  tx: WriteTx<ThreadsScope>,
  deps: TriggerDeps,
  heard: WaitRow,
): Promise<void> {
  const row = await tx.db
    .selectFrom('threads_waits')
    .selectAll()
    .where('wait_id', '=', heard.wait_id)
    .executeTakeFirst();

  if (row?.event_id === heard.event_id) {
    await writeWaitStopped(tx, deps, row);
  }
}
