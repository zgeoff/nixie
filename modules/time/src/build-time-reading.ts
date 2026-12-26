export interface TimeNowOutput {
  readonly utc: string;
  readonly local: string;
  readonly weekday: string;
  readonly timeZone: string;
  readonly nowMs: number;
}

export function buildTimeReading(nowMs: number, timeZone: string): TimeNowOutput {
  const now = new Date(nowMs);

  return {
    utc: now.toISOString(),
    local: formatLocalTime(now, timeZone),
    weekday: now.toLocaleDateString('en-US', { timeZone, weekday: 'long' }),
    timeZone,
    nowMs,
  };
}

function formatLocalTime(at: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    timeZoneName: 'longOffset',
  }).formatToParts(at);

  const pickPart = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((candidate) => candidate.type === type)?.value ?? '';

  // Intl's longOffset names UTC itself GMT, and every other offset GMT+hh:mm or GMT-hh:mm.
  const offset = pickPart('timeZoneName').replace(/^GMT$/u, 'GMT+00:00').replace(/^GMT/u, '');

  return (
    `${pickPart('year')}-${pickPart('month')}-${pickPart('day')}` +
    `T${pickPart('hour')}:${pickPart('minute')}:${pickPart('second')}${offset}`
  );
}
