import type { WriteTx } from '@heynixie/kernel';
import { readEventWords } from '../../state/read-event-words.ts';
import type { TaskRunRow, TasksScope } from '../../types.ts';
import { parseRepliedPayload } from '../state/parse-replied-payload.ts';
import { readTaskName } from '../state/read-task-name.ts';
import type { TaskItem, TaskParts } from '../types.ts';
import { isToldByReport } from './is-told-by-report.ts';
import { readAsksByHearing } from './read-asks-by-hearing.ts';
import { writeAskReplied } from './write-ask-replied.ts';
import { writeAsksAnswered } from './write-asks-answered.ts';

// Sends the last words of a run that is done to each task whose question it read and left open. A run
// with no words leaves them open. Whoever gets them as a report gets them once.
export async function writeAsksReplied(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  task: TaskItem,
  run: TaskRunRow,
): Promise<void> {
  const replyID = run.reply_event_id;
  const words = replyID === null ? null : await readEventWords(tx, replyID, parseRepliedPayload);

  if (replyID === null || words === null) {
    return;
  }

  const value = { name: await readTaskName(tx, task), text: words.text };

  const asks = await readAsksByHearing(tx, parts, run);

  for (const ask of asks.heard) {
    await (isToldByReport(task, ask)
      ? writeAsksAnswered(tx, [ask], { why: 'answered', isUnheard: false })
      : writeAskReplied(tx, parts, ask, { key: `answer/${replyID}`, value, from: run }));
  }
}
