import type { JsonValue, WriteTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { TEXT_TYPE, THREADS_SERVICE } from '../constants.ts';
import { typeKey } from '../messages/type-key.ts';
import type { Delivered, Firing, ThreadsScope } from '../types.ts';
import type { Offer } from './collect-triggers.ts';
import { formatTriggerNote } from './format-trigger-note.ts';
import { readWaitNote } from './read-wait-note.ts';
import type { TriggerDeps, WaitRow } from './types.ts';

export interface HeardFiring {
  readonly offer: Offer;
  readonly row: WaitRow;
  readonly firing: Firing;
  readonly value: JsonValue;
  readonly wakeAtMs: number;

  // The threads it wakes, none when no agent of its thread can hear it now.
  readonly hearers: readonly string[];

  // The wake each thread got from this firing so far, which this wait's news joins.
  readonly wakes: Map<string, number | null>;
}

interface Heard {
  // The first hearer, or null when nothing was woken.
  readonly threadID: string | null;
  readonly wakeAtMs: number | null;
  readonly refused: Exclude<Delivered, { readonly kind: 'accepted' }>['kind'] | null;
}

// Tells each hearer of one wait what came. A trigger with a note posts one message with the note to
// its thread, and the news goes to each hearer's inbox in the same commit and wake. News that holds
// nothing private is said in that message alone, so each hearer reads it once.
export async function writeHearing(
  tx: WriteTx<ThreadsScope>,
  deps: TriggerDeps,
  heard: HeardFiring,
): Promise<Heard> {
  const note = await readWaitNote(tx, heard.row);

  const [first = null] = heard.hearers;
  const wake = heard.wakeAtMs <= tx.nowMs ? true : { atMs: heard.wakeAtMs };

  if (note !== null) {
    await writeNoted(tx, deps, heard, { note, wake });
  }

  const isSaidInNote = note !== null && heard.offer.trigger.needs === undefined;

  if (isSaidInNote) {
    return { threadID: first, wakeAtMs: first === null ? null : heard.wakeAtMs, refused: null };
  }

  return writeNews(tx, deps, heard, wake);
}

type Wake = true | { readonly atMs: number };

interface Noted {
  readonly note: string;
  readonly wake: Wake;
}

async function writeNoted(
  tx: WriteTx<ThreadsScope>,
  deps: TriggerDeps,
  heard: HeardFiring,
  noted: Noted,
): Promise<void> {
  const note = noted.note;
  const wake = noted.wake;
  const row = heard.row;

  const words = await readNewsWords(tx, deps, heard);
  const setBy = await readSetterName(tx, deps, row.set_by);

  const key = `trigger-note/${row.wait_id}/${heard.firing.message.key}`;
  const dueAtMs = heard.firing.message.dueAtMs;

  if (row.target_id !== null && deps.targets !== undefined) {
    await deps.targets.writeNote(tx.wired, {
      threadID: row.target_id,
      key,
      note,
      setBy,
      words,
      hearers: heard.hearers,
      wake,
      ...(dueAtMs === undefined ? {} : { dueAtMs }),
    });

    return;
  }

  for (const threadID of heard.hearers) {
    await deps.deliver(tx.wired, {
      threadID,
      sender: THREADS_SERVICE,
      type: TEXT_TYPE,
      delivery: {
        key,
        value: { text: formatTriggerNote({ words, setBy, note }) },
        wakeChain: { kind: 'reset' },
        wake,
        ...(dueAtMs === undefined ? {} : { dueAtMs }),
      },
    });
  }
}

// What came, with no private news: a trigger that declares what reads its news names itself alone.
async function readNewsWords(
  tx: WriteTx<ThreadsScope>,
  deps: TriggerDeps,
  heard: HeardFiring,
): Promise<string> {
  const offer = heard.offer;

  if (offer.trigger.needs !== undefined || offer.type === null) {
    return `The trigger for ${offer.on} came.`;
  }

  const recent = {
    atMs: heard.firing.atMs,
    type: offer.type,
    value: heard.value,
    [typeKey]: offer.trigger.message,
  };

  const [threadID = heard.row.target_id ?? ''] = heard.hearers;

  const worded = await deps.wordRecent?.(tx.wired, recent, threadID);

  const formatted = offer.trigger.message.formatWords?.(heard.value);

  return worded ?? formatted ?? `The trigger for ${offer.on} came.`;
}

async function readSetterName(
  tx: WriteTx<ThreadsScope>,
  deps: Pick<TriggerDeps, 'targets'>,
  actorID: string | null,
): Promise<string> {
  if (actorID === null) {
    return 'someone';
  }

  const name = await deps.targets?.readSetterName(tx.wired, actorID);

  return name ?? 'the assistant';
}

async function writeNews(
  tx: WriteTx<ThreadsScope>,
  deps: TriggerDeps,
  heard: HeardFiring,
  wake: Wake,
): Promise<Heard> {
  const offer = heard.offer;
  const row = heard.row;
  const firing = heard.firing;
  const type = offer.type;

  invariant(type !== null, `${offer.on} is offered, so its feature declares its message type`);

  const said = {
    sender: offer.feature,
    type,
    delivery: {
      key: firing.message.key,
      value: heard.value,
      wakeChain: { kind: 'reset' },
      ...(firing.message.dueAtMs === undefined ? {} : { dueAtMs: firing.message.dueAtMs }),
      wake,
    },
  } as const;

  const [threadID, ...others] = heard.hearers;

  if (threadID === undefined) {
    return { threadID: null, wakeAtMs: null, refused: null };
  }

  // The wait's own record keeps what came of the first hearer.
  const delivered = await deps.deliver(tx.wired, { ...said, threadID });

  const outcome = pickHeardOutcome(delivered, heard.wakeAtMs, heard.wakes.get(threadID) ?? null);

  if (outcome.refused === null && !heard.wakes.has(threadID)) {
    heard.wakes.set(threadID, outcome.wakeAtMs);
  }

  for (const other of others) {
    await deps.deliver(tx.wired, { ...said, threadID: other });
  }

  if (outcome.refused === null && typeof row.imported_brief_id === 'string') {
    for (const inboxID of heard.hearers) {
      await deps.targets?.writeImportedBrief?.(tx.wired, {
        waitID: row.wait_id,
        inboxID,
        briefID: row.imported_brief_id,
      });
    }
  }

  return { threadID, ...outcome };
}

// What the wait's record keeps of a firing. The thread wakes at the time this wait asked for, or the
// time an earlier wait of this firing gave it.
function pickHeardOutcome(
  delivered: Delivered,
  wakeAtMs: number,
  givenAtMs: number | null,
): Omit<Heard, 'threadID'> {
  if (delivered.kind !== 'accepted') {
    return { wakeAtMs: null, refused: delivered.kind };
  }

  if (delivered.isRepeat === true) {
    return { wakeAtMs: givenAtMs, refused: null };
  }

  return { wakeAtMs: delivered.wakes ? wakeAtMs : null, refused: null };
}
