import { readMessageTimeZone } from '@heynixie/connectors/time';
import type { Log, LogRecord } from '@heynixie/log/records';
import { formatMessageTime } from '../message/format-message-time';
import type { MessageTimeOptions } from '../types';
import { renderSpendWaitNotice } from './render-spend-wait-notice';

// The opening's lines for wait notices past the batch, each as the batch would show it, so the
// model reads one notice under one ID whichever path told it.
export async function readWaitPreamble(
  log: Pick<Log, 'writer'>,
  records: readonly LogRecord[],
  times: MessageTimeOptions,
): Promise<string | null> {
  if (records.length === 0) {
    return null;
  }

  const messageZone = await readMessageTimeZone(log);

  const zone = messageZone ?? times.defaultZone;

  return records
    .map((record) =>
      renderSpendWaitNotice(record, formatMessageTime(record.recordedAt, zone, times), zone),
    )
    .join('\n\n');
}
