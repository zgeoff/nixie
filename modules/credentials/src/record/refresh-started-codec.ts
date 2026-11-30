import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';

// Written before a refresh sends, and naming the key the refresh's result will be sealed under, so
// a crash between the send and the save leaves the start the next start looks for.
export const refreshStartedCodec = defineRecordCodec(
  'credential.refresh_started',
  z.object({
    credentialID: z.string(),
    attemptID: z.string(),
    newKeyID: z.string(),

    // the credential's removal counter when the refresh began; a record from before it lacks it
    removalCounter: z.number().nullable().default(null),
  }),
);
