import invariant from 'tiny-invariant';
import { z } from 'zod';
import type { WaitClock } from '../types.ts';
import { addToolSearches } from './add-tool-searches.ts';
import { buildCodeReplies } from './build-code-replies.ts';
import { buildMandateReplies } from './build-mandate-replies.ts';
import { buildMemoryReplies } from './build-memory-replies.ts';
import { buildNotebookReplies } from './build-notebook-replies.ts';
import { collectToolResults } from './collect-tool-results.ts';
import type { controlRoutes } from './control-routes.ts';
import type { ScriptedBody, ScriptedReply } from './types.ts';

// The replies one `script-reply` queues. A started task's first turn asks the same model while the
// conversation's next turn does, so each reply names the thread it answers: only the conversation
// lists tasks.
export function buildScriptedReplies(
  reply: z.output<typeof controlRoutes.addReply.input>,
  clock: Pick<WaitClock, 'nowMs'>,
): ScriptedReply[] {
  const forConversation = reply.task === undefined ? {} : { when: isConversationTurn };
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

  const placeProposal =
    reply.placeProposal === undefined
      ? []
      : [{ toolUse: { name: 'places_propose', input: { places: reply.placeProposal } } }];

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
    ...placeProposal,
    ...notebook,
    ...skillRead,
    ...codeRun,
    ...(reply.task === undefined
      ? []
      : [buildTaskStart(reply.task), ...buildTaskGrant(reply.task)]),
    { text: reply.text, ...forConversation },
    ...(reply.task === undefined ? [] : buildTaskTurn(reply.task)),
  ]);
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
  const { reply: _reply, memory: _memory, grant: _grant, persona, ...start } = task;

  return {
    toolUse: {
      name: 'tasks_create',
      input: persona === 'none' ? { ...start, context: { persona: false } } : start,
    },
    when: isConversationTurn,
  };
}

const createdSchema = z.looseObject({ taskID: z.string() });

// The offer names the task by the result of the call that created it.
function buildTaskGrant(task: TaskScript): ScriptedReply[] {
  if (task.grant !== true) {
    return [];
  }

  const input = (body: ScriptedBody) => {
    const created = collectToolResults(body, 'tasks_create').findLast(
      (result) => result.input['name'] === task.name,
    );

    const found = createdSchema.safeParse(created?.value).data;

    invariant(found !== undefined, `the request holds no created task "${task.name}"`);

    return { taskID: found.taskID };
  };

  return [{ toolUse: { name: 'rules_grant_task', input }, when: isConversationTurn }];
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

// The conversation's turn alone lists tasks.
export function isConversationTurn(body: ScriptedBody): boolean {
  return (body.tools ?? []).some((tool) => tool.name === 'tasks_list');
}
