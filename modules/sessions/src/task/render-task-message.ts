import type { LogRecord } from '@heynixie/log/records';
import { taskMessageCodec } from '@heynixie/tasks/inbox';
import type { StepWake, TaskMessaging } from '@heynixie/tasks/task';
import { mintBlockID } from '@heynixie/wire/text';
import { formatMessageTime } from '../message/format-message-time';
import { pickEnvelopeLabel } from '../session/pick-envelope-label';
import type { MessageTimeOptions } from '../types';
import { renderTaskEnvelope } from '../utils/render-task-envelope';

export interface TaskMessageView {
  readonly messaging: TaskMessaging;
  readonly wake: StepWake;
}

export function renderTaskMessage(
  record: LogRecord,
  times: MessageTimeOptions,
  view: Pick<TaskMessageView, 'messaging'>,
  mint: () => string = mintBlockID,
): string {
  const message = taskMessageCodec.decode(record.payload);
  const body = record.erasable.status === 'readable' ? record.erasable.fields['body'] : undefined;
  const form = message.kind === 'report' ? 'report' : 'plain';

  return renderTaskEnvelope(
    {
      id: message.messageID,
      from: pickEnvelopeLabel(view.messaging, message.from, form),
      kind: message.kind,
      replyTo: message.replyTo,
      sent: formatMessageTime(record.recordedAt, null, times),
      onBehalfOf: message.onBehalfOf,
      outside: message.outside === true,
      body: typeof body === 'string' ? body : null,
    },
    mint,
  );
}
