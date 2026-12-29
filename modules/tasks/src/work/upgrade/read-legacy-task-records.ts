import type { ReadTx } from '@heynixie/kernel';
import { pickEventWords } from '../../state/pick-event-words.ts';
import type { TaskChangeRow, TasksScope } from '../../types.ts';
import { readKeptMessages } from '../messages/read-kept-messages.ts';
import { parseDefinitionWords } from '../state/parse-definition-words.ts';
import type { DefinitionWords } from '../state/parse-definition-words.ts';
import { parseDefinition } from '../state/parse-definition.ts';
import { parseFailurePayload } from '../state/parse-failure-payload.ts';
import { parseRepliedPayload } from '../state/parse-replied-payload.ts';

// Read after projection repair while dispatch is held. Keep the old inboxes and records by ID.
export async function readLegacyTaskRecords(tx: ReadTx<TasksScope>) {
  const rows = await tx.db
    .selectFrom('tasks_tasks')
    .selectAll()
    .orderBy('created_at_ms')
    .orderBy('task_id')
    .execute();

  const runs = await tx.db.selectFrom('tasks_runs').selectAll().orderBy('opened_seq').execute();
  const changes = await tx.db.selectFrom('tasks_changes').selectAll().orderBy('seq').execute();
  const waits = await tx.db.selectFrom('tasks_waits').selectAll().orderBy('wait_id').execute();

  const pendingErasure = await tx.db
    .selectFrom('tasks_transcript_cleanup')
    .selectAll()
    .orderBy('thread_id')
    .execute();

  const runsByTask = Map.groupBy(runs, (run) => run.task_id);
  const changesByTask = Map.groupBy(changes, (change) => change.task_id);
  const waitsByTask = Map.groupBy(waits, (wait) => wait.task_id);

  const erasedInboxes = new Set(pendingErasure.map((entry) => entry.thread_id));

  const wordsByEvent = await tx.readPayloads([
    ...new Set(
      [
        ...rows.map((row) => row.definition_event_id),
        ...changes.flatMap((change) => [change.definition_event_id, change.before_event_id]),
        ...runs.flatMap((run) =>
          erasedInboxes.has(run.thread_id)
            ? []
            : [run.reply_event_id, run.report_event_id, run.failure_event_id],
        ),
      ].filter((eventID) => eventID !== null),
    ),
  ]);

  const readWords = (eventID: string) =>
    pickEventWords(wordsByEvent.get(eventID), parseDefinitionWords);

  const records = [];

  for (const row of rows) {
    const taskChanges = changesByTask.get(row.task_id) ?? [];
    const taskRuns = runsByTask.get(row.task_id) ?? [];
    const words = readWords(row.definition_event_id);
    const setter = taskChanges.find((change) => change.kind === 'scheduled');

    const author =
      words === null
        ? null
        : readBriefAuthor(taskChanges, row.definition_event_id, words, readWords);

    const isErased =
      words === null ? await tx.readIsErased({ type: 'tasks.task', id: row.task_id }) : false;

    records.push({
      id: row.task_id,
      state: row.state,
      endingEventID: row.ending_event_id,
      waitBreak: row.wait_break,
      createdAtMs: row.created_at_ms,
      createdSeq: setter?.seq ?? taskRuns[0]?.opened_seq ?? null,
      briefPosition: author === null ? null : { seq: author.seq, atMs: author.at_ms },
      definitionEventID: row.definition_event_id,
      words,
      isErased,
      model: parseDefinition(row.definition).model,
      setByActorID: setter?.actor_id ?? null,
      authorActorID: author?.actor_id ?? null,
      startedByID: row.started_by,
      continuingInboxID: row.thread_id,
      runs: taskRuns.map((run) => ({
        id: run.run_id,
        inboxID: run.thread_id,
        definitionEventID: run.definition_event_id,
        model: parseDefinition(run.definition).model,
        openedSeq: run.opened_seq,
        openedAtMs: run.opened_at_ms,
        startedOn: run.started_on,
        dueAtMs: run.due_at_ms,
        isLate: run.is_late === 1,
        transcriptErased: run.is_transcript_erased === 1,
        replyEventID: run.reply_event_id,
        reportEventID: run.report_event_id,
        failureEventID: run.failure_event_id,
        reply:
          run.reply_event_id === null
            ? null
            : pickEventWords(wordsByEvent.get(run.reply_event_id), parseRepliedPayload),
        report:
          run.report_event_id === null
            ? null
            : pickEventWords(wordsByEvent.get(run.report_event_id), parseRepliedPayload),
        failure:
          run.failure_event_id === null
            ? null
            : pickEventWords(wordsByEvent.get(run.failure_event_id), parseFailurePayload),
      })),
      waitIDs: (waitsByTask.get(row.task_id) ?? []).map((wait) => wait.wait_id),
      kept: words === null ? [] : await readKeptMessages(tx, row.task_id),
    });
  }

  return { records, pendingErasure };
}

// A timing or other settings edit keeps the previous author. If a version in the chain is
// unavailable, keep the author unknown. A compensating edit is itself a recorded write.
function readBriefAuthor(
  changes: readonly TaskChangeRow[],
  currentEventID: string,
  words: DefinitionWords,
  readWords: (eventID: string) => DefinitionWords | null,
): TaskChangeRow | null {
  let eventID = currentEventID;

  for (const change of changes.toReversed()) {
    if (change.definition_event_id !== eventID || change.kind === 'removed') {
      continue;
    }

    if (change.before_event_id === null) {
      return change;
    }

    const before = readWords(change.before_event_id);

    if (before === null) {
      return null;
    }

    if (before.brief !== words.brief) {
      return change;
    }

    eventID = change.before_event_id;
  }

  return null;
}
