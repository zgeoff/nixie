import type { Clock, Space } from '@heynixie/core';
import { feature, operation } from '@heynixie/core';
import { z } from 'zod';

export const reminder = z.object({ id: z.string(), text: z.string(), at: z.iso.datetime() });

export type Reminder = z.output<typeof reminder>;

const setInput = z.object({ text: z.string().min(1), at: z.iso.datetime() });
const setOutput = z.object({ id: z.string() });

export function reminders(space: Space, clock: Clock) {
  const findPastReason = (at: string) =>
    Date.parse(at) <= clock.now().getTime() ? 'reminder time has passed' : undefined;

  const set = operation({
    help: 'Schedule a plain-text reminder at an ISO 8601 UTC time in the future',
    example: { text: 'Inspect seedlings', at: '2030-04-08T09:00:00Z' },
    input: setInput,
    output: setOutput,
    stale: (input) => findPastReason(input.at),
    run: async (input, ctx) => {
      const pastReason = findPastReason(input.at);

      if (pastReason !== undefined) {
        throw new Error(pastReason);
      }

      const saved = await space.putOnce(ctx.attempt, {
        id: ctx.attempt,
        text: input.text,
        at: input.at,
      });

      return { id: saved.id };
    },
  });

  return feature('reminders', 'Schedule a reminder', { set });
}
