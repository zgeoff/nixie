import { z } from 'zod';
import type { SecretScrub } from '../types.ts';

// Every token of an answer, before anything reads it, so no error repeats one.
export function addTokens(scrub: SecretScrub, body: unknown): void {
  const tokens = z.record(z.string(), z.unknown()).safeParse(body).data ?? {};

  for (const name of ['access_token', 'refresh_token', 'id_token']) {
    const value = tokens[name];

    if (typeof value === 'string') {
      scrub.add(value);
    }
  }
}
