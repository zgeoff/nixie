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
import { isWorkingLineRequest } from './is-working-line-request.ts';
import type { ScriptedReply } from './types.ts';

// Queue the calls and text for one scripted model turn.
export function buildScriptedReplies(
  reply: z.output<typeof controlRoutes.addReply.input>,
  clock: Pick<WaitClock, 'nowMs'>,
): ScriptedReply[] {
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

  const serverTool = reply.serverTool === undefined ? [] : buildServerToolReplies(reply.serverTool);
  const calls = reply.toolCalls === undefined ? [] : buildCallReplies(reply.toolCalls);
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
    ...codeRun,
    ...(reply.askRecording === undefined ? [] : buildRecordingReplies(reply.askRecording)),
    ...computer,
    ...draw,
    ...serverTool,
    ...buildRingReplies(reply),
    ...buildWebReplies(reply),
    ...buildGoogleReplies(reply),
    ...(reply.forget === undefined
      ? []
      : [{ toolUse: { name: 'conversation_forget', input: reply.forget } }]),
    {
      text: reply.text,
      ...(reply.holdSeconds === undefined ? {} : { holdMs: reply.holdSeconds * 1000 }),
    },
  ]);

  if (reply.workingLine !== undefined) {
    replies.push({ text: reply.workingLine, when: isWorkingLineRequest });
  }

  const firstCall = replies.findIndex((queued) => 'toolUse' in queued);
  const call = replies[firstCall];

  return reply.sayFirst === undefined || call === undefined
    ? replies
    : replies.with(firstCall, { ...call, sayFirst: reply.sayFirst });
}
