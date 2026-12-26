import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import {
  CHANGES_CODING,
  CODING_KINDS,
  SERVICE_SUBJECT_TYPE,
  SESSION_SUBJECT_TYPE,
} from '../constants.ts';
import { writeCodingEvent } from '../record/write-coding-event.ts';
import { readFollowed } from '../state/read-followed.ts';
import { readService } from '../state/read-service.ts';
import type { CodingParts, CodingScope } from '../types.ts';

const disconnectOutput = z.object({ letGo: z.int() });
const disconnectRefusal = z.object({ kind: z.literal('no-service') });

// Its key goes in this commit. The sessions run on in the service, and nixie follows none of them.
export function buildDisconnect(
  parts: Pick<CodingParts, 'keys'>,
): Operation<
  CodingScope,
  Record<string, never>,
  z.output<typeof disconnectOutput>,
  z.output<typeof disconnectRefusal>
> {
  return {
    description:
      'Disconnects the coding service, erases its key and lets go of each session. The sessions keep running in the service.',
    input: z.strictObject({}),
    output: disconnectOutput,
    refusal: disconnectRefusal,
    describeRefusal: () => 'No coding service is connected.',
    check: async (_input, tx) => {
      const service = await readService(tx);

      return service === null ? refuse({ kind: 'no-service' } as const) : undefined;
    },
    impact: () => CHANGES_CODING,
    describe: async (_input, tx) => {
      const followed = await readFollowed(tx);

      return {
        sentence: 'Disconnect the coding service',
        fields: [{ label: 'Sessions that keep running', value: String(followed.length) }],
      };
    },
    apply: async (tx) => {
      const service = await readService(tx);

      if (service === null) {
        return refuse({ kind: 'no-service' } as const);
      }

      const followed = await readFollowed(tx);

      for (const session of followed) {
        await writeCodingEvent(tx, {
          kind: CODING_KINDS.letGo,
          sessionID: session.session_id,
          clear: { reason: 'disconnected' },
        });

        await tx.withdrawQuestions({ type: SESSION_SUBJECT_TYPE, id: session.session_id });
      }

      await parts.keys.remove(tx, service.keyRef);

      await tx.append({
        kind: CODING_KINDS.disconnected,
        subject: { type: SERVICE_SUBJECT_TYPE, id: service.serviceID },
      });

      return done({ letGo: followed.length });
    },
  };
}
