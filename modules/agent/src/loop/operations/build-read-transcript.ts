import { done } from '@heynixie/kernel';
import type { FeatureKit } from '@heynixie/kernel';
import { z } from 'zod';
import type { LoopScope } from '../types.ts';
import { readTranscript } from './read-transcript.ts';
import { THREAD_INPUT } from './thread-input.ts';

const TRANSCRIPT_ENTRY = z.strictObject({
  eventID: z.string(),
  atMs: z.int(),
  kind: z.string(),
  turnID: z.string().nullable(),
  detail: z.record(z.string(), z.unknown()),
  text: z.string().nullable(),
});

// The newest records of one thread, with their words, so the owner can see what the assistant
// read, called and answered, and why a turn ended. The assistant reads its transcript only in its
// requests, so words a tool marked private read as null here, whoever asks.
export function buildReadTranscript(kit: FeatureKit<LoopScope>) {
  return kit.operation({
    description: "Reads the newest records of a thread's transcript, oldest first.",
    input: z.strictObject({
      threadID: THREAD_INPUT,
      limit: z.int().min(1, 'set limit to a whole number above 0').optional(),
    }),
    output: z.array(TRANSCRIPT_ENTRY).readonly(),
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: (input) => ({ sentence: `Read the transcript of ${input.threadID}`, fields: [] }),
    apply: async (tx, input) => {
      const entries = await readTranscript(tx, input);

      return done(entries);
    },
  });
}
