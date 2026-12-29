import { done } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { CONVERSATION_PAGE } from '../constants.ts';
import { writeMessage } from '../push/write-message.ts';
import type { NotificationsScope } from '../types.ts';

const sendInput = z.strictObject({
  text: z
    .string()
    .trim()
    .min(1)
    .max(1000)
    .describe('The words the notice shows, also on a locked phone.'),
  urgent: z.boolean().optional().describe('true sends it within quiet hours too.'),
});

const sendOutput = z.object({
  browsers: z.int().describe('How many browsers it went to.'),
  note: z.string().optional(),
});

export function buildSend(): Operation<
  NotificationsScope,
  z.infer<typeof sendInput>,
  z.infer<typeof sendOutput>
> {
  return {
    description:
      "Sends a notice to {{ owner.name }}'s phone with your words on it. Use it when something is worth a buzz. An ordinary reply needs none. Mark it urgent to pass quiet hours.",
    input: sendInput,
    content: ['text'],
    output: sendOutput,
    impact: () => ({
      changesData: true,
      undoable: false,
      destinations: [],
      widensAccess: false,
    }),
    describe: (input) => ({
      sentence:
        input.urgent === true
          ? 'Send an urgent notice to your phone'
          : 'Send a notice to your phone',
      fields: [{ label: 'Notice', value: input.text, edit: { kind: 'text', path: ['text'] } }],
      approveLabel: 'Send',
    }),
    apply: async (tx, input) => {
      const browsers = await writeMessage(tx, {
        text: input.text,
        isUrgent: input.urgent === true,
        link: CONVERSATION_PAGE,
      });

      const sent =
        browsers === 0
          ? { browsers, note: 'No browser has notices on, so nobody got it.' }
          : { browsers };

      return done(sent);
    },
  };
}
