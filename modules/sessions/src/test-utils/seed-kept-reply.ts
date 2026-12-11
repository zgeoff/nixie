import type { LogRecord } from '@heynixie/log/records';
import { modelReplyCodec } from '@heynixie/models';
import type { StartedClaim, TasksContext } from '@heynixie/tasks/task';
import invariant from 'tiny-invariant';
import type { StepWriter } from '../loop/types';
import { writeLoopAnswer } from '../loop/write-loop-answer';
import { writeRequestStart } from '../loop/write-request-start';
import { buildMockLoopAnswer } from './build-mock-loop-answer';

export interface KeptReplyInput {
  // the claimed step of the thread that answers
  readonly claim: StartedClaim;
  readonly thread: string;
  readonly text: string;
}

export async function seedKeptReply(
  context: Pick<TasksContext, 'clock' | 'log' | 'definitions'>,
  input: KeptReplyInput,
): Promise<LogRecord> {
  const loop: StepWriter = {
    step: {
      run: { model: { model: 'claude-test-1', profile: 'loop-test' }, context },
      input: { ...input.claim, taskID: input.thread },
    },
    records: [],
  };

  const request = await writeRequestStart(loop, {
    purpose: 'turn',
    inputHash: 'a1'.repeat(32),
    inputBytes: 0,
  });

  const answer = buildMockLoopAnswer(input.text);

  const written = await writeLoopAnswer(loop, {
    request,
    frame: { ...answer, request },
    estimate: answer.usage,
  });

  const reply = written?.find((record) => record.kind === modelReplyCodec.kind);

  invariant(reply, 'the answer stored no model.reply record');

  return reply;
}
