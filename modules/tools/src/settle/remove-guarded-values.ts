import { scrubMarkedBytes, scrubMarkedText } from '@heynixie/egress/credential';
import type { MarkedForm } from '@heynixie/egress/credential';
import type { JSONObject, JSONValue } from '@heynixie/log/records';
import type { Settled } from './types';

// Cuts each guarded value out of a settled result, in its content, its reply and its attachments,
// and leaves the value's marker in its place so the model sees what was cut. The forms come from
// one builder, with the minimum length applied.
export function removeGuardedValues(settled: Settled, values: readonly MarkedForm[]): Settled {
  if (values.length === 0) {
    return settled;
  }

  const reply =
    settled.reply.kind === 'text'
      ? { ...settled.reply, text: scrubMarkedText(settled.reply.text, values) }
      : { ...settled.reply, result: scrubObject(settled.reply.result, values) };

  const attachments = settled.attachments?.map((bytes) => scrubAttachment(bytes, values));

  return {
    ...settled,
    content: scrubObject(settled.content, values),
    reply,
    ...(attachments === undefined ? {} : { attachments }),
  };
}

function scrubObject(object: JSONObject, values: readonly MarkedForm[]): JSONObject {
  return Object.fromEntries(
    Object.entries(object).map(([key, value]) => [
      scrubMarkedText(key, values),
      scrubValue(value, values),
    ]),
  );
}

function scrubValue(value: JSONValue, values: readonly MarkedForm[]): JSONValue {
  if (typeof value === 'string') {
    return scrubMarkedText(value, values);
  }

  if (isJSONArray(value)) {
    return value.map((item) => scrubValue(item, values));
  }

  return value !== null && typeof value === 'object' ? scrubObject(value, values) : value;
}

function isJSONArray(value: JSONValue): value is readonly JSONValue[] {
  return Array.isArray(value);
}

function scrubAttachment(
  bytes: Uint8Array<ArrayBuffer>,
  values: readonly MarkedForm[],
): Uint8Array<ArrayBuffer> {
  const scrubbed = scrubMarkedBytes(bytes, values);

  return scrubbed === bytes ? bytes : Uint8Array.from(scrubbed);
}
