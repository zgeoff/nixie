import type { Clock, Space } from '@heynixie/core';
import { feature, operation } from '@heynixie/core';
import { z } from 'zod';
import type { Outbox } from './open-fake-outbox.ts';

export const message = z.object({
  id: z.string(),
  to: z.string(),
  subject: z.string(),
  body: z.string(),
  sentAt: z.string(),
});

export type Message = z.output<typeof message>;

const sendInput = z.object({ to: z.string(), subject: z.string(), body: z.string() });

interface MailDependencies {
  space: Space;
  clock: Clock;
  outbox: Outbox;
}

export function mail(dependencies: MailDependencies) {
  return feature('mail', 'Send mail and list sent mail', {
    send: operation({
      help: 'Send a message now',
      example: { to: 'owner@example.test', subject: 'Daily digest', body: 'Nothing due today' },
      input: sendInput,
      output: message,
      run: async (input, ctx) => {
        const sent = await dependencies.space.putOnce(ctx.attempt, {
          id: ctx.attempt,
          ...input,
          sentAt: dependencies.clock.now().toISOString(),
        });

        dependencies.outbox.write(sent);

        return sent;
      },
    }),
    sent: operation({
      help: 'List sent messages, oldest first',
      example: {},
      input: z.object({}),
      output: z.array(message),
      run: async () => {
        const messages = await dependencies.space.list(message);

        return messages.toSorted((left, right) => left.sentAt.localeCompare(right.sentAt));
      },
    }),
  });
}
