import type { z } from 'zod';
import type { replyTurnFields } from './reply-turn-fields.ts';

type ReplyTurn = z.output<z.ZodObject<typeof replyTurnFields>>;

// Refuses a reply whose turn has no one end, or that names more than one thread to answer.
export function addReplyIssues(reply: ReplyTurn, ctx: z.RefinementCtx): void {
  const isSilent = reply.silent === true;

  if ((reply.text === undefined) !== isSilent) {
    ctx.addIssue({ code: 'custom', message: 'give text or silent, and not both', path: ['text'] });
  }

  if (isSilent && reply.holdSeconds !== undefined) {
    ctx.addIssue({
      code: 'custom',
      message: 'leave holdSeconds out of a silent reply, which has no words to hold open',
      path: ['holdSeconds'],
    });
  }

  const targets = [
    reply.as !== undefined,
    reply.inThread !== undefined,
    reply.inConversation === true,
  ];

  if (targets.filter(Boolean).length > 1) {
    ctx.addIssue({
      code: 'custom',
      message: 'give only one of as, inThread and inConversation',
      path: ['as'],
    });
  }
}
