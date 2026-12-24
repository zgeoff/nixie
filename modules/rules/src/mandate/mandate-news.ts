import { field } from '@heynixie/kernel';
import { threads } from '@heynixie/threads';
import { match } from 'ts-pattern';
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
    // The title comes in a block of its own, so it stands last.
    const title = shown.title === null ? '' : ` Its title:\n${shown.title}`;
    const mandate = String(shown.mandate);
    const endsAt = String(shown.expiresAtMs);

    return match(shown.event)
      .with('started', () => `Mandate ${mandate} started, until ${endsAt}.${title}`)
      .with('ended', 'expired', (event) => `Mandate ${mandate} ended (${event}).${title}`)
      .exhaustive();
  },
});
