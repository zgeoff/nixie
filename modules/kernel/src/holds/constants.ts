import { z } from 'zod';
import type { SubjectRef } from '../core-tier/types.ts';

// Stands for everything nixie does. A hold on it covers work of any cause.
export const EVERYTHING = { type: 'kernel.everything', id: 'everything' } as const;
export const PAUSED_REASON = 'kernel.paused';
export const RESTORED_REASON = 'kernel.restored';

export const HOLD_KINDS = {
  held: 'kernel.held',
  released: 'kernel.released',
  letThrough: 'kernel.let-through',
  restored: 'kernel.restored',
} as const;

export const ANSWER_HELD = 'kernel.answer-held';

// A held answer that no longer stands, such as for a card that changed, so its question waits.
export const HELD_ANSWER_DROPPED = 'kernel.held-answer-dropped';
const subject: z.ZodType<SubjectRef> = z.object({ type: z.string(), id: z.string() });

export const HOLD_CLEAR = z.object({ subject, reason: z.string() });
export const LET_THROUGH_CLEAR = z.object({ subject });
export const RESTORED_CLEAR = z.object({ copyID: z.string(), takenAtMs: z.number() });
const cause = z.array(subject);
const pathPart = z.union([z.string(), z.number()]);
const edit = z.object({ path: z.array(pathPart), value: z.json() });

export const ANSWER_HELD_PAYLOAD = z.object({
  actor: z.object({ id: z.string(), label: z.string() }),
  presence: z.object({ transport: z.string(), evidence: z.json() }).nullable(),

  // An answer held by an older nixie kept none.
  cause: cause.exactOptional(),
  answer: z.object({
    questionID: z.string(),
    choice: z.string(),
    seenDescriptionVersion: z.string().nullable(),
    edits: z.array(edit).exactOptional(),
  }),
});
