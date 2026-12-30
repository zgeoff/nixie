import { expect, test } from 'bun:test';
import { ActionFailureError } from '../act/action-failure-error.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { buildMessageSend } from './build-message-send.ts';

test('it posts the operation with its own input under the ID, and answers the value', async () => {
  const stub = buildStubNixie({
    'conversation.send': {
      threadID: 'bed-plan',
      messageID: 'message-1',
      wakes: true,
      wakeLimitReached: false,
    },
  });

  const send = buildMessageSend('conversation.send', (message) => ({
    threadID: message.about?.id ?? '',
    membershipVersion: 1,
    message: message.text,
  }));

  const value = await send.post(
    stub.nixie.client,
    {
      about: { type: 'conversation.thread', id: 'bed-plan' },
      text: 'Plant the beans first.',
      pasted: [],
      files: [],
      zone: 'UTC',
      writtenAtMs: 1_800_000_000_000,
    },
    'press-1',
  );

  expect({ value, calls: stub.calls }).toStrictEqual({
    value: { threadID: 'bed-plan', messageID: 'message-1', wakes: true, wakeLimitReached: false },
    calls: [
      {
        operation: 'conversation.send',
        input: { threadID: 'bed-plan', membershipVersion: 1, message: 'Plant the beans first.' },
        clientActionID: 'press-1',
      },
    ],
  });
});

test('it reads what a post became, and null for one that nixie never began', async () => {
  const stub = buildStubNixie({ 'conversation.post': { messageID: 'message-1' } });
  const send = buildMessageSend('conversation.post', (message) => ({ text: message.text }));

  await stub.nixie.client.act(
    'conversation.post',
    { text: 'Water the ferns.' },
    { clientActionID: 'press-1' },
  );

  const posted = await send.readPosted(stub.nixie.client, 'press-1');
  const unknown = await send.readPosted(stub.nixie.client, 'press-2');

  expect({ posted, unknown }).toStrictEqual({
    posted: { value: { messageID: 'message-1' } },
    unknown: null,
  });
});

test('it throws how a post ended that posted nothing', async () => {
  const stub = buildStubNixie(
    {},
    { 'conversation.post': { kind: 'failed', actionID: 'action-1', reason: 'the disk is full' } },
  );

  const send = buildMessageSend('conversation.post', (message) => ({ text: message.text }));

  await stub.nixie.client.act(
    'conversation.post',
    { text: 'Water the ferns.' },
    { clientActionID: 'press-1' },
  );

  await expect(send.readPosted(stub.nixie.client, 'press-1')).rejects.toBeInstanceOf(
    ActionFailureError,
  );
});
