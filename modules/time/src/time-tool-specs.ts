import type { JsonObject, Ref } from '@heynixie/core';

// A tool the model loop offers, which it answers by calling the named operation with the model's
// input as it is.
export interface TimeToolSpec {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: JsonObject;
  readonly operation: string;

  // The subjects a result copies words from: none, since the time is no one's words.
  readonly sources?: (value: unknown) => readonly Ref[];
}

export const TIME_TOOL_SPECS: readonly TimeToolSpec[] = [
  {
    name: 'time_now',
    operation: 'time.now',
    sources: () => [],
    description:
      'Returns the current time as utc, in ISO 8601, and as local, in ISO 8601 with its UTC ' +
      'offset, with the local weekday, timeZone, the IANA zone, and nowMs, the same moment in ' +
      'milliseconds since 1970-01-01T00:00Z. Call it whenever an answer depends on the date or ' +
      'the time, such as today, tomorrow, or how long until a time, and before you set a ' +
      'reminder. local uses the configured zone, which may not be where the owner is.',
    inputSchema: { type: 'object', additionalProperties: false, properties: {} },
  },
];
