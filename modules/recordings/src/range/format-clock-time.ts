const MINUTE_SECONDS = 60;
const HOUR_SECONDS = 3600;

// A position in a file or its length, as M:SS or H:MM:SS.
export function formatClockTime(seconds: number): string {
  const hours = Math.floor(seconds / HOUR_SECONDS);
  const minutes = Math.floor((seconds % HOUR_SECONDS) / MINUTE_SECONDS);
  const rest = String(seconds % MINUTE_SECONDS).padStart(2, '0');

  return hours === 0
    ? `${String(minutes)}:${rest}`
    : `${String(hours)}:${String(minutes).padStart(2, '0')}:${rest}`;
}
