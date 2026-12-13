import type { JSONObject } from '@heynixie/log/records';
import { formatRecordedAt } from './format-recorded-at';
import type { LogEntry } from './read-log-page';

export function toEntryJSON(entry: LogEntry): JSONObject {
  return {
    eventID: String(entry.sequence),
    ...(entry.callSequence === undefined ? {} : { callEventID: String(entry.callSequence) }),
    ...(entry.heardChars === undefined
      ? {}
      : { heardChars: entry.heardChars, interrupted: entry.interrupted ?? false }),
    role: entry.role,
    recordedAt: formatRecordedAt(entry.recordedAt),
    text: entry.text,
    isCut: entry.isCut,
    ...(entry.isExpired === true ? { isExpired: true } : {}),
  };
}
