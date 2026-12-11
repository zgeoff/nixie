import type { LogRecord } from '@heynixie/log/records';
import { writeRecords } from '@heynixie/log/records';
import type { TasksContext } from '@heynixie/tasks/task';
import invariant from 'tiny-invariant';
import { buildKeptReply } from '../loop/build-kept-reply';

export interface KeptReplyInput {
  readonly thread: string;
  readonly text: string;
}

// Writes the reply a loop step keeps with its answer, without the step's lease, cut and message.
export async function seedKeptReply(
  context: Pick<TasksContext, 'log' | 'definitions'>,
  input: KeptReplyInput,
): Promise<LogRecord> {
  const reply = buildKeptReply({
    model: { model: 'claude-test-1', profile: 'loop-test' },
    messageID: 'loop-request-1',
    runID: `${input.thread}:1@1`,
    definitions: context.definitions(),
    text: input.text,
  });

  const [record] = await writeRecords(context.log, [{ ...reply, thread: input.thread }]);

  invariant(record, 'the log wrote no model.reply record');

  return record;
}
