import { z } from 'zod';

const askKeys = z.array(z.string());

// The keys of the messages with one question, as its row keeps them.
export function parseAskKeys(column: string): readonly string[] {
  return askKeys.parse(JSON.parse(column));
}
