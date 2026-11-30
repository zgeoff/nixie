import type { LogRecord } from '@heynixie/log/records';
import { taskLimitNoticeCodec } from '@heynixie/tasks/task';
import { renderSystemMessage } from '@heynixie/wire/text';
import { formatMessageTime } from '../message/format-message-time';
import type { MessageTimeOptions } from '../types';

// A task's name comes from a model, so the notice names the task only by its ID: the system
// message is text the model trusts as nixie's own.
export function renderLimitNotice(record: LogRecord, times: MessageTimeOptions): string {
  const notice = taskLimitNoticeCodec.decode(record.payload);

  const turns =
    notice.limits.turns === null
      ? `${String(notice.used.turns)} turns`
      : `${String(notice.used.turns)} of its ${String(notice.limits.turns)} turns`;

  return renderSystemMessage({
    type: 'task-limit',
    at: formatMessageTime(record.recordedAt, null, times),
    body: `[#${record.sequence}] Task ${notice.taskID} paused at its limit after ${turns}.`,
  });
}
