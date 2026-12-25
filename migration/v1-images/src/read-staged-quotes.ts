import type { EventLog } from '@heynixie/events';
import type { ReadTransaction } from '@heynixie/storage';
import { z } from 'zod';
import type { V1ImagesSource } from './types.ts';

// The v1 records that repeat the name or the prompt of each image, by its v1 ID: the results of the
// tools that read images back, and each call that names one. A call that v1 refused has no image in
// its result, so its input says which one it named.
export async function readStagedQuotes(
  tx: ReadTransaction,
  log: EventLog,
  source: V1ImagesSource,
  eventIDOf: (sequence: number) => string,
): Promise<ReadonlyMap<string, readonly number[]>> {
  const quotes = new Map<string, number[]>();

  // A call can hold the UUID from before v1 had short IDs.
  const imageIDs = new Map(source.images.map((image) => [image.uuid, image.imageID]));

  for (const call of source.quotingCalls) {
    const quoted = call.result === null ? [] : await readQuoted(tx, log, eventIDOf(call.result));
    const named = call.isNaming ? await readNamed(tx, log, eventIDOf(call.sequence)) : [];

    const sequences = [
      ...(call.isNaming ? [call.sequence] : []),
      ...(call.result === null ? [] : [call.result]),
    ];

    for (const imageID of new Set([...quoted, ...named].map((id) => imageIDs.get(id) ?? id))) {
      quotes.set(imageID, [...(quotes.get(imageID) ?? []), ...sequences]);
    }
  }

  return quotes;
}

const listedImage = z.object({ image: z.string() });

const quotedResult = z.object({
  image: z.string().optional(),
  images: z.array(listedImage).optional(),
});

const resultPayload = z.object({ fields: z.object({ result: quotedResult }) });

async function readQuoted(
  tx: ReadTransaction,
  log: EventLog,
  eventID: string,
): Promise<readonly string[]> {
  const read = await log.readPayload(tx, eventID);

  const payload = read.kind === 'present' ? read.payload : null;
  const parsed = resultPayload.safeParse(payload);

  if (!parsed.success) {
    return [];
  }

  const result = parsed.data.fields.result;

  return [
    ...(result.image === undefined ? [] : [result.image]),
    ...(result.images ?? []).map((listed) => listed.image),
  ];
}

const callPayload = z.object({ fields: z.object({ input: listedImage }) });

async function readNamed(
  tx: ReadTransaction,
  log: EventLog,
  eventID: string,
): Promise<readonly string[]> {
  const read = await log.readPayload(tx, eventID);

  const payload = read.kind === 'present' ? read.payload : null;
  const parsed = callPayload.safeParse(payload);

  return parsed.success ? [parsed.data.fields.input.image] : [];
}
