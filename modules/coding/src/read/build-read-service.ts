import { done } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { CHANGES_CODING } from '../constants.ts';
import { readService } from '../state/read-service.ts';
import type { CodingParts, CodingScope } from '../types.ts';

const connected = z.object({
  url: z.string(),
  within: z.string().nullable(),
  targets: z.array(z.string()),
  agent: z.string().nullable(),
  principal: z.string(),
  keyRefused: z.string().nullable(),
});

const serviceOutput = z.object({
  // Whether this nixie has a way to a coding service at all.
  canConnect: z.boolean(),
  service: connected.nullable(),
});

// The Coding page's own read.
export function buildReadService(
  parts: Pick<CodingParts, 'service'>,
): Operation<CodingScope, Record<string, never>, z.output<typeof serviceOutput>> {
  return {
    description: 'Reads which coding service is connected, and whether it takes its key.',
    input: z.strictObject({}),
    output: serviceOutput,
    impact: () => ({ ...CHANGES_CODING, changesData: false }),
    describe: () => ({ sentence: 'Read the coding service', fields: [] }),
    apply: async (tx) => {
      const service = await readService(tx);

      return done({
        canConnect: parts.service !== null,
        service:
          service === null
            ? null
            : {
                url: service.url,
                within: service.within,
                targets: [...service.targets],
                agent: service.agent,
                principal: service.principal,
                keyRefused: service.keyRefused,
              },
      });
    },
  };
}
