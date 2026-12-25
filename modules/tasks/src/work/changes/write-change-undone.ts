import type { ApplyTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import type { z } from 'zod';
import { TASK_SUBJECT_TYPE } from '../../constants.ts';
import { readEventWords } from '../../state/read-event-words.ts';
import { toSubjectID } from '../../to-subject-id.ts';
import type { TaskChangeRow, TasksScope } from '../../types.ts';
import { TASK_KINDS } from '../constants.ts';
import { collectChangedFields } from '../definition/collect-changed-fields.ts';
import type { OfferedRules } from '../grant/to-offered-rules.ts';
import { writeChange } from '../grant/write-change.ts';
import { writeFirstCard } from '../grant/write-first-card.ts';
import type { versionForgottenRefusal } from '../operations/change-refusal.ts';
import type { nameTakenRefusal, waitRefusal } from '../operations/create-refusal.ts';
import { writeFirstThread } from '../runs/write-first-thread.ts';
import { parseDefinitionWords } from '../state/parse-definition-words.ts';
import type { DefinitionWords } from '../state/parse-definition-words.ts';
import { parseDefinition } from '../state/parse-definition.ts';
import { readNamedTask } from '../state/read-named-task.ts';
import { readTask } from '../state/read-task.ts';
import { toTaskThreadID } from '../state/to-task-thread-id.ts';
import { writeTaskWait } from '../triggers/write-task-wait.ts';
import type { TaskItem, TaskParts } from '../types.ts';
import { writeTaskStopped } from '../write-task-stopped.ts';

type Undone =
  | { readonly kind: 'undone'; readonly rules: OfferedRules | null }
  | z.infer<typeof versionForgottenRefusal>
  | z.infer<typeof nameTakenRefusal>
  | z.infer<typeof waitRefusal>;

// Takes back the latest change of a task. A refusal takes back what this wrote before it.
export async function writeChangeUndone(
  tx: ApplyTx<TasksScope, never>,
  parts: TaskParts,
  task: TaskItem,
  change: TaskChangeRow,
): Promise<Undone> {
  if (change.kind === 'scheduled') {
    await writeTaskStopped(tx, parts, task, 'stopped');
    await writeUndone(tx, task, { changeID: change.change_id, isReopened: false, threadID: null });

    return { kind: 'undone', rules: null };
  }

  invariant(
    change.before_event_id !== null && change.before_definition !== null,
    'a change of a task keeps what was there before',
  );

  const words = await readEventWords(tx, change.before_event_id, parseDefinitionWords);

  if (words === null) {
    return { kind: 'version-forgotten' };
  }

  return match(change.kind)
    .with('changed', () =>
      writePutBack(tx, parts, task, { change, words, definition: change.before_definition ?? '' }),
    )
    .with('removed', () => writeReopened(tx, parts, task, { change, words }))
    .exhaustive();
}

interface UndoneClear {
  readonly changeID: string;
  readonly isReopened: boolean;
  readonly threadID: string | null;
}

async function writeUndone(
  tx: ApplyTx<TasksScope, never>,
  task: TaskItem,
  clear: UndoneClear,
): Promise<void> {
  const subject = { type: TASK_SUBJECT_TYPE, id: task.task_id } as const;

  await tx.append({ kind: TASK_KINDS.undone, subject, clear: { ...clear } });
}

interface PutBack {
  readonly change: TaskChangeRow;
  readonly words: DefinitionWords;
  readonly definition: string;
}

async function writePutBack(
  tx: ApplyTx<TasksScope, never>,
  parts: TaskParts,
  task: TaskItem,
  back: PutBack,
): Promise<Undone> {
  const definition = parseDefinition(back.definition);

  const now = await readEventWords(tx, task.definition_event_id, parseDefinitionWords);

  const settings = collectChangedFields(task.definition, definition);

  const wait = await parts.waits.read(tx.wired, task.task_id);

  const isHeardAnew =
    wait !== null && settings.some((one) => one === 'actions' || one === 'accounts');

  const isWhenBack = JSON.stringify(now?.when ?? null) !== JSON.stringify(back.words.when);
  const isSpent = isWhenSpent(tx, parts, task, back.words.when);

  const changed = await writeChange(tx, parts, {
    task,
    words: back.words,
    definition,
    fields: [
      ...(now?.brief === back.words.brief ? [] : ['brief' as const]),
      ...(isWhenBack ? ['when' as const] : []),
      ...settings,
    ],
    isBriefNew: now?.brief !== back.words.brief,
    isWaitSet: !isSpent && (isWhenBack || isHeardAnew),
    cause: tx.action.cause,
    isByUser: true,
    undoes: back.change.change_id,
  });

  if (changed.kind === 'refused') {
    return { kind: 'wait-refused', sentence: changed.sentence };
  }

  // A change that waits for a yes is undone once that comes.
  if (changed.kind === 'changed') {
    if (isWhenBack && isSpent) {
      await parts.waits.stop(tx.wired, task.task_id);
    }

    await writeUndone(tx, task, {
      changeID: back.change.change_id,
      isReopened: false,
      threadID: null,
    });
  }

  return { kind: 'undone', rules: changed.rules };
}

// An ongoing task whose only time has come still works on messages, so it comes back without a wait.
function isWhenSpent(
  tx: ApplyTx<TasksScope, never>,
  parts: TaskParts,
  task: TaskItem,
  when: DefinitionWords['when'],
): boolean {
  const tooLateAtMs = when === null ? null : parts.waits.pickTooLateAtMs(when);

  return task.is_ongoing === 1 && tooLateAtMs !== null && tooLateAtMs <= tx.nowMs;
}

interface Reopened {
  readonly change: TaskChangeRow;
  readonly words: DefinitionWords;
}

// The task comes back under its own ID, and starts at its next time. Its old threads have ended, so an
// ongoing one gets a new thread, which starts from the brief.
async function writeReopened(
  tx: ApplyTx<TasksScope, never>,
  parts: TaskParts,
  task: TaskItem,
  back: Reopened,
): Promise<Undone> {
  const named = await readNamedTask(tx, back.words.name);

  if (named !== null) {
    return {
      kind: 'name-taken',
      taskID: toSubjectID(named.task.task_id, TASK_SUBJECT_TYPE),
      sentence: 'A task that has not ended has this name now.',
    };
  }

  await writeUndone(tx, task, {
    changeID: back.change.change_id,
    isReopened: true,
    threadID: task.is_ongoing === 1 ? toTaskThreadID(task.task_id, tx.newID()) : null,
  });

  const reopened = await readTask(tx, task.task_id);

  invariant(reopened !== null, 'a task that came back has its row');

  const when = back.words.when;
  const isSpent = isWhenSpent(tx, parts, task, when);

  const refused =
    when === null || isSpent
      ? null
      : await writeTaskWait(tx, parts, reopened, { when, cause: tx.action.cause });

  if (refused !== null) {
    return { kind: 'wait-refused', sentence: refused };
  }

  await writeFirstThread(tx, parts, reopened);

  return { kind: 'undone', rules: await writeFirstCard(tx, parts, reopened) };
}
