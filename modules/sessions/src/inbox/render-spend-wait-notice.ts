import type { LogRecord } from '@heynixie/log/records';
import { waitNoticeCodec } from '@heynixie/tasks/inbox';
import { renderSystemMessage } from '@heynixie/wire/text';
import { formatHold } from '../message/format-hold';

// The notice's short ID doubles as its block ID, so every render of one notice is the same text.
// A known block ID is safe here: nixie writes the whole body, so no outside text can close it.
export function renderSpendWaitNotice(record: LogRecord, at: string, timeZone = 'UTC'): string {
  const notice = waitNoticeCodec.decode(record.payload);

  return renderSystemMessage(
    {
      type: 'status',
      at,
      body: `[${notice.shortID}] ${formatHold(notice.sinceMs, notice.untilMs, timeZone)}`,
    },
    notice.shortID,
  );
}
