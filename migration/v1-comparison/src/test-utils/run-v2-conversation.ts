import { expect } from 'bun:test';
import type { ScriptedReply } from '@heynixie/agent/test-utils';
import { createFakeCodeRuntime, runFakeLines } from '@heynixie/code/test-utils';
import { createTestIDs } from '@heynixie/kernel/test-utils';
import {
  readInstalledStore,
  signInDevice,
  startAssistantTestHost,
} from '@heynixie/nixie/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { parseV2Recording } from '../recording/parse-v2-recording.ts';
import type { Transcript } from '../types.ts';

// The test host starts on a copy of this install. It takes about a quarter of the time of the
// conversation, so it runs while the test file loads.
await readInstalledStore();

const TASK_NAME = 'Seed count';

// v1 marks the pasted part of the message. In v2 a client can't say yet which part was pasted.
const FIRST_MESSAGE =
  'Here is the packet, and the shelf and the tray. Broad beans: sow 5 cm deep, 15 cm apart.';

// The two pictures of one pixel each that v1's recorder sends, in the same order.
const PICTURES = [
  {
    name: 'shelf.png',
    data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==',
  },
  {
    name: 'tray.png',
    data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  },
] as const;

const OVER_THRESHOLD = {
  inputTokens: 170_000,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  outputTokens: 20,
};

interface ScriptedRequest {
  readonly system: string;
}

