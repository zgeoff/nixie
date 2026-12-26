import { parseStored } from '@heynixie/kernel';
import type { ReadTx } from '@heynixie/kernel';
import type { z } from 'zod';
import type { CodingScope } from '../types.ts';

// What an event of a session keeps sealed, or null once a forget erased it.
export async function readKeptWords<Shape extends z.ZodRawShape>(
  tx: Pick<ReadTx<CodingScope>, 'readPayload'>,
  eventID: string,
  shape: z.ZodObject<Shape>,
): Promise<z.output<z.ZodObject<Shape>> | null> {
  const read = await tx.readPayload(eventID);

  return read.kind === 'present' ? parseStored('coding.kept', shape, read.payload) : null;
}
