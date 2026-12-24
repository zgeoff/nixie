const CLOCK_TIME =
  /^(?:(?<hours>\d{1,2}):(?<hourMinutes>[0-5]\d):(?<hourSeconds>[0-5]\d)|(?<minutes>\d{1,3}):(?<seconds>[0-5]\d))$/u;

// A position in a file written as M:SS or H:MM:SS, in seconds, or null for any other text.
export function parseClockTime(text: string): number | null {
  const parts = CLOCK_TIME.exec(text)?.groups;

  if (parts === undefined) {
    return null;
  }

  return parts['hours'] === undefined
    ? Number(parts['minutes']) * 60 + Number(parts['seconds'])
    : Number(parts['hours']) * 3600 +
        Number(parts['hourMinutes']) * 60 +
        Number(parts['hourSeconds']);
}
