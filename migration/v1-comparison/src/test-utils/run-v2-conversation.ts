import { expect } from 'bun:test';
import type { AssistantTestHost } from '@heynixie/nixie/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import type { Transcript } from '../types.ts';
import { TASK_NAME } from './constants.ts';
import { runV2Opening } from './run-v2-opening.ts';
import { startScriptHost } from './start-script-host.ts';

const OVER_THRESHOLD = {
  inputTokens: 170_000,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  outputTokens: 20,
};

// Steps 1 to 4 of the script, which the test starts from as it would from an installed store. One
// test that ran every step passed its time limit on a busy machine, so they run while the test file
// loads.
const opening = await runV2Opening();

// Runs the rest of the comparison's scripted conversation, and returns what v2 sent the model in
// all of it. Call it from inside a test: the test host closes itself when the test ends.
export async function runV2Conversation(): Promise<Transcript> {
  const script = await startScriptHost({ kind: 'paused', paused: opening });

  script.startStep('a question put off');

  const citeKeyMessage = script.addCitingRemember(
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

  script.addConversationReplies({
    text: 'I asked you before I keep where the key is.',
    gate: keyTurnEnded.promise,
  });

  const requestsBeforeKey = script.testHost.scripted.requests.length;

  await script.post('The shed key is under the blue pot.');

  await citeKeyMessage();

  await waitFor(() => {
    expect(script.testHost.scripted.requests).toHaveLength(requestsBeforeKey + 2);
  });

  script.startStep('a task, whose report wakes the conversation');

  const seqBeforePutOff = await script.testHost.nixie.host.readHeadSeq();

  await script.putOffQuestion('shed key', Date.parse('2027-05-08T21:00:00Z'));

  // The notice reaches the conversation in a commit after the put-off's own, which may land before
  // the answer to the put-off does.
  await waitForNotice(script.you, seqBeforePutOff);

  script.addConversationReplies(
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

  script.addTaskReplies(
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

  await script.post('How many seed packets are on the shelf?');

  keyTurnEnded.resolve();

  await script.waitForReply('I asked you before I keep where the key is.');
  await script.waitForReply('Passed to the Seed count task.');

  counted.resolve();

  await script.waitForReply('The shelf holds twelve packets.');

  reported.resolve();

  // The task's answer ends it and reaches the conversation.
  await script.waitForReply('The count is done.');

  script.startStep('the reminder rings');
  script.addConversationReplies({ text: 'Time to water the beans.' });
  script.testHost.advanceClock(60 * 60_000);

  await script.waitForReply('Time to water the beans.');

  script.startStep('a forget of the first message');

  const forgotten = await script.you.act('conversation.forget', {
    messageID: opening.firstMessageID,
  });

  invariant(forgotten.kind === 'done', `the forget ended ${forgotten.kind}`);

  script.startStep('a turn that puts the next one past the threshold');
  script.addConversationReplies({ text: 'Watered.', usage: OVER_THRESHOLD });

  await script.post('I watered them.');
  await script.waitForReply('Watered.');

  script.startStep("a compaction, then the turn's answer");

  script.addConversationReplies(
    { text: 'You asked about broad beans, the shed key and the seed packets.' },
    { text: 'Tomorrow is dry.' },
  );

  await script.post('Will it rain tomorrow?');
  await script.waitForReply('Tomorrow is dry.');

  return script.readTranscript();
}

// Waits until the first notice after the seq has reached the thread it is for.
async function waitForNotice(
  you: AssistantTestHost['nixie']['you'],
  afterSeq: number,
): Promise<void> {
  const found = new AbortController();

  for await (const event of you.follow(afterSeq, found.signal)) {
    if (event.kind === 'kernel.notice-delivered') {
      found.abort();

      return;
    }
  }
}
