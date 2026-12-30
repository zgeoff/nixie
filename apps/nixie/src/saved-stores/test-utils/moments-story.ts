import type { JsonObject } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import type { StoryNixie, StoryPart } from './types.ts';

const foundMoment = z.object({ momentID: z.string() });
const foundMoments = z.object({ moments: z.tuple([foundMoment, foundMoment]) });

// The conversation keeps two moments. One gets a new title, wider ends, the user's note, a reflection
// that goes again and a link that goes too, and is retired and restored. The other is forgotten.
export const MOMENTS_STORY: StoryPart = {
  feature: 'moments',
  write: async (nixie) => {
    const beans = await writeTurn(nixie, 'The beans want shade.', 'time_now', {});
    const peas = await writeTurn(nixie, 'And the peas want sun.', 'time_now', {});

    await writeTurn(nixie, 'Keep the first.', 'moments_keep', {
      first: beans.shortID,
      last: peas.shortID,
      title: 'Where the beans go',
    });

    const last = await writeTurn(nixie, 'And the second.', 'moments_keep', {
      first: peas.shortID,
      last: peas.shortID,
      title: 'Where the peas go',
    });

    const found = await nixie.act('moments.find', {});

    const [peasMoment, beansMoment] = foundMoments.parse(found).moments;
    const momentID = beansMoment.momentID;

    await writeEdits(nixie, momentID, { first: beans.messageID, last: last.messageID });
    await writeReflection(nixie, momentID);
    await writeLinks(nixie, momentID);
    await writeTurn(nixie, 'Put it away.', 'moments_retire', { momentID, version: 7 });
    await writeTurn(nixie, 'Bring it back.', 'moments_restore', { momentID, version: 7 });

    await nixie.act('moments.forget', { momentID: peasMoment.momentID, version: 1 });

    await nixie.act('moments.mark-system', {
      items: [{ momentID, version: 7 }],
      isSystem: true,
    });

    nixie.addRead({ operation: 'moments.read', input: { momentID, include: 'all' } });
  },
  reads: [
    { operation: 'moments.find', input: { includeRetired: true } },
    { operation: 'moments.find', input: { query: 'beans' } },
  ],
};

const postedMessage = z.object({ messageID: z.string() });

interface StoryMessage {
  readonly messageID: string;

  // The ID that the model reads on the message.
  readonly shortID: string;
}

// The user writes, and the model uses one tool and replies.
async function writeTurn(
  nixie: StoryNixie,
  text: string,
  tool: string,
  input: JsonObject,
): Promise<StoryMessage> {
  const posted = await nixie.act('conversation.post', { text });

  const shown: string[] = [];

  nixie.queueAnswers(
    {
      toolUses: [{ name: tool, input }],
      when: (request) => {
        shown.push(...(JSON.stringify(request.messages).match(/msg_[a-z0-9]{4}/gu) ?? []));

        return true;
      },
    },
    { text: 'Done.' },
  );

  await nixie.runWorker('threads.conversation-1');

  const shortID = shown.at(-1);

  invariant(shortID !== undefined, 'the model reads an ID on the message');

  return { messageID: postedMessage.parse(posted).messageID, shortID };
}

interface StoryEdges {
  readonly first: string;
  readonly last: string;
}

async function writeEdits(nixie: StoryNixie, momentID: string, edges: StoryEdges): Promise<void> {
  await nixie.act('moments.edit', {
    momentID,
    version: 1,
    title: 'Where the beans and the peas go',
  });

  await nixie.act('moments.edit', {
    momentID,
    version: 2,
    first: { type: 'threads.message', id: edges.first },
    last: { type: 'threads.message', id: edges.last },
  });

  await nixie.act('moments.note', { momentID, version: 3, text: 'Still true in June.' });
}

const reflection = z.object({ reflectionID: z.string() });
const reflectedMoment = z.object({ reflections: z.tuple([reflection, reflection]) });

async function writeReflection(nixie: StoryNixie, momentID: string): Promise<void> {
  await writeTurn(nixie, 'What do you make of it?', 'moments_reflect', {
    momentID,
    version: 4,
    text: 'Shade came before sun.',
  });

  await writeTurn(nixie, 'Anything else?', 'moments_reflect', {
    momentID,
    version: 5,
    text: 'The wall decided both.',
  });

  const read = await nixie.act('moments.read', { momentID });

  const [first] = reflectedMoment.parse(read).reflections;

  await nixie.act('moments.remove-reflection', {
    momentID,
    version: 6,
    reflectionID: first.reflectionID,
  });
}

const memoryItem = z.object({ itemID: z.string() });

async function writeLinks(nixie: StoryNixie, momentID: string): Promise<void> {
  const remembered = await nixie.actAs('assistant', 'memory.remember', {
    text: 'The beans like shade.',
    subject: 'shared',
    gist: 'where the beans go',
    topic: 'Garden/Beans',
    sourceIDs: [{ type: 'threads.thread', id: 'conversation' }],
  });

  const itemID = { type: 'memory.item', id: memoryItem.parse(remembered).itemID };

  await nixie.act('moments.link', { momentID, itemID });
  await nixie.act('moments.unlink', { momentID, itemID });
  await nixie.act('moments.link', { momentID, itemID });
}
