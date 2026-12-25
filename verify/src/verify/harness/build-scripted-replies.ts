import type { z } from 'zod';
import type { WaitClock } from '../types.ts';
import { addToolSearches } from './add-tool-searches.ts';
import { buildCallReplies } from './build-call-replies.ts';
import { buildCodeReplies } from './build-code-replies.ts';
import { buildMandateReplies } from './build-mandate-replies.ts';
import { buildMemoryReplies } from './build-memory-replies.ts';
import { buildNotebookReplies } from './build-notebook-replies.ts';
import { buildPlaceReplies } from './build-place-replies.ts';
import { buildPromptReplies } from './build-prompt-replies.ts';
import { buildRecordingReplies } from './build-recording-replies.ts';
import { buildReminderReplies } from './build-reminder-replies.ts';
import { buildSkillReplies } from './build-skill-replies.ts';
import { buildWebReplies } from './build-web-replies.ts';
import type { controlRoutes } from './control-routes.ts';
import { isWorkingLineRequest } from './is-working-line-request.ts';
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

  const ruleCondition =
    reply.ruleCondition === undefined ? [] : buildMandateReplies(reply.ruleCondition);

  const ruleWrite =
    reply.ruleWrite === undefined
      ? []
      : [{ toolUse: { name: 'rules_change', input: { kind: 'write', body: reply.ruleWrite } } }];

  const places = buildPlaceReplies(reply);
  const notebook = buildNotebookReplies(reply, forConversation);

  const promptAppend =
    reply.promptAppend === undefined ? [] : buildPromptReplies(reply.promptAppend);

  const backup =
    reply.backup === true
      ? ['backups_stage', 'backups_read'].map((name) => ({ toolUse: { name, input: {} } }))
      : [];

  const calls =
    reply.toolCalls === undefined ? [] : buildCallReplies(reply.toolCalls, forConversation);

  const codeRun = reply.codeRun === undefined ? [] : buildCodeReplies(reply.codeRun);
  const named = (reply.toolCalls?.calls ?? []).map((call) => call.name);

  const replies = addToolSearches(named, [
    ...memory,
    ...buildReminderReplies(reply, clock),
    ...ruleCondition,
    ...ruleWrite,
    ...places,
    ...notebook,
    ...calls,
    ...promptAppend,
    ...buildSkillReplies(reply),
    ...backup,
    ...codeRun,
    ...(reply.askRecording === undefined ? [] : buildRecordingReplies(reply.askRecording)),
    ...buildWebReplies(reply),
    ...(reply.task === undefined ? [] : [buildTaskStart(reply.task)]),
    ...(reply.forget === undefined
      ? []
      : [{ toolUse: { name: 'conversation_forget', input: reply.forget } }]),
    {
      text: reply.text,
      ...forConversation,
      ...(reply.holdSeconds === undefined ? {} : { holdMs: reply.holdSeconds * 1000 }),
    },
    ...(reply.workingLine === undefined
      ? []
      : [{ text: reply.workingLine, when: isWorkingLineRequest }]),
    ...(reply.task === undefined ? [] : buildTaskTurn(reply.task)),
  ]);

  const firstCall = replies.findIndex((queued) => 'toolUse' in queued);
  const call = replies[firstCall];

  return reply.sayFirst === undefined || call === undefined
    ? replies
    : replies.with(firstCall, { ...call, sayFirst: reply.sayFirst });
}

type TaskScript = NonNullable<z.output<typeof controlRoutes.addReply.input>['task']>;

function buildTaskStart(task: TaskScript): ScriptedReply {
  const { reply: _reply, memory: _memory, askRecording: _asked, persona, ...start } = task;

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
    ...(task.askRecording === undefined
      ? []
      : buildRecordingReplies(task.askRecording, { when: isTaskTurn })),
    { text: task.reply, when: isTaskTurn },
  ];
}

function isTaskTurn(body: ScriptedBody): boolean {
  return !isConversationTurn(body) && !isWorkingLineRequest(body);
}

// The conversation's turn alone lists tasks.
export function isConversationTurn(body: ScriptedBody): boolean {
  return (body.tools ?? []).some((tool) => tool.name === 'tasks_list');
}
