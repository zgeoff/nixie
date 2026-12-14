import type { LogRecord } from '@heynixie/log/records';
import { readRecords } from '@heynixie/log/records';
import { modelTurnEndedCodec } from '@heynixie/models';
import { writeInboxRecords } from '@heynixie/tasks/inbox';
import type { TasksContext } from '@heynixie/tasks/task';
import { createConversationTask } from '@heynixie/tasks/task';
import invariant from 'tiny-invariant';
import { runNextStep } from './run-next-step';

// Leaves the record that a finished turn of the conversation writes, through the step commit that
// writes it, and returns it.
export async function seedTurnEnded(context: TasksContext): Promise<LogRecord> {
  await createConversationTask(context);

  await writeInboxRecords(context, [
    {
      kind: 'owner_message',
      definitions: context.definitions(),
      thread: 'conversation',
      erasable: { text: 'Is anyone there?' },
    },
  ]);

  await runNextStep(context, () =>
    Promise.resolve({
      next: 'wait' as const,
      acknowledged: [],
      sessionBoundary: null,
      records: [
        {
          kind: modelTurnEndedCodec.kind,
          definitions: context.definitions(),
          payload: modelTurnEndedCodec.encode({
            model: 'sample',
            profile: 'direct',
            outcome: 'finished',
            stopReason: 'end_turn',
            turns: 1,
            inputTokens: 0,
            outputTokens: 0,
            cacheReadTokens: 0,
            cacheWriteTokens: 0,
            pinnedCore: [],
            retrieved: [],
            invalidatedThrough: 0,
          }),
        },
      ],
    }),
  );

  const entries = await readRecords(context.log, { afterSequence: 0, kinds: ['model.turn_ended'] });

  const record = entries.at(-1)?.record;

  invariant(record, 'the turn end wrote no record');

  return record;
}
