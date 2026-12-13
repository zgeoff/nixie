import type { MemoryItem, MessageTimeOptions } from '../types';
import { formatMemoryDay } from '../utils/format-memory-day';

export function formatMemoryDates(
  item: Pick<MemoryItem, 'recordedAt' | 'firstRecordedAtMs'>,
  options: MessageTimeOptions,
): string {
  const current = formatMemoryDay(item.recordedAt, options);

  if (item.firstRecordedAtMs === undefined) {
    return current;
  }

  const first = formatMemoryDay(item.firstRecordedAtMs, options);

  return first === current ? first : `${first} · edited ${current}`;
}
