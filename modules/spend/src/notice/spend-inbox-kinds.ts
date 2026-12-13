import { renderSpendWaitNotice } from '@heynixie/sessions/turn';
import type { InboxKind } from '@heynixie/tasks/inbox';
import { waitNoticeCodec } from '@heynixie/tasks/inbox';

// The inbox record of a wait on a spending limit, which the server adds when the spendStop section
// is set. The step that the clear resumes reads it, so it wakes no step of its own.
export const spendInboxKinds: readonly InboxKind[] = [
  {
    kind: waitNoticeCodec.kind,
    wakes: () => false,
    render: (record, context) => renderSpendWaitNotice(record, context.at, context.timeZone),
  },
];
