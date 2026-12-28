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

// Why work waits for an added actor the host can't resolve, and what the hold names.
export const UNRESOLVED_ACTOR_REASON = 'kernel.unresolved-actor';
export const UNRESOLVED_ACTOR_TYPE = 'kernel.actor';

// Why work waits while the host can't resolve who delegated it. The hold names the actor at work.
export const UNRESOLVED_CALLER_REASON = 'kernel.unresolved-caller';
export const ANSWER_HELD = 'kernel.answer-held';

// A held answer that no longer stands, such as for a card that changed, so its question waits.
export const HELD_ANSWER_DROPPED = 'kernel.held-answer-dropped';
const subject: z.ZodType<SubjectRef> = z.object({ type: z.string(), id: z.string() });
const cause = z.array(subject);
const pathPart = z.union([z.string(), z.number()]);
const edit = z.object({ path: z.array(pathPart), value: z.json() });

export const ANSWER_HELD_PAYLOAD = z.object({
  actor: z.object({ id: z.string(), label: z.string() }),
  presence: z.object({ transport: z.string(), evidence: z.json() }).nullable(),
  cause,
  answer: z.object({
    questionID: z.string(),
    choice: z.string(),
    seenDescriptionVersion: z.string().nullable(),
    edits: z.array(edit).exactOptional(),
  }),
});
