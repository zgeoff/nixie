import type { LogRecord } from '@heynixie/log/records';
import { renderHeldMessages } from '../held/render-held-messages';
import type { TaskMessageView } from '../task/render-task-message';
import { renderTaskMessage } from '../task/render-task-message';
import type { MessageTimeOptions } from '../types';

export function renderSessionMessages(
  inbox: readonly LogRecord[],
  times: MessageTimeOptions,
  view: TaskMessageView,
): string | null {
  const messages = inbox.filter((record) => record.kind === 'task_message');

  if (messages.length === 0) {
    return null;
  }

  const held = renderHeldMessages(messages, times, view);
  const blocks = messages.map((record) => renderTaskMessage(record, times, view));

  return (held === null ? blocks : [held, ...blocks]).join('\n\n');
}
