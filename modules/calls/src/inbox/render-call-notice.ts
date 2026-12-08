import type { LogRecord } from '@heynixie/log/records';
import type { InboxRenderContext } from '@heynixie/tasks/inbox';
import { conversationTaskID } from '@heynixie/tasks/task';
import { capitalizeFirst, renderSystemMessage } from '@heynixie/wire/text';
import { match } from 'ts-pattern';
import { callAnsweredCodec } from '../record/call-answered-codec';
import { callRangCodec } from '../record/call-rang-codec';
import { callStartedCodec } from '../record/call-started-codec';
import { callEndedCodec } from '../utils/call-ended-codec';

// What the conversation reads when a call opens, is answered or ends, in the owner's name. The call runs on a thread of its own, so the notice tells the model that
// task.message briefs it and that the conversation may end the turn silently.
export function renderCallNotice(record: LogRecord, context: InboxRenderContext): string {
  const name = context.ownerName;

  const body = match(record.kind)
    .with('call.started', () => {
      const started = callStartedCodec.decode(record.payload);

      return started.startedBy === 'you'
        ? `[#${started.callID}] ${capitalizeFirst(name)} started a call. It runs in its own thread, task ${started.taskID}: brief it with task.message, or end this turn silently.`
        : `[#${started.callID}] You rang ${name}. The call runs in its own thread, task ${started.taskID}.`;
    })
    .with('call.answered', () => {
      const answered = callAnsweredCodec.decode(record.payload);

      return `[#${answered.callID}] ${capitalizeFirst(name)} answered the call.`;
    })
    .with('call.rang', () => {
      const rang = callRangCodec.decode(record.payload);

      return `[#${rang.callID}] You rang ${name} on ${String(rang.deviceCount)} ${rang.deviceCount === 1 ? 'device' : 'devices'}, for this reason: ${renderReason(record)}`;
    })
    .with('call.ended', () => {
      const ended = callEndedCodec.decode(record.payload);
      const outcome = `[#${ended.callID}] The call ended ${renderEndedBy(ended.endedBy, name)}, after ${String(ended.minutes)} min.`;

      // a started task that rang reads the end of its ring, and the summary goes to the conversation
      return record.thread === conversationTaskID
        ? `${outcome} Its summary follows as a task report when it has one.`
        : `${outcome} The call's summary goes to the conversation.`;
    })
    .otherwise((kind) => {
      throw new Error(`${kind} is no call notice`);
    });

  return renderSystemMessage({
    type: 'call',
    at: context.at,
    body,
  });
}

function renderReason(record: LogRecord): string {
  const reason =
    record.erasable.status === 'readable' ? record.erasable.fields['reason'] : undefined;

  return typeof reason === 'string' ? JSON.stringify(reason) : '[since forgotten]';
}

function renderEndedBy(endedBy: ReturnType<typeof callEndedCodec.decode>['endedBy'], name: string) {
  return match(endedBy)
    .with('you', () => `when ${name} hung up`)
    .with('nixie', () => 'when you hung up')
    .with('budget', () => 'because the call budget ran out')
    .with('missed', () => `because ${name} did not answer`)
    .with('declined', () => `because ${name} declined`)
    .with('dropped', () => 'because the connection dropped')
    .exhaustive();
}
