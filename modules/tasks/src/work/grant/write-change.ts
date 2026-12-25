import type { WriteTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { TASK_SUBJECT_TYPE } from '../../constants.ts';
import { pickCappedLimits } from '../../limits/pick-capped-limits.ts';
import { readLimitSettings } from '../../settings/read-limit-settings.ts';
import type { TasksScope } from '../../types.ts';
import { TASK_KINDS } from '../constants.ts';
import { collectGivenMore } from '../definition/collect-given-more.ts';
import type { ChangedField } from '../definition/types.ts';
import { writeTaskChanged } from '../definition/write-task-changed.ts';
import type { TaskChange } from '../definition/write-task-changed.ts';
import { collectUncoveredPlaces } from '../started/collect-uncovered-places.ts';
import { readTask } from '../state/read-task.ts';
import type { TaskParts } from '../types.ts';
import { readDefinedGrant } from './read-defined-grant.ts';
import { readPendingChange } from './read-pending-change.ts';
import type { PendingChange } from './read-pending-change.ts';
import { readOpenGrant } from './read-task-grant.ts';
import { toOfferedRules } from './to-offered-rules.ts';
import type { OfferedRules } from './to-offered-rules.ts';
import { writeCardClosed } from './write-card-closed.ts';
import { writeFirstCard } from './write-first-card.ts';
import { writeRulesSettled } from './write-rules-settled.ts';

export interface AskedChange extends TaskChange {
  readonly fields: readonly ChangedField[];

  // Whether the user makes it, whose press is the yes to what needs no rule.
  readonly isByUser: boolean;

  // The change that it takes back, or null.
  readonly undoes: string | null;
}

export type ChangeWritten =
  | {
      readonly kind: 'changed';
      readonly firstAtMs: number | null;
      readonly rules: OfferedRules | null;
      readonly replaced: readonly ChangedField[];
    }

  // It waits for the user's yes. For both, replaced is what an earlier change asked for, which waits no
  // more.
  | {
      readonly kind: 'waits';
      readonly rules: OfferedRules;
      readonly replaced: readonly ChangedField[];
    }
  | { readonly kind: 'refused'; readonly sentence: string };

// Changes a task at once, or keeps a change that gives it more until the user agrees. The task goes on
// as it was until then.
export async function writeChange(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  change: AskedChange,
): Promise<ChangeWritten> {
  // An offer closes the card before it, so this looks at what waits first.
  const earlier = await readPendingChange(tx, change.task.task_id);
  const isWaiting = await probeNeedsYes(tx, parts, change);

  if (isWaiting) {
    return writeWaiting(tx, parts, change, earlier);
  }

  const changed = await writeTaskChanged(tx, parts, change);

  if (changed.kind === 'refused') {
    return changed;
  }

  // A yes to the change that waits would put back what this one just set.
  const isReplaced = earlier?.fields.some((field) => change.fields.includes(field)) === true;

  if (isReplaced) {
    await tx.append({
      kind: TASK_KINDS.changeDropped,
      subject: { type: TASK_SUBJECT_TYPE, id: change.task.task_id },
      clear: {},
    });

    await writeCardClosed(tx, parts, changed.task);
  }

  const rules = await writeCardFollowed(tx, parts, change);

  await writeRulesSettled(tx, parts, change.task.task_id);

  const wait = await parts.waits.read(tx.wired, change.task.task_id);

  return {
    kind: 'changed',
    firstAtMs: wait?.nextAtMs ?? null,
    rules,
    replaced: isReplaced ? earlier.fields : [],
  };
}

// What a press of the user's agrees to without a card.
const USER_AGREES: ReadonlySet<ChangedField> = new Set(['turns', 'dollars', 'uses', 'skills']);

// Whether the change waits: it gives more to a task that the user agreed to, or makes one that needed no
// card need one. A task whose card waits, or that the user said no to, changes at once.
async function probeNeedsYes(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  change: AskedChange,
): Promise<boolean> {
  const task = change.task;
  const rules = parts.options.rules;

  const settings = await readLimitSettings(tx);

  if (rules === undefined) {
    return false;
  }

  const more = collectGivenMore(task.definition, change.definition, {
    toLimits: (definition) =>
      settings === null ? definition.limits : pickCappedLimits(definition.limits, settings),
    collectWiderPlaces: (asked, had) => collectUncoveredPlaces(parts, asked, had),
  }).filter((field) => !change.isByUser || !USER_AGREES.has(field));

  const isLaterNow =
    task.is_ongoing === 0 &&
    task.definition.startsOn === null &&
    change.definition.startsOn !== null;

  return match(task.card)
    .with('waiting', 'no', () => Promise.resolve(false))
    .with('yes', () => Promise.resolve(more.length > 0))
    .with('none', 'covered', async () => {
      if (more.length === 0 && !isLaterNow) {
        return false;
      }

      const grant = await readDefinedGrant(tx, parts, task, {
        definition: change.definition,
        agreed: null,
      });

      const proposal = await rules.offer(tx.wired, grant);

      return proposal !== null;
    })
    .exhaustive();
}

async function writeWaiting(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  change: AskedChange,
  earlier: PendingChange | null,
): Promise<ChangeWritten> {
  const task = change.task;

  await tx.append({
    kind: TASK_KINDS.changeWaits,
    subject: { type: TASK_SUBJECT_TYPE, id: task.task_id },
    clear: {
      fields: [...change.fields],
      definition: { ...change.definition },
      cause: change.cause.map((subject) => ({ type: subject.type, id: subject.id })),
      undoes: change.undoes,
    },
    payload: { ...change.words },
  });

  const rules = await writePendingOffered(tx, parts, change);

  invariant(rules !== null, 'a change that gives a task more always has a card');

  return {
    kind: 'waits',
    rules,
    replaced: (earlier?.fields ?? []).filter((field) => !change.fields.includes(field)),
  };
}

async function writePendingOffered(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  change: Pick<AskedChange, 'task'>,
): Promise<OfferedRules | null> {
  const grant = await readOpenGrant(tx, parts, change.task);
  const proposal = await parts.options.rules?.offer(tx.wired, grant);

  return toOfferedRules(proposal ?? null);
}

// What the card of a task shows, so a change of any of them is a card of its own.
const ON_CARD: ReadonlySet<ChangedField> = new Set([
  'when',
  'actions',
  'places',
  'turns',
  'dollars',
  'uses',
  'skills',
  'accounts',
]);

// Asks again when what the card that waits shows has changed under it.
async function writeCardFollowed(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  change: AskedChange,
): Promise<OfferedRules | null> {
  const task = await readTask(tx, change.task.task_id);

  if (task === null || !change.fields.some((field) => ON_CARD.has(field))) {
    return null;
  }

  if (task.card === 'waiting') {
    return writeFirstCard(tx, parts, task);
  }

  const pending = await readPendingChange(tx, task.task_id);

  if (pending !== null) {
    return writePendingOffered(tx, parts, { task });
  }

  // The user may have opened the card again after a no, and it shows what the task had before.
  if (task.card === 'no') {
    await writeCardClosed(tx, parts, task);
  }

  return null;
}
