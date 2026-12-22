import { formatMessageTime } from './format-message-time.ts';
import { pickMessageZone } from './pick-message-zone.ts';
import { splitDateParts } from './split-date-parts.ts';

export interface MessageWhen {
  readonly atMs: number;

  // The zone the message was written in, which any device may have sent, and when its device says it
  // was written.
  readonly zone?: string | undefined;
  readonly writtenAtMs?: number | undefined;
}

const LATE_AFTER_MS = 2 * 60_000;

// When the user's message was sent, with the time they typed it when it reached nixie long after, in
// v1's words.
export function formatMessageWhen(
  message: MessageWhen,
  defaultZone: string,
  nowMs: number,
): string {
  const zone = pickMessageZone(message.zone, defaultZone);
  const sent = formatMessageTime(message.atMs, zone, nowMs);
  const writtenAtMs = message.writtenAtMs;

  // A time after the arrival comes from a device whose clock runs fast.
  return writtenAtMs === undefined || message.atMs - writtenAtMs <= LATE_AFTER_MS
    ? sent
    : `typed ${formatTypedTime({ writtenAtMs, atMs: message.atMs, nowMs, zone })}, sent ${sent}`;
}

interface TypedTime {
  readonly writtenAtMs: number;
  readonly atMs: number;
  readonly nowMs: number;
  readonly zone: string;
}

function formatTypedTime(times: TypedTime): string {
  const zone = pickMessageZone(times.zone, 'UTC');
  const typed = splitDateParts(times.writtenAtMs, zone);
  const sent = splitDateParts(times.atMs, zone);
  const time = `${typed.hour}:${typed.minute}`;

  if (typed.year === sent.year && typed.month === sent.month && typed.day === sent.day) {
    return time;
  }

  const year = typed.year === splitDateParts(times.nowMs, zone).year ? '' : ` ${typed.year}`;

  return `${typed.weekday} ${typed.day} ${typed.month}${year}, ${time}`;
}
