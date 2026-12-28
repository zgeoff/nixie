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
// conversation's next turn does, as a side thread's turn can, so a reply can name the thread it
// answers.
export function buildScriptedReplies(
  reply: z.output<typeof controlRoutes.addReply.input>,
  clock: Pick<WaitClock, 'nowMs'>,
): ScriptedReply[] {
  const turn = pickMatch(reply);
  const memory = reply.memory === undefined ? [] : buildMemoryReplies(reply.memory);

  const ruleCondition =
    reply.ruleCondition === undefined ? [] : buildMandateReplies(reply.ruleCondition);

  const ruleWrite =
    reply.ruleWrite === undefined
      ? []
      : [{ toolUse: { name: 'rules_change', input: { kind: 'write', body: reply.ruleWrite } } }];

  const places = buildPlaceReplies(reply);
  const notebook = buildNotebookReplies(reply);

  const promptAppend =
    reply.promptAppend === undefined ? [] : buildPromptReplies(reply.promptAppend);

  const backup =
    reply.backup === true
      ? ['backups_stage', 'backups_read'].map((name) => ({ toolUse: { name, input: {} } }))
      : [];

  const serverTool = reply.serverTool === undefined ? [] : buildServerToolReplies(reply.serverTool);
  const calls = reply.toolCalls === undefined ? [] : buildCallReplies(reply.toolCalls);
  const codeRun = reply.codeRun === undefined ? [] : buildCodeReplies(reply.codeRun);
  const computer = reply.computer === undefined ? [] : buildComputerReplies(reply.computer);
  const draw = reply.draw === undefined ? [] : buildImageReplies(reply.draw);
  const named = (reply.toolCalls?.calls ?? []).map((call) => call.name);

  const parent = addToolSearches(named, [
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
    buildLastReply(reply),
  ]);

  const replies: ScriptedReply[] = [];

  for (const entry of parent) {
    replies.push({ ...entry, ...turn });
  }

  if (reply.workingLine !== undefined) {
    replies.push({ text: reply.workingLine, when: isWorkingLineRequest });
  }

  if (reply.task !== undefined) {
    replies.push(...addToolSearches([], buildTaskTurn(reply.task)));
  }

  const firstCall = replies.findIndex((queued) => 'toolUse' in queued);
  const call = replies[firstCall];

  return reply.sayFirst === undefined || call === undefined
    ? replies
    : replies.with(firstCall, { ...call, sayFirst: reply.sayFirst });
}

// A reply that names a task, a side thread or the conversation answers that one alone. One that
// starts a task answers no task, and any other answers whoever asks first.
function pickMatch(
  reply: z.output<typeof controlRoutes.addReply.input>,
): Pick<ScriptedReply, 'when'> {
  if (reply.as !== undefined) {
    return { when: buildTaskMatch(reply.as) };
  }

  if (reply.inThread !== undefined) {
    return { when: buildThreadMatch(reply.inThread) };
  }

  if (reply.inConversation === true) {
    return { when: (body) => isConversationTurn(body) && !isSideThread(body) };
  }

  return reply.task === undefined ? {} : { when: isConversationTurn };
}

function buildTaskMatch(name: string) {
  return (body: ScriptedBody) =>
    !isWorkingLineRequest(body) && hasText(body.system, `You are "${name}", a task working for `);
}

// A check holds its first message among the user's. A follow-up opens on a new transcript, whose
// prompt holds the messages before it.
function buildThreadMatch(firstMessage: string) {
  return (body: ScriptedBody) => {
    const incoming = (body.messages ?? []).filter((message) => message.role === 'user');

    return (
      isConversationTurn(body) &&
      isSideThread(body) &&
      hasText([body.system, incoming], firstMessage)
    );
  };
}

// Only the prompt of a side thread says that its work is a check, or that its check has finished.
function isSideThread(body: ScriptedBody): boolean {
  return (
    hasText(body.system, 'Your first message contains the brief.') ||
    hasText(body.system, 'The check has finished. Your replies stay in this thread.')
  );
}

type TaskScript = NonNullable<z.output<typeof controlRoutes.addReply.input>['task']>;

function buildTaskStart(task: TaskScript): ScriptedReply {
  const { reply: _reply, memory: _memory, askRecording: _asked, persona, ...start } = task;

  return {
    toolUse: {
      name: 'tasks_create',
      input: persona === 'none' ? { ...start, context: { persona: false } } : start,
    },
  };
}

// What ends the turn: the words, or the call that ends it with none. The model is offered that call
// from the start, so it needs no search.
function buildLastReply(reply: z.output<typeof controlRoutes.addReply.input>): ScriptedReply {
  if (reply.text === undefined) {
    return { toolUse: { name: 'turn_end_silently', input: {} } };
  }

  return {
    text: reply.text,
    ...(reply.holdSeconds === undefined ? {} : { holdMs: reply.holdSeconds * 1000 }),
  };
}

function buildTaskTurn(task: TaskScript): ScriptedReply[] {
  const isTaskTurn = buildTaskMatch(task.name);

  return [
    ...(task.memory === undefined ? [] : buildMemoryReplies(task.memory, isTaskTurn)),
    ...(task.askRecording === undefined
      ? []
      : buildRecordingReplies(task.askRecording, { when: isTaskTurn })),
    { text: task.reply, when: isTaskTurn },
  ];
}

// Only the prompt of a task says that it is one. The ask for a working line is no turn.
export function isConversationTurn(body: ScriptedBody): boolean {
  return !hasText(body.system, ', a task working for ') && !isWorkingLineRequest(body);
}
