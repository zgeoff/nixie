import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { readStoryQuestion } from './read-story-question.ts';
import type { OpenQuestion } from './read-story-question.ts';
import type { StoryNixie, StoryPart } from './types.ts';
import { writeStoryAnswer } from './write-story-answer.ts';

// A number that takes a new key, two texts that arrive, one of them forgotten, and three that the assistant
// sends: one goes, one is refused, and one gets no answer, so nixie asks you whether it went, and tries once more.
export const TEXTS_STORY: StoryPart = {
  feature: 'texts',
  write: async (nixie) => {
    await nixie.act('places.mark', { places: [{ place: '+15550100001' }] });

    await writeNumber(nixie, '1', 'the-first-orchard-key');
    await writeNumber(nixie, '1', 'the-second-orchard-key');

    await nixie.runWorker('texts.poll');

    nixie.queueAnswers({ toolUses: [{ name: 'texts_list', input: {} }] });

    await writeSent(nixie, 'The gate is open.');
    await writeForgotten(nixie);

    await nixie.act('texts.disconnect', {});

    await writeNumber(nixie, '2', 'the-third-orchard-key');
    await writeSent(nixie, 'The shed is locked.');

    await nixie.act('texts.disconnect', {});

    await writeNumber(nixie, '3', 'the-fourth-orchard-key');
    await writeUnanswered(nixie, 'The pears are ripe.');
  },
  reads: [{ operation: 'texts.read-number', input: {} }],
};

async function writeNumber(nixie: StoryNixie, account: string, keySecret: string): Promise<void> {
  await nixie.act('texts.connect', {
    number: '+15550100002',
    accountID: `AC${account.repeat(32)}`,
    keyID: `SK${account.repeat(32)}`,
    keySecret,
  });
}

const CONVERSATION = 'threads.conversation-1';

async function writeSent(nixie: StoryNixie, body: string): Promise<void> {
  await writeAsked(nixie, body);

  await nixie.runWorker(CONVERSATION);
}

async function writeAsked(nixie: StoryNixie, body: string): Promise<void> {
  nixie.queueAnswers(
    { toolUses: [{ name: 'texts_send', input: { to: '+15550100001', body } }] },
    { text: 'I tried.' },
  );

  await nixie.act('conversation.post', { text: `Tell Robin: ${body}` });
}

const listedAction = z.object({ id: z.string(), operation: z.string() });
const listedActions = z.object({ records: z.array(listedAction) });
const listedText = z.object({ textID: z.string() });
const textsList = z.object({ texts: z.tuple([listedText, listedText]) });
const listAnswer = z.object({ result: z.object({ value: textsList }) });

// Only the assistant lists the texts, so the forget takes an ID from what the list gave it.
async function writeForgotten(nixie: StoryNixie): Promise<void> {
  const activity = await nixie.act('kernel.activity', { newestFirst: true });

  const read = listedActions
    .parse(activity)
    .records.find((record) => record.operation === 'texts.list');

  invariant(read !== undefined, 'the assistant listed the texts');

  const answer = await nixie.act('kernel.result', { actionID: read.id });

  const [arrived] = listAnswer.parse(answer).result.value.texts;

  await nixie.act('kernel.forget', { subject: { type: 'texts.text', id: arrived.textID } });
}

async function writeUnanswered(nixie: StoryNixie, body: string): Promise<void> {
  await writeAsked(nixie, body);

  const turn = nixie.runWorker(CONVERSATION);

  const first = await readUnknown(nixie, body);

  await turn;
  await writeStoryAnswer(nixie, first, { choice: 'retry' });

  const second = await readUnknown(nixie, body);

  await writeStoryAnswer(nixie, second, { choice: 'happened' });
}

// The question comes once the probe has looked, 10 seconds after the attempt.
function readUnknown(nixie: StoryNixie, body: string): Promise<OpenQuestion> {
  return waitFor(() => {
    nixie.advance(1000);

    return readStoryQuestion(nixie, body);
  });
}
