import type { ReadTx, WriteTx } from '@heynixie/kernel';
import { TASK_SUBJECT_TYPE } from '../../constants.ts';
import type { TasksScope } from '../../types.ts';
import { isGivenMore } from '../definition/is-given-more.ts';
import type { ChangedField } from '../definition/types.ts';
import { writeTaskChanged } from '../definition/write-task-changed.ts';
import type { TaskChange } from '../definition/write-task-changed.ts';
import { readTaskTools } from '../read-task-tools.ts';
import { collectUncoveredPlaces } from '../started/collect-uncovered-places.ts';
import type { TaskParts } from '../types.ts';
import { isRunAgain } from './is-run-again.ts';
import { pickStillCovered } from './pick-still-covered.ts';
import type { OfferedRules } from './to-offered-rules.ts';
import { writeOffer } from './write-offer.ts';
import { writeRulesSettled } from './write-rules-settled.ts';

export interface AskedChange extends Omit<TaskChange, 'covered'> {
  readonly fields: readonly ChangedField[];
}

export type ChangeWritten =
  | {
      readonly kind: 'changed';
      readonly firstAtMs: number | null;
      readonly rules: OfferedRules | null;
    }
  | { readonly kind: 'refused'; readonly sentence: string };

// What the card of a task shows beside its name.
const ON_CARD: ReadonlySet<ChangedField> = new Set([
  'actions',
  'places',
  'memory',
  'skills',
  'accounts',
]);

// Changes a task at once. A card asks for what the change adds that the user's rules don't cover, and an
// earlier yes stands for the rest.
export async function writeChange(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  change: AskedChange,
): Promise<ChangeWritten> {
  const before = change.task;
  const wasRunAgain = isRunAgain(before);

  const collectWider = (asked: readonly string[], had: readonly string[]) =>
    collectUncoveredPlaces(parts, asked, had);

  const isMore =
    isGivenMore(before.definition, change.definition, {
      tools: readTaskTools(parts),
      settingTools: parts.options.settingTools,
      collectWiderPlaces: collectWider,
    }) ||
    (!wasRunAgain && change.definition.startsOn !== null);

  // An offer closes the card before it, so this looks for one first.
  const isCardOpen = await probeCardOpen(tx, before.task_id);

  // Nothing left to ask of what the task had means that the user's rules cover all of it.
  const uncovered =
    isMore && wasRunAgain
      ? await writeOffer(tx, parts, { ...before, isWider: true }, change.cause)
      : null;

  const wasCovered =
    isMore && wasRunAgain && uncovered === null ? before.definition : before.covered;

  const covered =
    wasCovered === null ? null : pickStillCovered(wasCovered, change.definition, collectWider);

  const changed = await writeTaskChanged(tx, parts, { ...change, covered });

  if (changed.kind === 'refused') {
    return changed;
  }

  const isCardStale =
    (wasRunAgain && !isRunAgain(changed.task)) ||
    (isCardOpen && change.fields.some((field) => ON_CARD.has(field)));

  await writeRulesSettled(tx, parts, before.task_id);

  const rules =
    isMore || isCardStale ? await writeOffer(tx, parts, changed.task, change.cause) : null;

  const wait = await parts.waits.read(tx.wired, before.task_id);

  return { kind: 'changed', firstAtMs: wait?.nextAtMs ?? null, rules };
}

// Whether a card about what the task may do waits for the user. Tasks' own cards, such as one to stop the
// task, use it too.
async function probeCardOpen(tx: ReadTx<TasksScope>, taskID: string): Promise<boolean> {
  const questions = await tx.readOpenQuestions({ uses: { type: TASK_SUBJECT_TYPE, id: taskID } });

  return questions.some((question) => !question.operation.startsWith('tasks.'));
}
