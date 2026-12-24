import { refuse } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import type { MessageRefusal } from '../operations/message-refusal.ts';

export interface RefusedMessage {
  readonly kind: 'refused';
  readonly refusal: MessageRefusal;
}

// A refusal outlives a forget of the task it names, so it never holds the task's name.
export function buildMessageRefusal(
  reason: Exclude<MessageRefusal['kind'], 'sender-ended'>,
): RefusedMessage {
  const sentence = match(reason)
    .with('self', () => 'A task cannot message itself.')
    .with('not-found', () => 'No task has that ID. Check the ID with tasks_list.')
    .with(
      'ended',
      () => 'That task has ended and takes no messages; start a new task for more work',
    )
    .with(
      'resting',
      () =>
        'That task starts fresh each time, and none of its runs works now, so nothing would read the message. For a task you can talk to between runs, create an ongoing one.',
    )
    .exhaustive();

  return refuse({ kind: reason, sentence });
}