// Runs the comparison's scripted conversation through v2's standard distribution, and returns what
// v2 sent the model. Call it from inside a test: the test host closes itself when the test ends.
export async function runV2Conversation(): Promise<Transcript> {
  const fake = createFakeCodeRuntime(runFakeLines);

  const testHost = await startAssistantTestHost([], {
    startAtMs: Date.parse('2027-05-08T07:00:00Z'),
    isClockStill: true,
    isStoreInMemory: true,
    ids: createTestIDs(),
    homeZone: 'Australia/Sydney',
    codeRunner: { runtime: fake.runtime, image: 'code-test' },
  });

  const you = await readOwnerOnLaptop(testHost.nixie);

  const steps: { readonly name: string; readonly firstRequest: number }[] = [];

  const startStep = (name: string) => {
    steps.push({ name, firstRequest: testHost.scripted.requests.length });
  };

  // The text of each reply the model stand-in has picked, which is the first whose check accepts
  // the request. A store read runs on the thread that the host's own work waits for, so each wait
  // below reads the store only once the reply it waits on is picked.
  const picked = new Set<string>();

  const addReplies = (
    accepts: (request: ScriptedRequest) => boolean,
    replies: readonly ScriptedReply[],
  ) => {
    for (const reply of replies) {
      testHost.scripted.push({
        ...reply,
        when: (request: ScriptedRequest) => {
          const isAccepted = accepts(request);

          if (isAccepted && reply.text !== undefined) {
            picked.add(reply.text);
          }

          return isAccepted;
        },
      });
    }
  };

  const addConversationReplies = (...replies: readonly ScriptedReply[]) => {
    addReplies((request) => !request.system.includes(TASK_NAME), replies);
  };

  const addTaskReplies = (...replies: readonly ScriptedReply[]) => {
    addReplies((request) => request.system.includes(TASK_NAME), replies);
  };

  // Background work draws short IDs in an order that differs between machines, so a remember
  // that cites the message just posted reads its short ID from the request, then answers.
  const addCitingRemember = (input: Readonly<Record<string, string>>, posted: string) => {
    const opened = Promise.withResolvers<void>();
    let cited = '';

    testHost.scripted.push({
      when: (request: ScriptedRequest) => !request.system.includes(TASK_NAME),
      gate: opened.promise,
      get toolUses() {
        return [{ name: 'memory_remember', input: { ...input, sourceIDs: [cited] } }];
      },
    });

    return async () => {
      await waitFor(() => {
        const shown = testHost.scripted.requests
          .flatMap((request) => request.messages)
          .flatMap((message) => (message.role === 'user' ? [message.text] : []))
          .flatMap((text) => text.split('<owner-message '))
          .findLast((element) => element.includes(`>\n${posted}\n`));

        cited = /^id="(?<id>\w+)"/u.exec(shown ?? '')?.groups?.['id'] ?? '';

        expect(cited).not.toBe('');
      });

      opened.resolve();
    };
  };

  const waitForReply = async (text: string) => {
    await waitFor(async () => {
      expect([...picked]).toContain(text);

      const read = await you.act('conversation.read', {});

      invariant(read.kind === 'done', `the read ended ${read.kind}`);

      expect(
        read.value.some((message) => message.state === 'present' && message.text === text),
      ).toBeTrue();
    });
  };

  const upload = async (picture: (typeof PICTURES)[number]) => {
    const bytes = Buffer.from(picture.data, 'base64');

    const made = await you.act('files.upload', { mediaType: 'image/png', bytes: bytes.length });

    invariant(made.kind === 'done', `the upload ended ${made.kind}`);

    await testHost.nixie.files.writeUpload(made.value.file, { name: picture.name, bytes });

    return made.value.file;
  };

  const post = async (text: string, files: string[] = []) => {
    const posted = await you.act('conversation.post', { text, files });

    invariant(posted.kind === 'done', `the post ended ${posted.kind}`);

    return posted.value.messageID;
  };

  // The open question about the action, which its description names.
  const readQuestion = async (action: string) => {
    const questions = await you.act('kernel.questions', { state: 'open' });

    invariant(questions.kind === 'done', `the questions read ended ${questions.kind}`);

    const question = questions.value.find((open) =>
      JSON.stringify(open.description).includes(action),
    );

    invariant(question?.description.kind === 'drawn', `a question about ${action} is open`);

    return { id: question.id, version: question.description.version };
  };

  const approveQuestion = async (action: string) => {
    const question = await readQuestion(action);

    const answered = await you.act('kernel.answer', {
      questionID: question.id,
      choice: 'approve',
      seenDescriptionVersion: question.version,
    });

    invariant(answered.kind === 'done', `the answer ended ${answered.kind}`);
  };

  const putOffQuestion = async (action: string, untilMs: number) => {
    const question = await readQuestion(action);

    const answered = await you.act('kernel.answer', {
      questionID: question.id,
      choice: 'later',
      seenDescriptionVersion: question.version,
      laterUntilMs: untilMs,
    });

    invariant(answered.kind === 'done', `the answer ended ${answered.kind}`);
  };

  const wrote = await you.act('rules.change', {
    kind: 'write',
    body: { name: 'ask-memory-writes', ruling: 'ask', effects: ['memory.remember'] },
  });

  invariant(wrote.kind === 'done', `the rule write ended ${wrote.kind}`);
  startStep('a pasted text and pictures, and a memory write that asks');

  const citeFirstMessage = addCitingRemember(
    {
      gist: 'Broad beans go 5 cm deep',
      topic: 'garden',
      text: 'Broad beans are sown 5 cm deep and 15 cm apart.',
      subject: 'owner',
    },
    FIRST_MESSAGE,
  );

  addConversationReplies({ text: 'I asked you before I keep the depth.' });

  const files = [await upload(PICTURES[0]), await upload(PICTURES[1])];

  const firstMessageID = await post(FIRST_MESSAGE, files);

  await citeFirstMessage();
  await waitForReply('I asked you before I keep the depth.');

  startStep('a late answer');
  addConversationReplies({ text: 'The depth is kept.' });

  await approveQuestion('Broad beans');
  await waitForReply('The depth is kept.');

  startStep('a reminder');

  addConversationReplies(
    {
      toolUses: [
        {
          name: 'reminders_set',
          input: {
            name: 'Broad beans',
            note: 'Water the broad beans.',
            when: { at: '2027-05-08T08:00:00Z' },
          },
        },
      ],
    },
    { text: 'I will remind you at six.' },
  );

  await post('Remind me to water the beans at six.');
  await waitForReply('I will remind you at six.');

  startStep('a search');

  addConversationReplies(
    { toolUses: [{ name: 'memory_recall', input: { query: 'broad beans' } }] },
    { text: 'Five centimetres.' },
  );

  await post('How deep do the beans go?');
  await waitForReply('Five centimetres.');

  startStep('a question put off');

  const citeKeyMessage = addCitingRemember(
    {
      gist: 'The shed key is under the blue pot',
      topic: 'home',
      text: 'The shed key is kept under the blue pot by the door.',
      subject: 'owner',
    },
    'The shed key is under the blue pot.',
  );

  // The user puts the question off and writes again while this turn still runs, so the notice and
  // the next message reach the conversation's next request together.
  const keyTurnEnded = Promise.withResolvers<void>();

  addConversationReplies({
    text: 'I asked you before I keep where the key is.',
    gate: keyTurnEnded.promise,
  });

  const requestsBeforeKey = testHost.scripted.requests.length;

  await post('The shed key is under the blue pot.');
  await citeKeyMessage();

  await waitFor(() => {
    expect(testHost.scripted.requests).toHaveLength(requestsBeforeKey + 2);
  });

  startStep('a task, whose report wakes the conversation');

  const seqBeforePutOff = await testHost.nixie.host.readHeadSeq();

  await putOffQuestion('shed key', Date.parse('2027-05-08T21:00:00Z'));

  // The notice reaches the conversation in a commit after the put-off's own, which may land before
  // the answer to the put-off does.
  await waitForNotice(you, seqBeforePutOff);

  addConversationReplies(
    {
      toolUses: [
        {
          name: 'tasks_create',
          input: { name: TASK_NAME, brief: 'Count the seed packets on the shelf.' },
        },
      ],
    },
    { text: 'Passed to the Seed count task.' },
    { text: 'The shelf holds twelve packets.' },
    { text: 'The count is done.' },
  );

  // The task reports only once the conversation's turn that started it has ended, so the two turns
  // come in the same order on every run.
  const counted = Promise.withResolvers<void>();

  // The task ends only once the conversation has answered its message, or one turn reads both.
  const reported = Promise.withResolvers<void>();

  addTaskReplies(
    {
      toolUses: [
        {
          name: 'tasks_message',
          input: { to: 'conversation', text: 'The shelf holds 12 packets.' },
        },
      ],
      gate: counted.promise,
    },
    { text: 'Sent.', gate: reported.promise },
  );

  await post('How many seed packets are on the shelf?');

  keyTurnEnded.resolve();

  await waitForReply('I asked you before I keep where the key is.');
  await waitForReply('Passed to the Seed count task.');

  counted.resolve();

  await waitForReply('The shelf holds twelve packets.');

  reported.resolve();

  // The task's answer ends it and reaches the conversation.
  await waitForReply('The count is done.');

  startStep('the reminder rings');
  addConversationReplies({ text: 'Time to water the beans.' });

  testHost.advanceClock(60 * 60_000);

  await waitForReply('Time to water the beans.');

  startStep('a forget of the first message');

  const forgotten = await you.act('conversation.forget', { messageID: firstMessageID });

  invariant(forgotten.kind === 'done', `the forget ended ${forgotten.kind}`);
  startStep('a turn that puts the next one past the threshold');
  addConversationReplies({ text: 'Watered.', usage: OVER_THRESHOLD });

  await post('I watered them.');
  await waitForReply('Watered.');

  startStep("a compaction, then the turn's answer");

  addConversationReplies(
    { text: 'You asked about broad beans, the shed key and the seed packets.' },
    { text: 'Tomorrow is dry.' },
  );

  await post('Will it rain tomorrow?');
  await waitForReply('Tomorrow is dry.');

  return parseV2Recording({ steps, requests: testHost.scripted.requests });
}

type Nixie = Awaited<ReturnType<typeof startAssistantTestHost>>['nixie'];

// The user writes from a device they signed in on, which each message names.
async function readOwnerOnLaptop(nixie: Nixie): Promise<Nixie['you']> {
  const laptop = await signInDevice(nixie, 'laptop');

  return nixie.youOn(laptop.sessionID);
}

// Waits until the first notice after the seq has reached the thread it is for.
async function waitForNotice(you: Nixie['you'], afterSeq: number): Promise<void> {
  const found = new AbortController();

  for await (const event of you.follow(afterSeq, found.signal)) {
    if (event.kind === 'kernel.notice-delivered') {
      found.abort();

      return;
    }
  }
}
