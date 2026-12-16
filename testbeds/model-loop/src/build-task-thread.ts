import type { Conversation } from '@heynixie/conversation';
import type { Thread } from '@heynixie/model-loop';

// A stand-in task: its brief is its one message, and its reports arrive in the conversation as the
// sender task, as a tasks feature would deliver them.
export function buildTaskThread(inbox: Conversation, taskID: string, brief: string): Thread {
  return {
    threadID: `task-${taskID}`,
    receiptType: 'conversation.message',
    deliver: inbox.receiveFrom('task'),
    read: (afterMessageID) =>
      Promise.resolve({
        kind: 'messages',
        messages:
          afterMessageID === null
            ? [
                {
                  messageID: `brief-${taskID}`,
                  atMs: 0,
                  from: 'owner',
                  text: brief,
                  source: { type: 'task', id: taskID },
                },
              ]
            : [],
      }),
  };
}
