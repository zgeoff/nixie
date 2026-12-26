import type { WriteTx } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { TASK_SUBJECT_TYPE } from '../../constants.ts';
import { toSubjectID } from '../../to-subject-id.ts';
import type { TaskRunRow, TasksScope } from '../../types.ts';
import { readAnsweredAsks } from '../asks/read-answered-asks.ts';
import { writeAsksClosed } from '../asks/write-asks-closed.ts';
import { TASK_KINDS } from '../constants.ts';
import type { EndedAs } from '../messages/ended-as.ts';
import { renderEndedLine } from '../messages/render-ended-line.ts';
import { renderStartedEnded } from '../messages/render-started-ended.ts';
import { renderStartedFailed } from '../messages/render-started-failed.ts';
import { writeTaskWoken } from '../messages/write-task-woken.ts';
import { readOpenRuns } from '../state/read-open-runs.ts';
import type { TaskItem, TaskParts } from '../types.ts';
import { readOpenStarter } from './read-open-starter.ts';

type StarterNews =
  | { readonly kind: 'report'; readonly name: string; readonly text: string }
  | {
      readonly kind: 'failed';
      readonly name: string;
      readonly text: string;
      readonly lastError: string | null;
    }
  | {
      readonly kind: 'ended';

      // null once it was forgotten.
      readonly name: string | null;
      readonly state: EndedAs;
      readonly reason: string | null;
    };

export interface ToldStarter {
  // Stable for one piece of news.
  readonly key: string;
  readonly news: StarterNews;
  readonly run: Pick<TaskRunRow, 'run_id' | 'thread_id'> | null;
  readonly wake: boolean;
}

// Tells the conversation of a silent or stopped run, or the task that started this one. A
// starter between its starts reads it at the next one. Nothing goes to a starter that has ended.
export async function writeStarterTold(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  task: TaskItem,
  told: ToldStarter,
): Promise<void> {
  if (task.started_by === null) {
    const news = told.news;

    if (
      told.run !== null &&
      task.definition.report !== 'none' &&
      news.kind === 'ended' &&
      (news.state === 'finished' || news.state === 'stopped')
    ) {
      await parts.messages.deliver(tx.wired, parts.options.threadID, 'startedEnded', {
        key: told.key,
        copies: [{ type: TASK_SUBJECT_TYPE, id: task.task_id }],
        wake: told.wake,
        from: { thread: told.run.thread_id },
        value: {
          isForConversation: true,
          name: news.name,
          state: news.state,
          reason: news.reason,
          text: renderEndedLine(news),
        },
      });
    }

    return;
  }

  const starter = await readOpenStarter(tx, task);

  if (starter === null) {
    return;
  }

  const [open] = await readOpenRuns(tx, starter.task_id);

  const threadID = starter.thread_id ?? open?.thread_id ?? null;

  if (threadID === null) {
    await writeNewsKept(tx, task, starter, told);

    return;
  }

  // An ongoing task that ends a run without its words can still answer in the next one.
  const isAnswerDue =
    told.news.kind === 'ended' &&
    (told.news.state === 'finished' || told.news.state === 'reported') &&
    task.is_ongoing === 1;

  const asks = isAnswerDue
    ? []
    : await readAnsweredAsks(tx, starter.task_id, { isUser: false, asked: task.task_id });

  const isWaking = told.wake || asks.length > 0;

  // A copy of what was forgotten would take the news with it.
  const isForgotten = told.news.kind === 'ended' && told.news.name === null;
  const run = told.run;

  const delivery = {
    key: told.key,
    copies: [
      { type: TASK_SUBJECT_TYPE, id: starter.task_id },
      ...(isForgotten ? [] : [{ type: TASK_SUBJECT_TYPE, id: task.task_id }]),
    ],
    wake: isWaking,
    ...(run === null || isForgotten ? {} : { from: { thread: run.thread_id } }),
  };

  const delivered = await match(told.news)
    .with({ kind: 'report' }, (news) =>
      parts.messages.deliver(tx.wired, threadID, 'startedReport', {
        ...delivery,
        value: {
          name: news.name,
          text: news.text,
          taskID: toSubjectID(task.task_id, TASK_SUBJECT_TYPE),
        },
      }),
    )
    .with({ kind: 'failed' }, (news) =>
      parts.messages.deliver(tx.wired, threadID, 'startedFailed', {
        ...delivery,
        value: { name: news.name, text: news.text, lastError: news.lastError },
      }),
    )
    .with({ kind: 'ended' }, (news) =>
      parts.messages.deliver(tx.wired, threadID, 'startedEnded', {
        ...delivery,
        value: {
          name: news.name,
          state: news.state,
          reason: news.reason,
          text: renderEndedLine(news),
        },
      }),
    )
    .exhaustive();

  const wakes = delivered.kind === 'accepted' && delivered.wakes;

  await writeAsksClosed(tx, asks, {
    why: told.news.kind === 'report' ? 'answered' : 'ended',
    isUnheard: !wakes,
  });

  if (wakes) {
    await writeTaskWoken(tx, starter);
  }
}

async function writeNewsKept(
  tx: WriteTx<TasksScope>,
  task: TaskItem,
  starter: TaskItem,
  told: ToldStarter,
): Promise<void> {
  const news = told.news;

  // Its next start would read words that a forget took.
  if (news.kind === 'ended' && news.name === null) {
    return;
  }

  const text = match(news)
    .with({ kind: 'report' }, (one) => one.text)
    .with({ kind: 'failed' }, (one) => renderStartedFailed(one))
    .with({ kind: 'ended' }, (one) => renderStartedEnded(one))
    .exhaustive();

  await tx.append({
    kind: TASK_KINDS.messageKept,
    subject: { type: TASK_SUBJECT_TYPE, id: starter.task_id },
    copies: [{ type: TASK_SUBJECT_TYPE, id: task.task_id }],
    clear: {
      from: task.task_id,
      by: 'task',
      threadID: told.run?.thread_id ?? null,
      actionID: null,
    },
    payload: { text },
  });
}
