import type { JsonObject } from '@heynixie/kernel';
import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { itemBodySchema } from './build-memory-items.ts';
import type { StoredBody } from './build-memory-items.ts';

const storedVersion = z.object({ body: itemBodySchema });

export function parseItemBody(eventKind: string, payload: JsonObject): StoredBody {
  return parseStored(eventKind, storedVersion, payload).body;
}
