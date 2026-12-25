import { buildRawMail } from '@heynixie/mail-text/test-utils';
import { waitFor } from '@zgeoff/testing';
import { z } from 'zod';
import { STORY_MARK } from './constants.ts';
import { readStoryQuestion } from './read-story-question.ts';
import type { OpenQuestion } from './read-story-question.ts';
import type { StoryNixie, StoryPart } from './types.ts';
import { writeStoryAnswer } from './write-story-answer.ts';

const listedMail = z.object({ mailID: z.string() });
const mailList = z.object({ mails: z.tuple([listedMail, listedMail]) });
const CONVERSATION = 'threads.conversation-1';

// A mailbox at a regional host that is connected twice, two mails that arrive, one of them opened and one
// forgotten, and three that the assistant sends: one goes, one is refused, and one gets no answer, so nixie
// asks you whether it went, and tries once more.
export const MAIL_STORY: StoryPart = {
  feature: 'mail',
  write: async (nixie) => {
    nixie.mailbox.behaviour.names.api = 'https://phl.api.fastmail.com';

    await nixie.act('places.mark', { place: 'sam@example.org' });

    await writeMailbox(nixie);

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

    await writeSent(nixie, 'The gate is open.');

    nixie.mailbox.behaviour.methodErrors.set('EmailSubmission/set', 'forbidden');

    await writeSent(nixie, 'The shed is locked.');

    nixie.mailbox.behaviour.methodErrors.clear();

    nixie.mailbox.behaviour.sends = 'lost-in-silence';

    await writeUnanswered(nixie, 'The pears are ripe.');
    await writeMailbox(nixie);

    await nixie.act('mail.disconnect', {});
  },
  reads: [
    { operation: 'mail.list', input: {} },
    { operation: 'mail.list', input: { box: 'sent' } },
    { operation: 'mail.read-mailbox', input: {} },
  ],
};

async function writeMailbox(nixie: StoryNixie): Promise<void> {
  await nixie.act('mail.connect', {
    address: nixie.mailbox.address,
    token: nixie.mailbox.token,
  });
}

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

async function writeSent(nixie: StoryNixie, text: string): Promise<void> {
  await writeAsked(nixie, text);

  await nixie.runWorker(CONVERSATION);
}

async function writeAsked(nixie: StoryNixie, text: string): Promise<void> {
  const input = { to: ['sam@example.org'], subject: 'The garden', text };

  nixie.queueAnswers({ toolUses: [{ name: 'mail_send', input }] }, { text: 'I tried.' });

  await nixie.act('conversation.post', { text: `Tell Sam: ${text}` });
}

async function writeUnanswered(nixie: StoryNixie, text: string): Promise<void> {
  await writeAsked(nixie, text);

  const turn = nixie.runWorker(CONVERSATION);

  const first = await readUnknown(nixie, text);

  await turn;
  await writeStoryAnswer(nixie, first, { choice: 'retry' });

  const second = await readUnknown(nixie, text);

  await writeStoryAnswer(nixie, second, { choice: 'happened' });
}

// The question comes once the attempt is given up on and the look for the mail found none.
function readUnknown(nixie: StoryNixie, text: string): Promise<OpenQuestion> {
  return waitFor(() => {
    nixie.advance(30_000);

    return readStoryQuestion(nixie, text);
  });
}
