import { isRecord } from './is-record.ts';
import type { Fields } from './types.ts';

interface WriteSplit {
  reportedHour: number;
  reclassifiedShort: number;
}

interface PromptBounds extends WriteSplit {
  hasInput: boolean;
  counts: ReturnType<typeof parseCounts>;
  decreased: boolean;
  total: number;
  input: number;
  read: number;
  output: number;
  current: { creation: number; short: number; hour: number };
  writes: number;
}

export function readUsage(fields: Fields, seen?: ReadonlySet<string>, previous?: PromptBounds) {
  const hasInput = typeof fields['input_tokens'] === 'number' && (!seen || seen.has('start'));
  const cache = fields['cache_creation'];
  const split: Fields = isRecord(cache) ? cache : {};
  const input = pickCount(fields['input_tokens'], previous?.input);
  const read = pickCount(fields['cache_read_input_tokens'], previous?.read);
  const output = pickCount(fields['output_tokens'], previous?.output);
  const creation = pickCount(fields['cache_creation_input_tokens'], previous?.current.creation);
  const short = pickCount(split['ephemeral_5m_input_tokens'], previous?.current.short);
  const hour = pickCount(split['ephemeral_1h_input_tokens'], previous?.current.hour);
  const currentWrites = Math.max(creation, short + hour);
  const writes = Math.max(previous?.writes ?? 0, currentWrites);
  const reportedHour = Math.max(previous?.reportedHour ?? 0, hour);
  const total = Math.max(previous?.total ?? 0, input + read + currentWrites);

  const reclassified =
    previous?.hasInput === true &&
    previous.counts !== null &&
    previous.current.creation === previous.current.short + previous.current.hour &&
    currentWrites === 0 &&
    input - previous.input === previous.current.creation &&
    read === previous.read;

  const movedShort = reclassified ? previous.current.short : 0;
  const reclassifiedShort = Math.max(previous?.reclassifiedShort ?? 0, movedShort);
  const counts = parseCounts(fields, total, writes, { reportedHour, reclassifiedShort });

  const decreased =
    previous !== undefined &&
    (previous.decreased ||
      input < previous.input ||
      read < previous.read ||
      output < previous.output ||
      (creation < previous.current.creation && (!reclassified || counts === null)) ||
      (short !== 0 && short < previous.current.short) ||
      (hour !== 0 && hour < previous.current.hour));

  return {
    counts: decreased ? null : counts,
    decreased,
    input,
    read,
    output: Math.max(previous?.output ?? 0, output),
    current: { creation, short, hour },
    writes,
    reportedHour,
    reclassifiedShort,
    total,
    hasInput,
    isFinal:
      hasInput &&
      (seen ? seen.has('final') && seen.has('stop') : typeof fields['output_tokens'] === 'number'),
  };
}

function parseCounts(fields: Fields, total: number, totalWrites: number, split: WriteSplit) {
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
  const knownShort = Math.max(short, split.reclassifiedShort);
  const billedHour = Math.max(split.reportedHour, totalWrites - knownShort);
  const remaining = total - totalWrites;
  const billedInput = Math.min(input, remaining);

  return {
    input: billedInput,
    output,
    read: Math.min(read, remaining - billedInput),
    short: totalWrites - billedHour,
    hour: billedHour,
  };
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function pickCount(value: unknown, fallback = 0): number {
  return isCount(value) ? value : fallback;
}
