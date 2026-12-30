import { isUseAllowed } from '@heynixie/kernel';
import type { WriteTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { WAIT_KINDS, WAIT_SUBJECT_TYPE } from '../constants.ts';
import { SUBJECT_LIST } from '../state/thread-schemas.ts';
import type { Delivered, Firing, ThreadsScope } from '../types.ts';
import { canWaitFire } from './can-wait-fire.ts';
import type { Offer } from './collect-triggers.ts';
import { pickHearings } from './pick-hearings.ts';
import { pickLastingBreak } from './pick-lasting-break.ts';
import { readWaitMatch } from './read-wait-match.ts';
import { toWaitGrant } from './to-wait-grant.ts';
import type { TriggerDeps, WaitRow } from './types.ts';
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
export async function writeFiring(
  tx: WriteTx<ThreadsScope>,
  deps: TriggerDeps,
  request: FiringRequest,
): Promise<void> {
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

    const hearers = await deps.targets?.readHearers?.(tx.wired, { on, inboxID: row.thread_id });

    // The wait's own record keeps what came of the first hearer.
    const [threadID = row.thread_id, ...others] = hearers ?? [];

    const delivered = await deps.deliver(tx.wired, { ...said, threadID });

    const outcome = pickHeardOutcome(delivered, hearing.wakeAtMs, wakes.get(threadID) ?? null);

    if (outcome.refused === null && !wakes.has(threadID)) {
      wakes.set(threadID, outcome.wakeAtMs);
    }

    for (const other of others) {
      await deps.deliver(tx.wired, { ...said, threadID: other });
    }

    if (outcome.refused === null && typeof row.imported_brief_id === 'string') {
      for (const inboxID of [threadID, ...others]) {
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
      clear: { keyDigest, threadID, ...outcome },
    });

    if (outcome.refused !== null) {
      await writeWaitBroken(tx, deps, row, 'refused');
    } else if (isLast) {
      await writeWaitStopped(tx, deps, row);
    }
  }
}

interface Listening {
  readonly offer: Offer;
  readonly firing: Firing;
  readonly keyDigest: string;
}

interface Listener extends WaitRow {
  readonly thread_id: string;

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
    const onlyUses = toWaitGrant(row).onlyUses;

    const isAllowed =
      canWaitFire(deps, row) && (firing.uses ?? []).every((used) => isUseAllowed(onlyUses, used));

    // An older store may hold a feature's own wait, which no thread hears.
    if (row.thread_id === null || !isAllowed) {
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
      await writeWaitBroken(tx, deps, row, 'match');

      continue;
    }

    // A refusal later in this firing checks the mark as this mend leaves it, so it tells the thread.
    const broken = await writeWaitMended(tx, row);

    if (firing.isMatch(matched.data, row.wait_id)) {
      listeners.push({
        ...row,
        thread_id: row.thread_id,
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

    await writeWaitBroken(tx, deps, { ...row, broken }, 'missed');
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

interface HeardOutcome {
  readonly wakeAtMs: number | null;
  readonly refused: Exclude<Delivered, { readonly kind: 'accepted' }>['kind'] | null;
}

// What the wait's record keeps of a firing. The thread wakes at the time this wait asked for, or the
// time an earlier wait of this firing gave it.
function pickHeardOutcome(
  delivered: Delivered,
  wakeAtMs: number,
  givenAtMs: number | null,
): HeardOutcome {
  if (delivered.kind !== 'accepted') {
    return { wakeAtMs: null, refused: delivered.kind };
  }

  if (delivered.isRepeat === true) {
    return { wakeAtMs: givenAtMs, refused: null };
  }

  return { wakeAtMs: delivered.wakes ? wakeAtMs : null, refused: null };
}
