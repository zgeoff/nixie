import { operation } from '@heynixie/core';
import type { Operation } from '@heynixie/core';
import { parseSendTaskMessageInput } from '../inputs/parse-send-task-message-input.ts';
import { writeTaskMessage } from '../messages/write-task-message.ts';
import type { MessagePorts } from '../messages/write-task-message.ts';
import type { MessageTaskOutput, SendTaskMessageInput } from '../types.ts';

// A task's message, which its thread sends with from set to the task. A rule that allows it only
// when the call's context names the same task keeps one task from speaking as another.
export function buildSendTaskMessage(
  ports: MessagePorts,
): Operation<SendTaskMessageInput, MessageTaskOutput> {
  return operation<SendTaskMessageInput, MessageTaskOutput>({
    parse: parseSendTaskMessageInput,
    run: (tx, input) => writeTaskMessage(tx, ports, input),
  });
}
