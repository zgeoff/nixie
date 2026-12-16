import invariant from 'tiny-invariant';

// The idle clock's words, as v1 wrote them: the owner's local time on a 24-hour clock.
export function formatClockText(nowMs: number, zone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(nowMs);

  const hour = parts.find((part) => part.type === 'hour')?.value;
  const minute = parts.find((part) => part.type === 'minute')?.value;

  invariant(hour !== undefined && minute !== undefined, 'the time has no hour or minute');

  return `It's ${hour}:${minute}.`;
}
