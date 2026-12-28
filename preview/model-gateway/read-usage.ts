import { isRecord } from './is-record.ts';
import type { Fields } from './types.ts';

interface PromptBounds {
  total: number;
  input: number;
  read: number;
  output: number;
  current: { creation: number; short: number; hour: number };
  writes: number;
  reportedHour: number;
}

export function readUsage(fields: Fields, seen?: ReadonlySet<string>, previous?: PromptBounds) {
  const hasInput = typeof fields['input_tokens'] === 'number' && (!seen || seen.has('start'));
  const cache = fields['cache_creation'];
  const split: Fields = isRecord(cache) ? cache : {};
  const input = pickCount(fields['input_tokens'], previous?.input);
  const read = pickCount(fields['cache_read_input_tokens'], previous?.read);
  const output = Math.max(previous?.output ?? 0, pickCount(fields['output_tokens']));
  const creation = pickCount(fields['cache_creation_input_tokens'], previous?.current.creation);
  const short = pickCount(split['ephemeral_5m_input_tokens'], previous?.current.short);
  const hour = pickCount(split['ephemeral_1h_input_tokens'], previous?.current.hour);
  const currentWrites = Math.max(creation, short + hour);
  const writes = Math.max(previous?.writes ?? 0, currentWrites);
  const reportedHour = Math.max(previous?.reportedHour ?? 0, hour);
  const counts = parseCounts(fields, writes, reportedHour);

  return {
    counts: seen?.has('decreasing-usage') === true ? null : counts,
    input,
    read,
    output,
    current: { creation, short, hour },
    writes,
    reportedHour,
    total: Math.max(previous?.total ?? 0, input + read + currentWrites),
    hasInput,
    isFinal:
      hasInput &&
      (seen ? seen.has('final') && seen.has('stop') : typeof fields['output_tokens'] === 'number'),
  };
}

function pickCount(value: unknown, fallback = 0): number {
  return isCount(value) ? value : fallback;
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function parseCounts(fields: Fields, totalWrites: number, reportedHour: number) {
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
  const billedHour = Math.max(reportedHour, totalWrites - short);

  return { input, output, read, short: totalWrites - billedHour, hour: billedHour };
}
