import { z } from 'zod';
import { subjectRef } from './subject-ref.ts';
import { wirePreview } from './wire-preview.ts';

const referenceSchema = z.object({ role: z.string(), target: subjectRef });

// An event's clear part, never its payload. Its seq is the stream's event ID, so a resume sends
// every event after the last one the client saw.
export const wireEvent = z.object({
  seq: z.int().nonnegative(),
  atMs: z.int(),
  actorID: z.string(),
  eventKind: z.string(),
  subject: subjectRef,
  shortID: z.string().nullable(),
  references: z.array(referenceSchema).readonly(),
  clear: z.record(z.string(), z.unknown()),
  origin: z.enum(['native', 'imported']),
  erased: z.boolean(),
});

export const wireLiveEvent = z.discriminatedUnion('kind', [
  // The feed's own ID, which live.show names.
  z.object({ kind: z.literal('opened'), headSeq: z.int().nonnegative(), feedID: z.string() }),
  z.object({ kind: z.literal('event'), event: wireEvent }),
  z.object({ kind: z.literal('preview'), preview: wirePreview }),
]);
