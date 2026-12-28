import { isRecord } from './is-record.ts';
import type { Fields } from './types.ts';

interface PromptBounds {
  writes: number;
  reportedHour: number;
  total: number;
}

export function readUsage(fields: Fields, seen?: ReadonlySet<string>, previous?: PromptBounds) {
  const hasInput = typeof fields['input_tokens'] === 'number' && (!seen || seen.has('start'));
  const previousWrites = previous?.writes ?? 0;
  const parsed = parseCounts(fields, previous);
  const counts = parsed?.counts ?? null;
  const writes = counts ? counts.short + counts.hour : previousWrites;
  const total = counts ? counts.input + counts.read + writes : 0;

  return {
    counts: seen?.has('decreasing-usage') === true ? null : counts,
    writes,
    reportedHour: parsed?.reportedHour ?? previous?.reportedHour ?? 0,
    total: Math.max(previous?.total ?? 0, total),
    hasInput,
    isFinal:
      hasInput &&
      (seen ? seen.has('final') && seen.has('stop') : typeof fields['output_tokens'] === 'number'),
  };
}

function parseCounts(fields: Fields, previous?: PromptBounds) {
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

  // A later split can explain unclassified writes, but a zero cannot erase a reported hour count.
  const totalWrites = Math.max(previous?.writes ?? 0, writes, short + hour);
  const reportedHour = Math.max(previous?.reportedHour ?? 0, hour);
  const billedHour = Math.max(reportedHour, totalWrites - short);

  return {
    counts: { input, output, read, short: totalWrites - billedHour, hour: billedHour },
    reportedHour,
  };
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}
