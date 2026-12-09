import { scrubMarkedBytes, scrubMarkedText } from '@heynixie/egress/credential';
import type { MarkedForm } from '@heynixie/egress/credential';
import { scrubJSONObject } from './scrub-json-object';
import type { Settled } from './types';

// Cuts each guarded value out of a settled result, in its content, its reply and its attachments,
// and leaves the value's marker in its place so the model sees what was cut. The forms come from
// one builder, with the minimum length applied.
export function removeGuardedValues(settled: Settled, values: readonly MarkedForm[]): Settled {
  if (values.length === 0) {
    return settled;
  }

  const scrub = (text: string): string => scrubMarkedText(text, values);

  const reply =
    settled.reply.kind === 'text'
      ? { ...settled.reply, text: scrub(settled.reply.text) }
      : { ...settled.reply, result: scrubJSONObject(settled.reply.result, scrub) };

  const attachments = settled.attachments?.map((bytes) => scrubAttachment(bytes, values));

  return {
    ...settled,
    content: scrubJSONObject(settled.content, scrub),
    reply,
    ...(attachments === undefined ? {} : { attachments }),
  };
}

function scrubAttachment(
  bytes: Uint8Array<ArrayBuffer>,
  values: readonly MarkedForm[],
): Uint8Array<ArrayBuffer> {
  const scrubbed = scrubMarkedBytes(bytes, values);

  return scrubbed === bytes ? bytes : Uint8Array.from(scrubbed);
}
