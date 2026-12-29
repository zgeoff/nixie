import { done } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { CONVERSATION_PAGE } from '../constants.ts';
import { pickQuietHeld } from '../decide/pick-quiet-held.ts';
import { writeMessage } from '../push/write-message.ts';
import { notificationsSettings } from '../settings/notifications-settings.ts';
import { readQuietEndMs } from '../settings/read-quiet-end-ms.ts';
import type { NotificationsOptions, NotificationsScope } from '../types.ts';

const sendInput = z.strictObject({
  text: z
    .string()
    .trim()
    .min(1)
    .max(1000)
    .describe(
      "The words the notice shows, also on a locked phone, as plain text, such as 'The bread is ready to come out.'",
    ),
  urgent: z
    .boolean()
    .optional()
    .describe(
      "Set true for news that can't wait, such as a leak, to send it within quiet hours too. Leave it out, or set false, and a notice sent in quiet hours waits until they end.",
    ),
});

const sendOutput = z.object({
  browsers: z.int().describe('How many browsers get it, or 0 when none has notices on.'),
  note: z
    .string()
    .optional()
    .describe('Why nobody gets it, or why it waits. Left out when it goes now.'),
});

export function buildSend(
  options: Pick<NotificationsOptions, 'readZone'>,
): Operation<NotificationsScope, z.infer<typeof sendInput>, z.infer<typeof sendOutput>> {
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
      const isUrgent = input.urgent === true;

      const browsers = await writeMessage(tx, {
        text: input.text,
        isUrgent,
        link: CONVERSATION_PAGE,
      });

      const note = await readSendNote(tx, options, { browsers, isUrgent });

      const sent = note === null ? { browsers } : { browsers, note };

      return done(sent);
    },
  };
}

interface SentFacts {
  readonly browsers: number;
  readonly isUrgent: boolean;
}

// Why a message reaches nobody, or not yet, or null when it goes now.
async function readSendNote(
  tx: ReadTx<NotificationsScope>,
  options: Pick<NotificationsOptions, 'readZone'>,
  sent: SentFacts,
): Promise<string | null> {
  if (sent.browsers === 0) {
    return 'No browser has notices on, so nobody got it.';
  }

  const quietEndMs = await readQuietEndMs(tx, options);

  const held = pickQuietHeld([{ kind: 'message', is_urgent: sent.isUrgent ? 1 : 0 }], quietEndMs);

  if (held.untilMs === null) {
    return null;
  }

  const settings = await notificationsSettings.read(tx);

  const quietHours = settings.values.quietHours;

  invariant(quietHours !== null, 'quiet hours that hold have an end');

  return `Quiet hours hold it until ${quietHours.until}, and then it goes.`;
}
