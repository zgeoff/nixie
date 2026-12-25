import { toSentenceStart } from '@heynixie/agent';
import type { WriteTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { TASK_SUBJECT_TYPE } from '../../constants.ts';
import { readEventWords } from '../../state/read-event-words.ts';
import type { TasksScope } from '../../types.ts';
import { pickActionNames } from '../choice/pick-action-names.ts';
import { pickWaitOperations } from '../choice/pick-wait-operations.ts';
import { TASK_KINDS } from '../constants.ts';
import { writeTaskChanged } from '../definition/write-task-changed.ts';
import { parseDefinitionWords } from '../state/parse-definition-words.ts';
import { pickToldThreadID } from '../state/pick-told-thread-id.ts';
import { readTaskName } from '../state/read-task-name.ts';
import { readTask } from '../state/read-task.ts';
import type { TaskAnswer, TaskItem, TaskParts } from '../types.ts';
import { pickMergedDefinition } from './pick-merged-definition.ts';
import { readPendingChange } from './read-pending-change.ts';
import type { PendingChange } from './read-pending-change.ts';
import { writeCardSet } from './write-card-set.ts';
import { writeRulesSettled } from './write-rules-settled.ts';

// Hears what became of the card for a task, in the commit that settles it: a start that waited goes, and
// a change that waited applies on a yes and is over on a no.
export async function writeCardAnswered(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  answered: TaskAnswer,
): Promise<void> {
  const task = await readTask(tx, answered.task.id);

  if (task?.state !== 'open') {
    return;
  }

  const pending = await readPendingChange(tx, task.task_id);

  if (pending !== null) {
    await writePendingAnswered(tx, parts, task, { pending, answer: answered.answer });
  } else if (task.card === 'waiting' || answered.answer === 'yes') {
    const card = answered.answer === 'not-needed' ? 'none' : answered.answer;

    await writeCardSet(tx, parts, task, card);
  }
}

interface AnsweredChange {
  readonly pending: PendingChange;
  readonly answer: TaskAnswer['answer'];
}

async function writePendingAnswered(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  task: TaskItem,
  answered: AnsweredChange,
): Promise<void> {
  const pending = answered.pending;
  const subject = { type: TASK_SUBJECT_TYPE, id: task.task_id } as const;

  await tx.append({ kind: TASK_KINDS.changeDropped, subject, clear: {} });

  const isAgreed = answered.answer !== 'no';
  const refusal = isAgreed ? await writePendingApplied(tx, parts, task, pending) : null;

  if (answered.answer === 'yes') {
    const changed = await readTask(tx, task.task_id);

    invariant(changed !== null, 'a task that changed has its row');

    await writeCardSet(tx, parts, changed, 'yes');
  }

  // The yes wrote the rules of the whole change, and a refused one gives the task none of it.
  await writeRulesSettled(tx, parts, task.task_id);

  await parts.messages.deliver(tx.wired, parts.options.threadID, 'changeAnswered', {
    key: `change-answered/${pending.eventID}`,
    value: {
      name: await readTaskName(tx, task),
      ownerName: toSentenceStart(parts.options.ownerName),
      answer: isAgreed ? 'yes' : 'no',
      refusal,
    },
    copies: [subject],
    wake: false,
    about: pickToldThreadID(task, null),
  });
}

// Applies a change that waited to the task as it is by now, or says why it can't: its time may have
// passed while it waited.
async function writePendingApplied(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  task: TaskItem,
  pending: PendingChange,
): Promise<string | null> {
  const asked = await readEventWords(tx, pending.eventID, parseDefinitionWords);
  const now = await readEventWords(tx, task.definition_event_id, parseDefinitionWords);

  invariant(asked !== null && now !== null, 'an open task keeps its words');

  const fields = new Set(pending.fields);

  const definition = pickMergedDefinition(task.definition, pending);
  const isWhenNew = fields.has('when');

  const words = {
    name: now.name,
    brief: fields.has('brief') ? asked.brief : now.brief,
    when: isWhenNew ? asked.when : now.when,
  };

  const wait = await parts.waits.read(tx.wired, task.task_id);

  const isHeardAnew = wait !== null && (fields.has('actions') || fields.has('accounts'));
  const isWaitSet = words.when !== null && (isWhenNew || isHeardAnew);

  if (words.when !== null && isWaitSet) {
    const refused = await parts.waits.check(tx.wired, {
      key: task.task_id,
      when: words.when,
      cause: pending.cause,
      ...pickWaitOperations(pickActionNames(definition), parts.options.listTriggers()),
    });

    if (refused !== null) {
      return refused.reason;
    }
  }

  const changed = await writeTaskChanged(tx, parts, {
    task,
    words,
    definition,
    isBriefNew: words.brief !== now.brief,
    isWaitSet,
    cause: pending.cause,
    askedBy: pending.askedBy,
  });

  invariant(changed.kind === 'changed', 'a wait that was checked in this commit can be set');

  if (pending.undoes !== null) {
    await tx.append({
      kind: TASK_KINDS.undone,
      subject: { type: TASK_SUBJECT_TYPE, id: task.task_id },
      clear: { changeID: pending.undoes, isReopened: false, threadID: null },
    });
  }

  return null;
}
