import { operation } from '@heynixie/core';
import type { Operation } from '@heynixie/core';
import { TASK_SUBJECT_TYPE } from '../constants.ts';
import { parseInboxInput } from '../inputs/parse-inbox-input.ts';
import { readEventText } from '../state/read-event-text.ts';
import { readTaskRow } from '../state/read-task-row.ts';
import type { InboxInput, InboxOutput } from '../types.ts';

// Each run's one message is the brief, from the owner's side, since the assistant wrote it for the
// owner. A job's task gets it again with each run, after the runs before it. Its copy in the
// transcript copies the task, so forgetting the task erases it.
export function buildReadInbox(): Operation<InboxInput, InboxOutput> {
  return operation<InboxInput, InboxOutput>({
    parse: parseInboxInput,
    run(tx, input) {
      const row = readTaskRow(tx, input.taskID);

      if (row === null || row.state !== 'running') {
        return { kind: 'ended' };
      }

      if (input.afterMessageID === row.run_event_id) {
        return { kind: 'messages', messages: [] };
      }

      return {
        kind: 'messages',
        messages: [
          {
            messageID: row.run_event_id,
            atMs: row.run_at_ms,
            from: 'owner',
            text: readEventText(tx, row.started_event_id, 'brief'),
            source: { type: TASK_SUBJECT_TYPE, id: row.task_id },
          },
        ],
      };
    },
  });
}
