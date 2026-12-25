import { buildRawMail } from '@heynixie/mail-text/test-utils';
import { z } from 'zod';
import { STORY_MARK } from './constants.ts';
import type { StoryNixie, StoryPart } from './types.ts';
import { writeStoryMailbox } from './write-story-mailbox.ts';

const listedMail = z.object({ mailID: z.string() });
const mailList = z.object({ mails: z.tuple([listedMail, listedMail]) });
const CONVERSATION = 'threads.conversation-1';

// A mailbox at a regional host that is connected twice, and two mails that arrive, one of them opened and one
// forgotten.
export const MAIL_STORY: StoryPart = {
  feature: 'mail',
  write: async (nixie) => {
    nixie.mailbox.behaviour.names.api = 'https://phl.api.fastmail.com';

    await writeStoryMailbox(nixie);

    // The first round learns of the host, and the second where the inbox stands. Only later mail is read.
    await nixie.runWorker('mail.poll');
    await nixie.runWorker('mail.poll');

    writeArrival(nixie, 'Saturday');
    writeArrival(nixie, 'The gate code');

    await nixie.runWorker('mail.poll');

    const listed = await nixie.act('mail.list', {});

    const [code, saturday] = mailList.parse(listed).mails;

    nixie.queueAnswers(
      { toolUses: [{ name: 'mail_read', input: { mailID: saturday.mailID } }] },
      { text: 'Sam comes on Saturday.' },
    );

    await nixie.act('conversation.post', { text: 'When does Sam come?' });
    await nixie.runWorker(CONVERSATION);
    await nixie.act('mail.forget', { mailID: code.mailID });

    await writeStoryMailbox(nixie);

    await nixie.act('mail.disconnect', {});
  },
  reads: [
    { operation: 'mail.list', input: {} },
    { operation: 'mail.read-mailbox', input: {} },
  ],
};

function writeArrival(nixie: StoryNixie, subject: string): void {
  const raw = buildRawMail({
    messageID: `${subject.replaceAll(' ', '-')}@example.org`,
    from: `${STORY_MARK} Sam <sam@example.org>`,
    subject: `${STORY_MARK} ${subject}`,
    text: `${STORY_MARK} I come at 10.`,
  });

  // Two mails of the same second would have no order.
  nixie.advance(1000);
  nixie.mailbox.deliver(new TextDecoder().decode(raw));
}
