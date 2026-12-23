import { isUseAllowed } from '@heynixie/kernel';
import type { WriteTx } from '@heynixie/kernel';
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

  if (offer === undefined || offer.type === null) {
    throw new Error(`${request.feature} fired ${request.name}, which it does not offer`);
  }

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

    const heard = await deps.hear(tx.wired, {
      target: getHearTarget(deps.getKnown(), row, {
        whileRunning: offer.trigger.whileRunning,
        isLast,
      }),
      sender: offer.feature,
      type: offer.type,
      delivery: {
        key: firing.message.key,
        value,
        copies: firing.message.copies,
        ...(firing.message.dueAtMs === undefined ? {} : { dueAtMs: firing.message.dueAtMs }),
        wake: hearing.wakeAtMs <= tx.nowMs ? true : { atMs: hearing.wakeAtMs },
      },
    });

    if (heard.kind === 'busy') {
      isBusy = true;
      continue;
    }

    const wakeAtMs = pickHeardWake(heard, hearing.wakeAtMs, wakes);

    if (heard.kind === 'delivered' && !wakes.has(heard.threadID)) {
      wakes.set(heard.threadID, wakeAtMs);
    }

    await tx.append({
      kind: WAIT_KINDS.heard,
      subject: { type: WAIT_SUBJECT_TYPE, id: row.wait_id },
      clear: {
        keyDigest,
        threadID: heard.kind === 'skipped' ? null : heard.threadID,
        wakeAtMs,
        refused: heard.kind === 'refused' ? heard.refused : null,
      },
    });

    if (heard.kind === 'refused') {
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

    const match = offer.trigger.match.safeParse(stored);

    if (!match.success) {
      await writeBreakTold(tx, deps, row, 'match');

      continue;
    }

    // A refusal later in this firing checks the mark as this mend leaves it, so it tells the waiter.
    const broken = await writeWaitMended(tx, row);

    if (firing.isMatch(match.data, row.wait_id)) {
      listeners.push({
        ...row,
        gone_since_ms: null,
        broken,
        windowMs: row.window_ms,
        lastWakeAtMs: row.last_wake_at_ms,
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

  const match = listening.offer.trigger.match.safeParse(stored);

  if (match.success && firing.isMatch(match.data, row.wait_id)) {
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
  facts: Pick<Fired, 'whileRunning' | 'isLast'>,
): HearTarget {
  if (row.thread_id !== null) {
    return { kind: 'thread', threadID: row.thread_id };
  }

  const waiter = known.waiters.get(row.feature);

  if (waiter === undefined) {
    throw new Error(`${row.feature} waits, and lists no use of waits`);
  }

  return { kind: 'waiter', waiter, fired: { key: row.key, waitID: row.wait_id, ...facts } };
}

// When the thread wakes for the message: the time this wait asked for, or the time an earlier wait
// of this firing gave the same thread, or null when the message wakes nothing.
function pickHeardWake(
  heard: Heard,
  wakeAtMs: number,
  wakes: ReadonlyMap<string, number | null>,
): number | null {
  if (heard.kind !== 'delivered') {
    return null;
  }

  if (heard.delivered.isRepeat === true) {
    return wakes.get(heard.threadID) ?? null;
  }

  return heard.delivered.wakes ? wakeAtMs : null;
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
