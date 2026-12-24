import { done, field } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { READS_TASKS, TASK_SUBJECT_TYPE } from '../../constants.ts';
import { readEventWords } from '../../state/read-event-words.ts';
import { toSubjectID } from '../../to-subject-id.ts';
import type { TaskChangeRow, TasksScope } from '../../types.ts';
import { pickUndoState } from '../changes/pick-undo-state.ts';
import { readLatestChangeID } from '../changes/read-latest-change-id.ts';
import { parseDefinitionWords } from '../state/parse-definition-words.ts';
import { readTask } from '../state/read-task.ts';
import { readWhenText } from '../triggers/read-when-text.ts';
import type { TaskParts } from '../types.ts';

const NOTICES = { most: 100, default: 50 } as const;

const listNoticesInput = z.strictObject({
  limit: z.int().positive().max(NOTICES.most).exactOptional(),
});

const noticeView = z.object({
  changeID: z.string(),
  taskID: field.id('tasks.task'),
  name: z.string(),
  isOngoing: z.boolean(),
  atMs: field.time(),
  kind: z.enum(['scheduled', 'changed', 'removed']),

  // What starts the task since the change, in words, or null for nothing.
  startsWhen: z.string().nullable(),
  nextAtMs: field.time().nullable(),
  undo: z.enum(['available', 'undone', 'changed-since']),
});

const listNoticesOutput = z.object({ notices: z.array(noticeView) });

// What others than the user changed about the tasks on a trigger, the newest first, for the
// conversation to show with a way back.
export function buildListNotices(
  parts: TaskParts,
): Operation<TasksScope, z.infer<typeof listNoticesInput>, z.infer<typeof listNoticesOutput>> {
  return {
    description:
      'Lists what was changed for you about tasks that start by themselves, newest first, each with whether it can be undone.',
    input: listNoticesInput,
    content: [],
    output: listNoticesOutput,
    impact: () => READS_TASKS,
    describe: () => ({ sentence: 'List the changes to your tasks', fields: [] }),
    apply: async (tx, input) => {
      const actors = await tx.db
        .selectFrom('tasks_changes')
        .select('actor_id')
        .distinct()
        .execute();

      const others = actors
        .map((row) => row.actor_id)
        .filter((id) => !parts.options.isOwner({ id, label: '' }));

      const rows = await tx.db
        .selectFrom('tasks_changes')
        .selectAll()
        .where('is_on_trigger', '=', 1)
        .where('actor_id', 'in', others)
        .orderBy('seq', 'desc')
        .limit(input.limit ?? NOTICES.default)
        .execute();

      const notices: z.infer<typeof noticeView>[] = [];

      for (const row of rows) {
        const notice = await readNotice(tx, parts, row);

        if (notice !== null) {
          notices.push(notice);
        }
      }

      return done({ notices });
    },
  };
}

async function readNotice(
  tx: ReadTx<TasksScope>,
  parts: TaskParts,
  change: TaskChangeRow,
): Promise<z.infer<typeof noticeView> | null> {
  const task = await readTask(tx, change.task_id);
  const words = await readEventWords(tx, change.definition_event_id, parseDefinitionWords);

  // The words of a damaged change are gone, so nothing can say what it did.
  if (task === null || words === null) {
    return null;
  }

  const latestID = await readLatestChangeID(tx, task.task_id);
  const wait = await parts.waits.read(tx.wired, task.task_id);

  const isLatest = change.change_id === latestID;

  return {
    changeID: change.change_id,
    taskID: toSubjectID(task.task_id, TASK_SUBJECT_TYPE),
    name: words.name,
    isOngoing: task.is_ongoing === 1,
    atMs: change.at_ms,
    kind: change.kind,
    startsWhen:
      words.when === null || change.kind === 'removed'
        ? null
        : await readWhenText(tx, parts, words.when),
    nextAtMs: isLatest ? (wait?.nextAtMs ?? null) : null,
    undo: pickUndoState(change, latestID, task.state),
  };
}
