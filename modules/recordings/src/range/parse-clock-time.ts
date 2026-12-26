// M:SS or H:MM:SS. The tool's input has the same pattern, so a time that it takes is one that this
// reads.
export const CLOCK_TIME = /^(?:\d{1,2}:[0-5]\d:[0-5]\d|\d{1,3}:[0-5]\d)$/u;

// A position in a file written as M:SS or H:MM:SS, in seconds, or null for any other text.
export function parseClockTime(text: string): number | null {
  return CLOCK_TIME.test(text)
    ? text.split(':').reduce((seconds, part) => seconds * 60 + Number(part), 0)
    : null;
}
