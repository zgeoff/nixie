import type { ReadTx, SubjectRef, WriteTx } from '@heynixie/kernel';
import { z } from 'zod';
import { THREAD_SUBJECT_TYPE, WAIT_KINDS, WAIT_SUBJECT_TYPE } from '../constants.ts';
import { readThreadRow } from '../state/read-thread-row.ts';
import type { ThreadsScope, ThreadsTables } from '../types.ts';
import { pickWakes } from '../wakes/pick-wakes.ts';
import type { FittingRule } from '../wakes/pick-wakes.ts';
import { isOffering, isWaiting, offersKey, waitsKey } from './offers-key.ts';
import type {
  AnyTrigger,
  Firing,
  HeardFiring,
  NewWait,
  SetWait,
  TriggerListing,
  Wait,
  WaitView,
} from './types.ts';

// Whether a kind of caller may wait for a trigger, by the trigger's full name.
export type MayWait = (kind: string, on: string) => boolean;

type WaitRow = ThreadsTables['threads_waits'];

type Refused = Extract<SetWait, { readonly kind: 'refused' }>;

interface Offer {
  readonly trigger: AnyTrigger;
  readonly feature: string;
}

// What the two uses do, over the features that the service started with.
export function createTriggerParts(mayWait: MayWait) {
  const known: { uses: readonly { readonly feature: string; readonly use: object }[] } = {
    uses: [],
  };

  // Read afresh each time, since what a feature brings comes and goes.
  const listOffers = (): ReadonlyMap<string, Offer> => {
    const offers = new Map<string, Offer>();

    for (const entry of known.uses) {
      const feature = entry.feature;
      const use = entry.use;

      if (isOffering(use)) {
        for (const [name, trigger] of Object.entries(use[offersKey].options.offers)) {
          offers.set(`${feature}.${name}`, { trigger, feature });
        }
      }
    }

    for (const entry of known.uses) {
      const feature = entry.feature;
      const use = entry.use;
      const brought = isOffering(use) ? use[offersKey].options.brings?.() : undefined;

      // One that takes a name nixie has already is left out, as a brought tool is.
      for (const [on, trigger] of Object.entries(brought ?? {})) {
        if (!offers.has(on)) {
          offers.set(on, { trigger, feature });
        }
      }
    }

    return offers;
  };

  const findOffering = (feature: string) => {
    for (const entry of known.uses) {
      if (entry.feature === feature && isOffering(entry.use)) {
        return entry.use[offersKey];
      }
    }

    return null;
  };

  const findWaiting = (feature: string) => {
    for (const entry of known.uses) {
      if (entry.feature === feature && isWaiting(entry.use)) {
        return entry.use[waitsKey];
      }
    }

    return null;
  };

  const list = (kind: string): readonly TriggerListing[] =>
    [...listOffers()]
      .filter(([on]) => mayWait(kind, on))
      .map(([on, offer]) => ({
        on,
        description: offer.trigger.description,
        match: z.toJSONSchema(offer.trigger.match, { io: 'input' }),
      }));

  const checkWhen = (kind: string, when: NewWait['when']): Refused | null => {
    const offer = mayWait(kind, when.on) ? listOffers().get(when.on) : undefined;

    if (offer === undefined) {
      const names = list(kind).map((listing) => listing.on);

      return {
        kind: 'refused',
        path: 'on',
        reason:
          names.length === 0
            ? 'there is nothing to wait for'
            : `${when.on} is nothing you can wait for. Wait for one of ${names.join(', ')}`,
      };
    }

    const parsed = offer.trigger.match.safeParse(when.match);

    return parsed.success
      ? null
      : {
          kind: 'refused',
          path: 'match',
          reason: `${when.on} can't match that: ${parsed.error.issues.map((issue) => [issue.path.join('.'), issue.message].filter(Boolean).join(' ')).join('; ')}. It takes ${JSON.stringify(list(kind).find((listing) => listing.on === when.on)?.match)}`,
        };
  };

  // Tells the feature that offers the trigger. One that has gone hears nothing, and reads the waits
  // once it is back.
  const tell = async (
    tx: WriteTx<ThreadsScope>,
    what: 'waiting' | 'stopped',
    wait: Wait,
  ): Promise<void> => {
    const offer = listOffers().get(wait.on);
    const offering = offer === undefined ? null : findOffering(offer.feature);
    const hook = offering?.options[what];

    if (offering !== null && offering !== undefined && hook !== undefined) {
      await offering.readBinding().runPort(tx.wired, (own) => hook(own, wait));
    }
  };

  const stopWait = async (tx: WriteTx<ThreadsScope>, row: WaitRow): Promise<void> => {
    const wait = await openWait(tx, row);

    await writeEnded(tx, row.wait_id);

    if (wait !== null) {
      await tell(tx, 'stopped', wait);
    }
  };

  return {
    list,
    setUses: (uses: typeof known.uses) => {
      known.uses = uses;
    },

    checkWait: async (tx: ReadTx<ThreadsScope>, wait: NewWait): Promise<Refused | null> => {
      const callerKind = await readCallerKind(tx, wait.cause);

      return checkWhen(callerKind, wait.when);
    },

    setWait: async (
      tx: WriteTx<ThreadsScope>,
      feature: string,
      wait: NewWait,
    ): Promise<SetWait> => {
      const callerKind = await readCallerKind(tx, wait.cause);

      const refused = checkWhen(callerKind, wait.when);

      if (refused !== null) {
        return refused;
      }

      const row = await readWaitRow(tx, feature, wait.key);

      const isSame = row?.trigger_name === wait.when.on;

      if (row !== undefined && !isSame) {
        await stopWait(tx, row);
      }

      const subject =
        row !== undefined && isSame
          ? ({ type: WAIT_SUBJECT_TYPE, id: row.wait_id } as const)
          : tx.newSubject(WAIT_SUBJECT_TYPE);

      await tx.append({
        kind: WAIT_KINDS.set,
        subject,
        clear: {
          feature,
          key: wait.key,
          on: wait.when.on,
          callerKind,
          sinceMs: tx.nowMs,
          untilMs: wait.untilMs ?? null,
          windowMs: wait.windowMs ?? 0,
        },
        payload: { match: wait.when.match },
      });

      await tell(tx, 'waiting', { waitID: subject.id, ...wait.when });

      return { kind: 'set', waitID: subject.id };
    },

    stopWait: async (tx: WriteTx<ThreadsScope>, feature: string, key: string): Promise<void> => {
      const row = await readWaitRow(tx, feature, key);

      if (row !== undefined) {
        await stopWait(tx, row);
      }
    },

    readWait: async (
      tx: ReadTx<ThreadsScope>,
      feature: string,
      key: string,
    ): Promise<WaitView | null> => {
      const row = await readWaitRow(tx, feature, key);

      const wait = row === undefined ? null : await openWait(tx, row);

      if (row === undefined || wait === null) {
        return null;
      }

      const offer = mayWait(row.caller_kind, wait.on) ? listOffers().get(wait.on) : undefined;
      const offering = offer === undefined ? null : findOffering(offer.feature);
      const describe = offering?.options.describeWait;

      const shown =
        offering === null || describe === undefined
          ? (offer?.trigger.description ?? null)
          : await describe(offering.readBinding().enterRead(tx.wired), wait);

      return { waitID: wait.waitID, on: wait.on, shown };
    },

    readWaits: async (tx: ReadTx<ThreadsScope>, feature: string): Promise<readonly Wait[]> => {
      const offers = listOffers();

      const rows = await tx.db
        .selectFrom('threads_waits')
        .selectAll()
        .where((eb) => eb.or([eb('until_ms', 'is', null), eb('until_ms', '>', tx.nowMs)]))
        .orderBy('wait_id')
        .execute();

      const own = rows.filter((row) => offers.get(row.trigger_name)?.feature === feature);

      const read = await Promise.all(own.map((row) => openWait(tx, row)));

      return read.filter((wait) => wait !== null);
    },

    fire: async (
      tx: WriteTx<ThreadsScope>,
      on: string,
      firing: Firing,
    ): Promise<readonly HeardFiring[]> => {
      const offer = listOffers().get(on);

      if (offer === undefined) {
        throw new Error(`${on} fired, and no feature offers it`);
      }

      const rows = await tx.db
        .selectFrom('threads_waits')
        .selectAll()
        .where('trigger_name', '=', on)
        .where('since_ms', '<=', firing.atMs)
        .where((eb) => eb.or([eb('until_ms', 'is', null), eb('until_ms', '>', tx.nowMs)]))
        .orderBy('since_ms')
        .orderBy('wait_id')
        .execute();

      const heard: FittingRule[] = [];

      for (const row of rows) {
        const wait = await openWait(tx, row);

        const waiting = findWaiting(row.feature);

        if (
          wait === null ||
          waiting === null ||
          !mayWait(row.caller_kind, on) ||
          !offer.trigger.match.safeParse(wait.match).success ||
          !firing.fits(wait.match, wait.waitID)
        ) {
          continue;
        }

        const threadID = await waiting.readBinding().runPort(tx.wired, (own) =>
          waiting.options.fired(own, {
            key: row.key,
            waitID: row.wait_id,
            whileRunning: offer.trigger.whileRunning,
            isLast: firing.isLast === true,
          }),
        );

        if (threadID !== null) {
          heard.push({
            ruleID: row.wait_id,
            threadID,
            windowMs: row.window_ms,
            lastWakeAtMs: row.last_wake_at_ms,
          });
        }

        if (firing.isLast === true) {
          await writeEnded(tx, row.wait_id);
        }
      }

      const wakes = pickWakes(heard, tx.nowMs);

      if (firing.isLast !== true) {
        for (const entry of heard.filter((one) => one.windowMs > 0)) {
          const atMs = wakes.find((wake) => wake.threadID === entry.threadID)?.wake.atMs;

          if (atMs !== undefined && atMs !== entry.lastWakeAtMs) {
            await tx.append({
              kind: WAIT_KINDS.woke,
              subject: { type: WAIT_SUBJECT_TYPE, id: entry.ruleID },
              clear: { atMs },
            });
          }
        }
      }

      return wakes.map((wake) => ({
        threadID: wake.threadID,
        waitIDs: wake.ruleIDs,
        wake: wake.wake,
      }));
    },
  };
}

