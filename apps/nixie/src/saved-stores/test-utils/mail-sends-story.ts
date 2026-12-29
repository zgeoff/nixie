import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { readStoryQuestion } from './read-story-question.ts';
import type { OpenQuestion } from './read-story-question.ts';
import type { StoryNixie, StoryPart } from './types.ts';
import { writeStoryAnswer } from './write-story-answer.ts';
import { writeStoryMailbox } from './write-story-mailbox.ts';

// Three mails that the assistant sends: one goes, one is refused, and one gets no answer, so nixie asks
// you whether it went, and tries once more.
export const MAIL_SENDS_STORY: StoryPart = {
  feature: 'mail',
  name: 'mail-sends',
  write: async (nixie) => {
    await nixie.act('places.mark', { places: [{ place: 'sam@example.org' }] });

    await writeStoryMailbox(nixie);
    await writeSent(nixie, 'The gate is open.');

    nixie.mailbox.behaviour.methodErrors.set('EmailSubmission/set', 'forbidden');

    await writeSent(nixie, 'The shed is locked.');

    nixie.mailbox.behaviour.methodErrors.clear();

    nixie.mailbox.behaviour.sends = 'lost-in-silence';

    await writeUnanswered(nixie, 'The pears are ripe.');
  },
  reads: [{ operation: 'mail.list', input: { box: 'sent' } }],
};

const CONVERSATION = 'threads.conversation-1';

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

  const asked = nixie.mailbox.requests.length;
  const turn = nixie.runWorker(CONVERSATION);

  // The clock stands until the service holds the mail, because a turn has a time limit of its own.
  await waitFor(() => {
    const isHeld = nixie.mailbox.requests.slice(asked).includes('EmailSubmission/set');

    invariant(isHeld, 'the service holds the mail');
  });

  // The assistant goes on after 10 seconds without an answer, which ends the turn.
  nixie.advance(10_000);

  await turn;

  const first = await readUnknown(nixie, text);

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
