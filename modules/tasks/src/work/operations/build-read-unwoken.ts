import { done, field } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { MESSAGE_SUBJECT_TYPE, READS_TASKS } from '../../constants.ts';
import { toSubjectID } from '../../to-subject-id.ts';
import type { TasksScope } from '../../types.ts';

const MOST_MESSAGES = 200;

const readUnwokenInput = z.strictObject({
  messageIDs: z.array(field.id(MESSAGE_SUBJECT_TYPE)).max(MOST_MESSAGES),
});

const readUnwokenOutput = z.object({ unwoken: z.array(field.id(MESSAGE_SUBJECT_TYPE)) });

// Which of the messages that a page shows woke nobody.
export function buildReadUnwoken(): Operation<
  TasksScope,
  z.infer<typeof readUnwokenInput>,
  z.infer<typeof readUnwokenOutput>
> {
  return {
    description: 'Reads which of these messages between tasks did not wake their reader.',
    input: readUnwokenInput,
    content: [],
    output: readUnwokenOutput,
    impact: () => READS_TASKS,
    describe: () => ({ sentence: 'Read which messages woke nobody', fields: [] }),
    apply: async (tx, input) => {
      const rows = await tx.db
        .selectFrom('tasks_unwoken')
        .select('message_id')
        .where('message_id', 'in', input.messageIDs)
        .execute();

      return done({
        unwoken: rows.map((row) => toSubjectID(row.message_id, MESSAGE_SUBJECT_TYPE)),
      });
    },
  };
}