// The wait with what it asks for, or null once that was forgotten.
async function openWait(tx: ReadTx<ThreadsScope>, row: WaitRow): Promise<Wait | null> {
  const read = await tx.readPayload(row.event_id);

  return read.kind === 'present'
    ? { waitID: row.wait_id, on: row.trigger_name, match: read.payload['match'] ?? null }
    : null;
}

function writeEnded(tx: WriteTx<ThreadsScope>, waitID: string) {
  return tx.append({ kind: WAIT_KINDS.ended, subject: { type: WAIT_SUBJECT_TYPE, id: waitID } });
}

// The kind of caller that no thread stands for: the user, at a client.
const USER_KIND = 'you';

// Whose right counts: the thread that acts, or the user when no thread does.
async function readCallerKind(
  tx: ReadTx<ThreadsScope>,
  cause: readonly SubjectRef[],
): Promise<string> {
  const thread = cause.findLast((subject) => subject.type === THREAD_SUBJECT_TYPE);

  if (thread === undefined) {
    return USER_KIND;
  }

  const row = await readThreadRow(tx, thread.id);

  // A thread nobody knows has no right to anything.
  return row?.kind ?? '';
}

function readWaitRow(
  tx: Pick<ReadTx<ThreadsScope>, 'db'>,
  feature: string,
  key: string,
): Promise<WaitRow | undefined> {
  return tx.db
    .selectFrom('threads_waits')
    .selectAll()
    .where('feature', '=', feature)
    .where('key', '=', key)
    .executeTakeFirst();
}
