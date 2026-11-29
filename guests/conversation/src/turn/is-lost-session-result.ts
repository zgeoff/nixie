const missingSessionPrefix = 'No conversation found with session ID';

// A resume at a boundary that a compaction left out, and a resume that the CLI refuses because it
// would drop a turn, fail the same way on every try.
const droppedTurnPrefixes = [
  'No message found with message.uuid of:',
  'Resume rejected by --resume-drops-turn:',
];

export interface FailedResult {
  readonly subtype: string;
  readonly errors: readonly string[];
}

export function isLostSessionResult(result: FailedResult): boolean {
  return result.errors.some(
    (text) =>
      text.startsWith(missingSessionPrefix) ||
      (result.subtype === 'error_during_execution' &&
        droppedTurnPrefixes.some((prefix) => text.startsWith(prefix))),
  );
}
