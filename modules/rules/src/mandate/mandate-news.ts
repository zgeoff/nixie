import { field } from '@heynixie/kernel';
import { threads } from '@heynixie/threads';
import { z } from 'zod';

// Tells the assistant that a mandate started, that you ended it, or that it ran out.
export const mandateNews = threads.messages.type({
  isForThread: true,
  pickShownAs: () => 'events',
  value: z.object({
    mandate: field.id('rules.mandate'),
    event: z.enum(['started', 'ended', 'expired']),

    // null once a forget erased the proposal
    title: field.modelText().nullable(),
    expiresAtMs: field.time(),
  }),
  formatWords: (shown) => {
    const title = shown.title === null ? '' : `: ${shown.title}`;

    return shown.event === 'started'
      ? `Mandate ${shown.mandate} started${title}, until ${shown.expiresAtMs}.`
      : `Mandate ${shown.mandate} ended (${shown.event})${title}.`;
  },
});
