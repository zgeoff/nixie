const CLOCK_TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/u;

// HH:MM, 24-hour, with a leading zero.
export function parseClockTime(value: unknown): string | null {
  return typeof value === 'string' && CLOCK_TIME.test(value) ? value : null;
}
