import { operation } from '@heynixie/core';
import type { Operation } from '@heynixie/core';
import { CONVERSATION_ID } from '../constants.ts';
import { parseMessageTaskInput } from '../inputs/parse-message-task-input.ts';
import { writeTaskMessage } from '../messages/write-task-message.ts';
import type { MessagePorts } from '../messages/write-task-message.ts';
import type { MessageTaskInput, MessageTaskOutput } from '../types.ts';

// The main thread's message to a task.
export function buildMessageTask(
  ports: MessagePorts,
): Operation<MessageTaskInput, MessageTaskOutput> {
  return operation<MessageTaskInput, MessageTaskOutput>({
    parse: parseMessageTaskInput,
    run: (tx, input) => writeTaskMessage(tx, ports, { ...input, from: CONVERSATION_ID }),
  });
}
