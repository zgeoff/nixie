import { operation } from '@heynixie/core';
import type { Operation } from '@heynixie/core';
import { TASK_SUBJECT_TYPE } from '../constants.ts';
import { parseInboxInput } from '../inputs/parse-inbox-input.ts';
import { readEventText } from '../state/read-event-text.ts';
import { readTaskRow } from '../state/read-task-row.ts';
import type { InboxInput, InboxOutput } from '../types.ts';

// A task's one message is its brief, from the owner's side, since the assistant wrote it for the
// owner. Its copy in the transcript copies the task, so forgetting the task erases it.
export function buildReadInbox(): Operation<InboxInput, InboxOutput> {
  return operation<InboxInput, InboxOutput>({
    parse: parseInboxInput,
    run(tx, input) {
      const row = readTaskRow(tx, input.taskID);

      if (row === null || row.state !== 'running') {
        return { kind: 'ended' };
      }

      if (input.afterMessageID !== null) {
        return { kind: 'messages', messages: [] };
      }

      return {
        kind: 'messages',
        messages: [
          {
            messageID: row.started_event_id,
            atMs: row.created_at_ms,
            from: 'owner',
            text: readEventText(tx, row.started_event_id, 'brief'),
            source: { type: TASK_SUBJECT_TYPE, id: row.task_id },
          },
        ],
      };
    },
  });
}
