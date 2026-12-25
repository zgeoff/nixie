import { done, invalid, refuse } from '@heynixie/kernel';
import type { ActionOrigin, ApplyTx, Operation, ReadTx } from '@heynixie/kernel';
import type { z } from 'zod';
import { CONVERSATION_ID, RUN_SUBJECT_TYPE, TASK_SUBJECT_TYPE } from '../../constants.ts';
import { sendTaskMessageInput } from '../../inputs/send-task-message-input.ts';
import type { TasksScope } from '../../types.ts';
import { TASK_KINDS } from '../constants.ts';
import { buildMessageRefusal } from '../messages/build-message-refusal.ts';
import { readMessageImpact } from '../messages/read-message-impact.ts';
import { readMessageReceiver } from '../messages/read-message-receiver.ts';
import { writeTaskMessage } from '../messages/write-task-message.ts';
import { writeStartersSettled } from '../started/write-starters-settled.ts';
import { readRun } from '../state/read-run.ts';
import { readTask } from '../state/read-task.ts';
import type { TaskItem, TaskParts } from '../types.ts';
import { messageRefusal } from './message-refusal.ts';
import type { MessageRefusal } from './message-refusal.ts';
import { messageSent } from './message-sent.ts';
import type { MessageSent } from './message-sent.ts';
import { readNameFields } from './read-name-fields.ts';

// A task's message. The sender is the task that the call's cause names, so no task speaks as
// another, and a call with no task in its cause sends nothing.
export function buildSendTaskMessage(
  parts: TaskParts,
): Operation<TasksScope, z.infer<typeof sendTaskMessageInput>, MessageSent, MessageRefusal> {
  return {
    description:
      "Sends a message to another task or to the conversation, and returns the message's ID. Use it for what can't wait for your report, because your final answer reaches the conversation anyway. When you need an answer to go on, set asks to true and end your turn: you wake when the answer comes. The receiver reads it during its turn, or wakes for it. A task that starts fresh each time reads it at its next start, unless it works now. When you have passed many messages with none from {{ owner.name }}, the next one arrives without waking anyone.",
    toolName: 'tasks_message',
    input: sendTaskMessageInput,
    content: ['text'],
    output: messageSent,
    refusal: messageRefusal,
    describeRefusal: (refusal) => refusal.sentence,
    check: async (input, tx) => {
      const sender = await readSender(tx, tx.action);

      if (sender.kind === 'refused') {
        return sender;
      }

      if (input.asks === true && input.wake === false) {
        return invalid(
          ['wake'],
          'leave wake out when asks is true, because a question always wakes',
        );
      }

      const receiver = await readMessageReceiver(tx, parts, { from: sender.task, to: input.to });

      if (receiver.kind === 'between-starts' && input.asks === true) {
        return buildMessageRefusal('resting');
      }

      return receiver.kind === 'refused' ? receiver : undefined;
    },
    impact: (input, tx) => readMessageImpact(tx, parts, input.to),
    describe: async (input, tx) => ({
      sentence: input.to === CONVERSATION_ID ? 'Message the conversation' : 'Message a task',
      fields: [
        ...(input.to === CONVERSATION_ID ? [] : await readNameFields(tx, input.to)),
        { label: 'Message', value: input.text, edit: { path: ['text'], kind: 'text' } },
        ...(input.asks === true ? [{ label: 'Waits for an answer', value: 'Yes' }] : []),
      ],
    }),
    apply: async (tx, input) => {
      const sender = await readSender(tx, tx.action);

      if (sender.kind === 'refused') {
        return sender;
      }

      const sent = await writeTaskMessage(tx, parts, {
        from: sender.task,
        to: input.to,
        text: input.text,
        wake: input.wake !== false,
        asks: input.asks === true,
      });

      if (sent.kind === 'refused') {
        return refuse(sent.refusal);
      }

      if (input.asks === true) {
        await writeAsked(tx, sender.task, input.to);
      }

      // The task that started this one may have waited for it alone, and now waits no more.
      if (!sent.woke) {
        await writeStartersSettled(tx, parts, sender.task);
      }

      return done(sent);
    },
  };
}

type Sender =
  | { readonly kind: 'found'; readonly task: TaskItem }
  | { readonly kind: 'refused'; readonly refusal: MessageRefusal };

async function readSender(
  tx: ReadTx<TasksScope>,
  action: Pick<ActionOrigin, 'cause'>,
): Promise<Sender> {
  const taskID = action.cause.find((subject) => subject.type === TASK_SUBJECT_TYPE)?.id;
  const task = taskID === undefined ? null : await readTask(tx, taskID);

  return task?.state === 'open'
    ? { kind: 'found', task }
    : refuse({
        kind: 'sender-ended',
        sentence: 'Only a task that has not ended sends with this tool, so nixie sent nothing.',
      });
}

// Keeps whom the run waits for. The same one asked twice is one question, open since the first.
async function writeAsked(
  tx: ApplyTx<TasksScope, never>,
  task: TaskItem,
  asked: string,
): Promise<void> {
  const runID = tx.action.cause.find((subject) => subject.type === RUN_SUBJECT_TYPE)?.id;
  const run = runID === undefined ? null : await readRun(tx, runID);

  // A run that ended while a card waited hears no answer.
  if (run?.state !== 'open') {
    return;
  }

  await tx.append({
    kind: TASK_KINDS.asked,
    subject: { type: RUN_SUBJECT_TYPE, id: run.run_id },
    clear: { taskID: task.task_id, asked, messageKey: tx.action.id },
  });
}
