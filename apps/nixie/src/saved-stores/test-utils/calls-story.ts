import { waitForQuiet } from '@heynixie/kernel/test-utils';
import { createTestBrowser } from '@heynixie/notifications/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { addStoryPasskey } from './add-story-passkey.ts';
import { STORY_MARK } from './constants.ts';
import { signInStoryDevice } from './sign-in-story-device.ts';
import type { StoryNixie, StoryPart } from './types.ts';
import { writeStoryTap } from './write-story-tap.ts';

const NOTIFY = 'notifications.notify';

// A call that you talk on, with its summary, and three rings: one that you answer, one that you decline
// and one that nobody answers.
export const CALLS_STORY: StoryPart = {
  feature: 'calls',
  origin: 'https://nixie.example',
  write: async (nixie) => {
    // The first round makes the push keys.
    await nixie.runWorker(NOTIFY);

    const phone = await signInStoryDevice(nixie, 'phone-1');

    const passkey = await addStoryPasskey(nixie, phone, {
      clientActionID: 'passkey-1',
      by: { kind: 'sign-in-code' },
    });

    const connect = async (key: string) => {
      const presence = await writeStoryTap(nixie, phone, passkey.authenticator, {
        kind: 'act',
        operation: 'calls.connect',
        inputDigest: 'calls.connect',
      });

      await nixie.actOn(phone, 'calls.connect', { key }, presence);
    };

    await connect('fig-fig-fig-fig');

    await nixie.actOn(phone, 'calls.disconnect', {});

    await connect('plum-plum-plum-plum');

    await nixie.actOn(phone, 'calls.change', {
      voice: 'luna',
      ringSeconds: 60,
      doNotDisturb: false,
      dollarsPerMinute: 0.05,
    });

    await nixie.actOn(phone, 'notifications.turn-on', {
      ...createTestBrowser('https://push.orchard.test').registration,
      endpoint: 'https://push.orchard.test/takes',
    });

    await writeCall(nixie, phone);
    await writeAnsweredRing(nixie, phone);
    await writeRing(nixie);

    await nixie.actOn(phone, 'calls.decline', { callID: await readRingingCall(nixie) });

    await writeRing(nixie);

    nixie.advance(60_000);

    await nixie.runWorker('calls.end-rings');
  },
  reads: [{ operation: 'calls.read', input: {} }],
};

const CONVERSATION = 'threads.conversation-1';
const openedCall = z.object({ callID: z.string() });

async function writeCall(nixie: StoryNixie, sessionID: string): Promise<void> {
  const started = await nixie.actOn(sessionID, 'calls.start', { tabID: 'tab-phone-1' });

  nixie.queueAnswers({ text: 'Good.' });

  await nixie.runWorker(CONVERSATION);

  const callID = openedCall.parse(started).callID;

  await runTalk(nixie, callID, async () => {
    await nixie.actOn(sessionID, 'calls.hang-up', { callID });
  });
}

const CALLS = 'threads.calls-1';
const page = z.object({ entries: z.array(z.unknown()) });

// The user says one thing, a tool gives its result, and the user hears one reply. The work then ends the
// call, which is summed up.
async function runTalk(
  nixie: StoryNixie,
  callID: string,
  work: () => Promise<void>,
): Promise<void> {
  const before = nixie.speech.sockets.length;
  const talking = nixie.runWorker(CALLS);

  nixie.openSound(callID);

  const socket = await waitFor(() => {
    const opened = nixie.speech.sockets[before];

    invariant(opened !== undefined, 'the call has no speech session yet');

    return opened;
  });

  socket.emit({
    type: 'conversation.item.input_audio_transcription.completed',
    item_id: 'item-1',
    transcript: `Is the ${STORY_MARK} shed locked?`,
  });

  socket.emit({ type: 'response.created', response: { id: 'reply-1' } });

  socket.emit({
    type: 'response.function_call_arguments.done',
    response_id: 'reply-1',
    call_id: 'use-1',
    name: 'calls_list',
    arguments: '{}',
  });

  socket.emit({ type: 'response.done', response: { id: 'reply-1', status: 'completed' } });

  await waitFor(() => {
    invariant(
      socket.sent.some((event) => JSON.stringify(event).includes('function_call_output')),
      'the tool has no result yet',
    );
  });

  socket.emit({ type: 'response.created', response: { id: 'reply-2' } });

  socket.emit({
    type: 'response.output_audio.delta',
    response_id: 'reply-2',
    item_id: 'item-2',
    delta: 'AQI=',
  });

  socket.emit({
    type: 'response.output_audio_transcript.done',
    response_id: 'reply-2',
    transcript: `The ${STORY_MARK} shed is locked.`,
  });

  socket.emit({ type: 'response.done', response: { id: 'reply-2', status: 'completed' } });

  await waitFor(async () => {
    const read = await nixie.act('threads.read', { threadID: `calls/${callID}` });

    invariant(page.parse(read).entries.length === 2, 'the call has not kept both lines yet');
  });

  // The same round of the worker sums the call up.
  nixie.queueAnswers({ text: 'The shed is locked.' }, { text: 'Noted.' });

  await work();
  await talking;

  await nixie.runWorker(CONVERSATION);
}

async function writeAnsweredRing(nixie: StoryNixie, sessionID: string): Promise<void> {
  await writeRing(nixie);

  const callID = await readRingingCall(nixie);

  await nixie.actOn(sessionID, 'calls.answer', { callID, tabID: 'tab-phone-1' });

  await runTalk(nixie, callID, async () => {
    await nixie.actOn(sessionID, 'calls.hang-up', { callID });
  });
}

const RING = { name: 'calls_ring', input: { reason: `The frost ${STORY_MARK} comes tonight.` } };

// The assistant rings, and the push of the ring gets to the phone.
async function writeRing(nixie: StoryNixie): Promise<void> {
  const pushes = await countPushes(nixie);

  await nixie.act('conversation.post', { text: 'Ring me about the frost.' });

  nixie.queueAnswers({ toolUses: [RING] }, { text: 'I am ringing.' });

  await nixie.runWorker(CONVERSATION);
  await nixie.runWorker(NOTIFY);

  await waitFor(async () => {
    await waitForQuiet();

    const now = await countPushes(nixie);

    invariant(now === pushes + 1, 'the ring has no outcome yet');
  });
}

const sendSchema = z.object({ outcome: z.string() });
const recordSchema = z.object({ operation: z.string(), sends: z.array(sendSchema) });
const activity = z.object({ records: z.array(recordSchema) });

async function countPushes(nixie: StoryNixie): Promise<number> {
  const read = await nixie.act('kernel.activity', { newestFirst: true });

  return activity
    .parse(read)
    .records.filter((record) => record.operation === 'notifications.push')
    .filter((record) => record.sends.some((send) => send.outcome === 'done')).length;
}

const callsRead = z.object({ call: openedCall.nullable() });

async function readRingingCall(nixie: StoryNixie): Promise<string> {
  const read = await nixie.act('calls.read', {});

  const call = callsRead.parse(read).call;

  invariant(call !== null, 'nixie rings');

  return call.callID;
}
