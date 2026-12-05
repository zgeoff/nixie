import type { ConsentCheck, DecisionInputs, JSONObject, Log } from '@heynixie/log/records';
import { JSON_OBJECT_SCHEMA, readRecords } from '@heynixie/log/records';
import type { CallDestination } from '@heynixie/policy/rules';
import { toolCalledCodec } from '@heynixie/tools/records';
import { z } from 'zod';

// What a tool_called record holds that the decision point reads again.
export interface StoredCall {
  readonly callID: string;

  // the sequence of the call's own record
  readonly sequence: number;
  readonly thread: string | null;
  readonly tool: string;
  readonly input: JSONObject;
  readonly destinations: readonly CallDestination[];
  readonly inputs: DecisionInputs;

  // the consent answer the call recorded, because the consent checker is a model
  readonly consentCheck: ConsentCheck | null;

  // what the lift that allowed the call charged, which stood in for the call's amount argument
  readonly liftAmountMicros: number | null;
}

const erasableSchema = z.object({
  input: JSON_OBJECT_SCHEMA,
  destinations: z.object({ value: z.string(), replyTarget: z.boolean() }).array().default([]),
});

// Null for a record that cannot be decided again: one from before the full decision point holds no
// inputs, and a forget shreds the input and the destinations.
export async function readStoredCall(log: Log, sequence: number): Promise<StoredCall | null> {
  const [entry] = await readRecords(log, { afterSequence: sequence - 1, limit: 1 });

  const record = entry?.record;
  const inputs = record?.decision?.inputs;

  if (
    record === undefined ||
    record.kind !== 'tool_called' ||
    inputs === undefined ||
    record.erasable.status !== 'readable'
  ) {
    return null;
  }

  const erasable = erasableSchema.parse(record.erasable.fields);
  const called = toolCalledCodec.decode(record.payload);

  return {
    callID: called.callID,
    sequence,
    thread: record.thread,
    tool: called.tool,
    input: erasable.input,
    destinations: erasable.destinations,
    inputs,
    consentCheck: record.decision?.consentCheck ?? null,
    liftAmountMicros: record.decision?.lift?.amountMicros ?? null,
  };
}
