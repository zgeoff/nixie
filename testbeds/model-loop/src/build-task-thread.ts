import type { Conversation } from '@heynixie/conversation';
import type { ReplyItem, Thread, ToolSpec, TurnEnded } from '@heynixie/model-loop';

export interface TaskSpec {
  readonly taskID: string;
  readonly brief: string;

  // The task's own system prompt, in place of the loop's.
  readonly system?: string;

  // The task's own tools, in place of the loop's.
  readonly tools?: readonly ToolSpec[];

  // Each reply and turn end the loop hands the task, in order.
  readonly seen?: (ReplyItem | TurnEnded)[];

  // How many turn ends throw before one is taken.
  readonly endThrows?: { count: number };
}

// A stand-in task: its brief is its one message, and its reports arrive in the conversation as the
// sender task, as a tasks feature would deliver them.
export function buildTaskThread(inbox: Conversation, spec: TaskSpec): Thread {
  const receive = inbox.receiveFrom('task');
  const taskID = spec.taskID;

  return {
    threadID: `task-${taskID}`,
    receiptType: 'conversation.message',
    deliver: (tx, item) => {
      spec.seen?.push(item);

      return receive(tx, item);
    },
    turnEnded: (_tx, end) => {
      const throws = spec.endThrows;

      if (throws !== undefined && throws.count > 0) {
        throws.count -= 1;
        throw new Error('the task could not record its end');
      }

      spec.seen?.push(end);
    },
    ...(spec.system === undefined ? {} : { system: spec.system }),
    ...(spec.tools === undefined ? {} : { tools: spec.tools }),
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
                  text: spec.brief,
                  source: { type: 'task', id: taskID },
                },
              ]
            : [],
      }),
  };
}
