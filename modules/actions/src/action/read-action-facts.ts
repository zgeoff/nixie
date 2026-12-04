import type { JSONObject, Log, LogRecord } from '@heynixie/log/records';
import { readRecords } from '@heynixie/log/records';
import { z } from 'zod';
import type { ActionRow } from '../types';
import { isJSONObject } from './is-json-object';

// What an action's own records say about it, for a card that shows it
export interface ActionFacts {
  readonly effects: readonly string[];

  // empty when a forget removed the arguments or the destinations
  readonly destinations: readonly string[];
  readonly fields: Readonly<Record<string, string>>;
}

export async function readActionFacts(
  log: Log,
  row: Pick<ActionRow, 'queued_sequence' | 'call_sequence'>,
): Promise<ActionFacts> {
  const sequences = [row.queued_sequence, row.call_sequence].filter(
    (sequence) => sequence !== null,
  );

  const records = await readRecords(log, { afterSequence: 0, sequences, limit: sequences.length });

  const bySequence = new Map(records.map((entry) => [entry.record.sequence, entry.record]));

  const queued = bySequence.get(row.queued_sequence);
  const call = row.call_sequence === null ? undefined : bySequence.get(row.call_sequence);

  return {
    effects: readEffects(queued),
    destinations: readDestinations(call),
    fields: readFields(queued),
  };
}

function readEffects(queued: LogRecord | undefined): readonly string[] {
  const parsed = z.string().array().safeParse(queued?.payload['effects']);

  return parsed.success ? parsed.data : [];
}

const destinationsSchema = z.object({ value: z.string() }).array();

function readDestinations(call: LogRecord | undefined): readonly string[] {
  if (call === undefined || call.erasable.status !== 'readable') {
    return [];
  }

  const parsed = destinationsSchema.safeParse(call.erasable.fields['destinations']);

  return parsed.success ? parsed.data.map((destination) => destination.value) : [];
}

function readFields(queued: LogRecord | undefined): Readonly<Record<string, string>> {
  if (queued === undefined || queued.erasable.status !== 'readable') {
    return {};
  }

  const args = queued.erasable.fields['arguments'];

  return isJSONObject(args) ? toFieldTexts(args) : {};
}

function toFieldTexts(args: JSONObject): Readonly<Record<string, string>> {
  return Object.fromEntries(
    Object.entries(args).map(([name, value]) => [
      name,
      typeof value === 'string' ? value : JSON.stringify(value),
    ]),
  );
}
