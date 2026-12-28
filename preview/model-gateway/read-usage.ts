import { isRecord } from './is-record.ts';

type Fields = Readonly<Record<string, unknown>>;

export interface ReadUsage {
  readonly counts: ReturnType<typeof parseCounts>;
  readonly hasInput: boolean;
  readonly isFinal: boolean;
}

export function readUsage(fields: Fields, seen?: ReadonlySet<string>): ReadUsage {
  const hasInput = typeof fields['input_tokens'] === 'number' && (!seen || seen.has('start'));

  return {
    counts: parseCounts(fields),
    hasInput,
    isFinal:
      hasInput &&
      (seen ? seen.has('final') && seen.has('stop') : typeof fields['output_tokens'] === 'number'),
  };
}

function parseCounts(fields: Fields) {
  const cache = fields['cache_creation'];

  if (cache !== undefined && cache !== null && !isRecord(cache)) {
    return null;
  }

  const input = fields['input_tokens'] ?? 0;
  const output = fields['output_tokens'] ?? 0;
  const read = fields['cache_read_input_tokens'] ?? 0;
  const writes = fields['cache_creation_input_tokens'] ?? 0;
  const short = cache?.['ephemeral_5m_input_tokens'] ?? 0;
  const hour = cache?.['ephemeral_1h_input_tokens'] ?? 0;

  // A malformed count invalidates the report. Use the request bound for the entire reply.
  if (
    !isCount(input) ||
    !isCount(output) ||
    !isCount(read) ||
    !isCount(writes) ||
    !isCount(short) ||
    !isCount(hour)
  ) {
    return null;
  }

  if (cache === undefined || cache === null) {
    const keys = [
      'input_tokens',
      'output_tokens',
      'cache_read_input_tokens',
      'cache_creation_input_tokens',
    ];

    if (keys.every((key) => fields[key] === null || fields[key] === undefined)) {
      return null;
    }
  }

  // The total and the lifetime split can disagree. Charge any unclassified writes at one hour.
  return { input, output, read, short, hour: Math.max(writes, short + hour) - short };
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}
