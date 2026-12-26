import type { z } from 'zod';
import type { WaitClock } from '../types.ts';
import { addToolSearches } from './add-tool-searches.ts';
import { buildCallReplies } from './build-call-replies.ts';
import { buildCodeReplies } from './build-code-replies.ts';
import { buildComputerReplies } from './build-computer-replies.ts';
import { buildGoogleReplies } from './build-google-replies.ts';
import { buildImageReplies } from './build-image-replies.ts';
import { buildMandateReplies } from './build-mandate-replies.ts';
import { buildMemoryReplies } from './build-memory-replies.ts';
import { buildMomentReplies } from './build-moment-replies.ts';
import { buildNotebookReplies } from './build-notebook-replies.ts';
import { buildPlaceReplies } from './build-place-replies.ts';
import { buildPromptReplies } from './build-prompt-replies.ts';
import { buildRecordingReplies } from './build-recording-replies.ts';
import { buildReminderReplies } from './build-reminder-replies.ts';
import { buildRingReplies } from './build-ring-replies.ts';
import { buildServerToolReplies } from './build-server-tool-replies.ts';
import { buildSkillReplies } from './build-skill-replies.ts';
import { buildWebReplies } from './build-web-replies.ts';
import type { controlRoutes } from './control-routes.ts';
import { hasText } from './has-text.ts';
import { isWorkingLineRequest } from './is-working-line-request.ts';
import type { ScriptedBody, ScriptedReply } from './types.ts';

// The replies one `script-reply` queues. A started task's first turn asks the same model while the
// conversation's next turn does, so each reply names the thread it answers.
export function buildScriptedReplies(
  reply: z.output<typeof controlRoutes.addReply.input>,
  clock: Pick<WaitClock, 'nowMs'>,
): ScriptedReply[] {
  const forConversation = pickMatch(reply);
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

  const serverTool = reply.serverTool === undefined ? [] : buildServerToolReplies(reply.serverTool);

  const calls =
    reply.toolCalls === undefined ? [] : buildCallReplies(reply.toolCalls, forConversation);

  const codeRun = reply.codeRun === undefined ? [] : buildCodeReplies(reply.codeRun);
  const computer = reply.computer === undefined ? [] : buildComputerReplies(reply.computer);
  const draw = reply.draw === undefined ? [] : buildImageReplies(reply.draw);
  const named = (reply.toolCalls?.calls ?? []).map((call) => call.name);

  const replies = addToolSearches(named, [
    ...memory,
    ...buildReminderReplies(reply, clock),
    ...ruleCondition,
    ...ruleWrite,
    ...places,
    ...notebook,
    ...(reply.keepMoment === undefined ? [] : buildMomentReplies(reply.keepMoment)),
    ...calls,
    ...promptAppend,
    ...buildSkillReplies(reply),
    ...backup,
    ...codeRun,
    ...(reply.askRecording === undefined ? [] : buildRecordingReplies(reply.askRecording)),
    ...computer,
    ...draw,
    ...serverTool,
    ...buildRingReplies(reply),
    ...buildWebReplies(reply),
    ...buildGoogleReplies(reply),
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

// Only the prompt of a task says that it is one. The ask for a working line is no turn.
export function isConversationTurn(body: ScriptedBody): boolean {
  return !hasText(body.system, ', a task working for ') && !isWorkingLineRequest(body);
}
