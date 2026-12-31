import { done, field } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { THREAD_SUBJECT_TYPE, WAIT_SUBJECT_TYPE } from '../../constants.ts';
import type { ThreadsScope } from '../../types.ts';
import { readCanWake } from '../read-can-wake.ts';
import { readListedPlace } from '../read-listed-place.ts';
import { readNextAtMs } from '../read-next-at-ms.ts';
import { readWaitMatch } from '../read-wait-match.ts';
import { readWaitNote } from '../read-wait-note.ts';
import { readWhenWords } from '../read-when-words.ts';
import { selectStandingWaits } from '../select-standing-waits.ts';
import type { TriggerDeps } from '../types.ts';

const MINUTE_MS = 60_000;
const input = z.strictObject({});

// Marked as a trigger, so the assistant reads a time in match as it writes one.
const listedWait = z
  .strictObject({
    triggerID: field.id(WAIT_SUBJECT_TYPE),
    threadID: field.id(THREAD_SUBJECT_TYPE),
    on: z.string(),
    match: z.json(),
    windowMinutes: z.number(),
    until: field.time().nullable(),
    setAtMs: field.time(),
    lastWakeAtMs: field.time().nullable(),
    canFire: z.boolean(),
    broken: z.enum(['match', 'source-gone', 'refused', 'missed']).nullable(),
    note: z.string().nullable(),
    agentID: z.string().nullable(),
    setBy: z.string(),
    waitsFor: z.string().nullable(),
    nextAt: field.time().nullable(),
  })
  .meta({ field: 'trigger' });

type ListedWait = Omit<z.infer<typeof listedWait>, 'threadID' | 'agentID'> & {
  readonly threadID: string;
  readonly agentID: string | null;
};

const heldWait = z.strictObject({
  triggerID: field.id(WAIT_SUBJECT_TYPE),
  threadID: z.null(),
  on: z.null(),
  match: z.null(),
  canFire: z.literal(false),
  heldReason: z.string(),
});

type ListedTrigger = ListedWait | z.infer<typeof heldWait>;

export type ListWaitsOperation = Operation<ThreadsScope, z.infer<typeof input>, ListedTrigger[]>;

const DESCRIPTION = [
  'Lists the triggers that are set, each with its triggerID, its thread, the one agent it wakes or null for every agent there, what it waits for, its note, who set it, when it ends and when it last woke somebody.',
  'Use it before you set a trigger that may already stand, or to find one to end with triggers_stop.',
  'canFire is false when nothing can set the trigger off. Read broken for a broken trigger or heldReason for a start that the upgrade could not carry over.',
].join(' ');

// Shows the waits of every thread, whoever set them, and the starts held during upgrade.
export function buildListWaits(
  deps: Pick<TriggerDeps, 'getKnown' | 'operationsFor' | 'targets' | 'readZone'>,
): ListWaitsOperation {
  const item =
    deps.targets === undefined
      ? listedWait
      : listedWait
          .extend({
            threadID: field.id(deps.targets.threadSubjectType),
            agentID: field.id(deps.targets.agentSubjectType).nullable(),
          })
          .meta({ field: 'trigger' });

  const result = z.array(z.union([item, heldWait]));

  return {
    description: DESCRIPTION,
    toolName: 'triggers_list',
    input,
    output: result,
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'List the triggers', fields: [] }),
    apply: async (tx) => {
      const rows = await selectStandingWaits(tx).where('owner', '!=', 'waiter').execute();

      const listed: unknown[] = [];

      const zone = await deps.readZone(tx);

      for (const row of rows) {
        const match = await readWaitMatch(tx, row);
        const place = await readListedPlace(tx, deps, row);

        if (match === undefined || place === null) {
          continue;
        }

        const when = { on: row.trigger_name, match };

        const canWake = await readCanWake(tx, deps, row, match);

        const nextAtMs = canWake
          ? await readNextAtMs(tx, deps, { waitID: row.wait_id, ...when })
          : null;

        // A firing has to come before the trigger's end, so a time at or past it never comes.
        const isPastEnd = nextAtMs !== null && row.until_ms !== null && nextAtMs >= row.until_ms;
        const canFire = canWake && !isPastEnd;

        listed.push({
          triggerID: row.wait_id,
          threadID: place.threadID,
          on: row.trigger_name,
          match,
          windowMinutes: row.window_ms / MINUTE_MS,
          until: row.until_ms,
          setAtMs: row.since_ms,
          lastWakeAtMs: row.last_wake_at_ms,
          canFire,
          broken: row.broken,
          note: await readWaitNote(tx, row),
          agentID: place.agentID,
          setBy: await readSetter(tx, deps, row.set_by),
          waitsFor: await readWhenWords(tx, deps, when, zone),
          nextAt: isPastEnd ? null : nextAtMs,
        });
      }

      const held = await deps.targets?.readHeldLegacyStarts?.(tx.wired);

      for (const start of held ?? []) {
        listed.push({
          triggerID: start.waitID,
          threadID: null,
          on: null,
          match: null,
          canFire: false,
          heldReason: start.reason,
        });
      }

      return done(result.parse(listed));
    },
  };
}

async function readSetter(
  tx: Parameters<typeof readListedPlace>[0],
  deps: Pick<TriggerDeps, 'targets'>,
  actorID: string | null,
): Promise<string> {
  if (actorID === null) {
    return 'unknown';
  }

  const name = await deps.targets?.readSetterName(tx.wired, actorID);

  return name ?? 'the assistant';
}
