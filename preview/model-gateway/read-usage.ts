import { isRecord } from './is-record.ts';
import type { Fields } from './types.ts';

interface PromptBounds {
  writes: number;
  total: number;
}

export function readUsage(fields: Fields, seen?: ReadonlySet<string>, previous?: PromptBounds) {
  const hasInput = typeof fields['input_tokens'] === 'number' && (!seen || seen.has('start'));
  const previousWrites = previous?.writes ?? 0;
  const counts = parseCounts(fields, previousWrites);
  const writes = counts ? counts.short + counts.hour : previousWrites;
  const total = counts ? counts.input + counts.read + writes : 0;

  return {
    counts: seen?.has('decreasing-usage') === true ? null : counts,
    writes,
    total: Math.max(previous?.total ?? 0, total),
    hasInput,
    isFinal:
      hasInput &&
      (seen ? seen.has('final') && seen.has('stop') : typeof fields['output_tokens'] === 'number'),
  };
}

function parseCounts(fields: Fields, previousWrites: number) {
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

  // A zero can reclassify writes. Keep the total across lifetimes and price any remainder at one hour.
  const totalWrites = Math.max(previousWrites, writes, short + hour);

  return { input, output, read, short, hour: totalWrites - short };
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}
