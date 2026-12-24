import { toExactOptional } from '@zgeoff/std';
import type { z } from 'zod';
import type { WaitClock } from '../types.ts';
import { addToolSearches } from './add-tool-searches.ts';
import { buildCodeReplies } from './build-code-replies.ts';
import { buildMandateReplies } from './build-mandate-replies.ts';
import { buildMemoryReplies } from './build-memory-replies.ts';
import { buildNotebookReplies } from './build-notebook-replies.ts';
import type { controlRoutes } from './control-routes.ts';
import { hasText } from './has-text.ts';
import type { ScriptedBody, ScriptedReply } from './types.ts';

// The replies one `script-reply` queues. A started task's first turn asks the same model while the
// conversation's next turn does, so each reply names the thread it answers.
export function buildScriptedReplies(
  reply: z.output<typeof controlRoutes.addReply.input>,
  clock: Pick<WaitClock, 'nowMs'>,
): ScriptedReply[] {
  const forConversation = pickMatch(reply);

  const calls = (reply.calls ?? []).map((call) =>
    toExactOptional({ toolUse: call, when: forConversation.when }),
  );

  const memory = reply.memory === undefined ? [] : buildMemoryReplies(reply.memory);

  const reminder =
    reply.reminder === undefined
      ? []
      : [
          {
            toolUse: {
              name: 'reminders_set',
              input: buildReminderInput(reply.reminder, clock),
            },
          },
        ];

  const ruleCondition =
    reply.ruleCondition === undefined ? [] : buildMandateReplies(reply.ruleCondition);

  const ruleWrite =
    reply.ruleWrite === undefined
      ? []
      : [{ toolUse: { name: 'rules_change', input: { kind: 'write', body: reply.ruleWrite } } }];

  const notebook = buildNotebookReplies(reply, forConversation);

  const skillRead = (reply.skillRead?.names ?? []).map((name) => ({
    toolUse: { name: 'skills_read', input: { name } },
  }));

  const codeRun = reply.codeRun === undefined ? [] : buildCodeReplies(reply.codeRun);

  return addToolSearches([
    ...memory,
    ...reminder,
    ...ruleCondition,
    ...ruleWrite,
    ...notebook,
    ...skillRead,
    ...codeRun,
    ...calls,
    ...(reply.task === undefined ? [] : [buildTaskStart(reply.task)]),
    { text: reply.text, ...forConversation },
    ...(reply.task === undefined ? [] : buildTaskTurn(reply.task)),
  ]);
}

// A reply as a task answers that task alone. One that starts a task answers the conversation, and any
// other answers whoever asks first.
function pickMatch(
  reply: z.output<typeof controlRoutes.addReply.input>,
): Pick<ScriptedReply, 'when'> {
  const name = reply.as;

  if (name !== undefined) {
    return { when: (body) => hasText(body.system, `You are "${name}", a task`) };
  }

  return reply.task === undefined ? {} : { when: isConversationTurn };
}

type ReminderScript = NonNullable<z.output<typeof controlRoutes.addReply.input>['reminder']>;

// The due time counts from the call, because the clock can move while the reply waits in the queue.
function buildReminderInput(reminder: ReminderScript, clock: Pick<WaitClock, 'nowMs'>) {
  return () => ({
    text: reminder.text,
    dueAt: new Date(clock.nowMs() + reminder.inMinutes * 60_000).toISOString(),
  });
}

type TaskScript = NonNullable<z.output<typeof controlRoutes.addReply.input>['task']>;

function buildTaskStart(task: TaskScript): ScriptedReply {
  const { reply: _reply, memory: _memory, persona, ...start } = task;

  return {
    toolUse: {
      name: 'tasks_create',
      input: persona === 'none' ? { ...start, context: { persona: false } } : start,
    },
    when: isConversationTurn,
  };
}

function buildTaskTurn(task: TaskScript): ScriptedReply[] {
  return [
    ...(task.memory === undefined ? [] : buildMemoryReplies(task.memory, isTaskTurn)),
    { text: task.reply, when: isTaskTurn },
  ];
}

function isTaskTurn(body: ScriptedBody): boolean {
  return !isConversationTurn(body);
}

// Only the prompt of a task says that it is one.
export function isConversationTurn(body: ScriptedBody): boolean {
  return !hasText(body.system, ', a task working for ');
}
