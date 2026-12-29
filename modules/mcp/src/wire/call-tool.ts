import { SendRefusedError } from '@heynixie/kernel';
import type { JsonObject } from '@heynixie/kernel';
import { buildReply } from '../call/build-reply.ts';
import type { ReplyPlan } from '../call/build-reply.ts';
import { cutText } from '../call/cut-text.ts';
import type { DoneReply } from '../call/types.ts';
import { ServerFaultError } from '../server-fault-error.ts';
import { toReason } from '../servers/to-reason.ts';
import type { ProtocolForm, ServerLine } from '../types.ts';
import { UnusableAnswerError } from '../unusable-answer-error.ts';
import { buildStatusReason } from './build-status-reason.ts';
import { openSession } from './open-session.ts';
import { sendRequest } from './send-request.ts';
import type { OlderSession } from './types.ts';

export interface ToolCall extends ReplyPlan {
  readonly tool: string;
  readonly input: JsonObject;

  // The form that the last listing worked in. A call never tries another, because a server could then
  // run it twice.
  readonly protocol: ProtocolForm;
  readonly signal: AbortSignal;

  // Runs once the way to the tool is open, and throws when the call may leave no more.
  readonly checkAgain?: () => void;
}

const MAX_REPLY_BYTES = 8 * 1024 * 1024;

// Runs one tool and returns what it answers with. It throws a refusal when the server said no, and any
// other error when nobody can tell what became of the call.
export async function callTool(line: ServerLine, call: ToolCall): Promise<DoneReply> {
  const session = call.protocol === 'older' ? await openCallSession(line, call.signal) : null;

  call.checkAgain?.();

  const answer = await sendRequest(line, {
    method: 'tools/call',
    name: call.tool,
    params: { name: call.tool, arguments: call.input },
    maxBytes: MAX_REPLY_BYTES,
    signal: call.signal,
    session,
    index: 0,
  });

  if (answer.kind === 'status' && answer.status >= 500) {
    throw new ServerFaultError(buildStatusReason(answer.status));
  }

  if (answer.kind === 'status' && (answer.error === null || isAccessRefused(answer.status))) {
    throw buildRefusal(buildStatusReason(answer.status, line.usesKey));
  }

  if (answer.kind !== 'result') {
    const words = cutText(answer.error?.message ?? '', call.textChars);

    throw buildRefusal(`The server answered: ${words}`);
  }

  const reply = buildReply(answer.result, call);

  if (reply.kind === 'refused') {
    throw buildRefusal(reply.reason);
  }

  if (reply.kind === 'broken') {
    throw new UnusableAnswerError(reply.fault);
  }

  return reply;
}

// Nothing was asked of the tool while the handshake went on, so whatever breaks it changed nothing.
async function openCallSession(line: ServerLine, signal: AbortSignal): Promise<OlderSession> {
  try {
    return await openSession(line, signal);
  } catch (error) {
    if (error instanceof SendRefusedError) {
      throw error;
    }

    throw new SendRefusedError(`the call never left, because ${toReason(error)}`, {
      changed: 'nothing',
    });
  }
}

function isAccessRefused(status: number): boolean {
  return status === 401 || status === 403;
}

// Nobody can tell what a server did before it said no.
function buildRefusal(reason: string): SendRefusedError {
  return new SendRefusedError(reason, { changed: 'unknown' });
}
