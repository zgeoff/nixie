import { z } from 'zod';
import type { ReplayJob } from './types.ts';

const answer = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), value: z.json() }),
  z.object({
    ok: z.literal(false),
    kind: z.string(),
    reason: z.string(),
    refusal: z.json().exactOptional(),
  }),
]);

const heard = z.object({ operation: z.string(), count: z.int().positive(), answer });
const scriptFunction = z.object({ operation: z.string(), area: z.string(), name: z.string() });

const script = z.object({
  code: z.string(),
  functions: z.array(scriptFunction),
  startedAtMs: z.number(),
  zone: z.string(),
  seed: z.string(),
});

const replayJob = z.object({ jobID: z.string(), script, heard: z.array(heard) });

// One replay, as the host sends it. It throws on anything else.
export function parseReplayJob(text: string): ReplayJob {
  return replayJob.parse(JSON.parse(text));
}
