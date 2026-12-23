const answerMs = 60_000;
const slowestBytesPerMs = 64;
const mostDoublings = 3;

// How long the upload of a file may take before the sender gives it up. The browser doesn't tell how
// much of a file went out, so a big file gets the time a slow connection needs. Each try that got no
// answer doubles that time, so a file on a slower one arrives in the end.
export function pickUploadLimit(bytes: number, failures: number): number {
  return (answerMs + bytes / slowestBytesPerMs) * 2 ** Math.min(failures, mostDoublings);
}
