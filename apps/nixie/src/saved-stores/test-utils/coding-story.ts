import type { JsonValue } from '@heynixie/kernel';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { readStoryQuestion } from './read-story-question.ts';
import type { StoryNixie, StoryPart } from './types.ts';
import { writeStoryAnswer } from './write-story-answer.ts';

// A started session that asked, answered and ended, a joined one that was let go, a refused start and
// message, a start that nobody can tell the end of, and a service that was disconnected.
export const CODING_STORY: StoryPart = {
  feature: 'coding',
  write: async (nixie) => {
    await nixie.act('coding.connect', {
      url: 'https://coding.example',
      key: 'pear-orchard-gate-key',
      principal: 'nixie',
      targets: ['studio/default'],
    });

    // A start from a known host asks nothing.
    await nixie.act('places.mark', { places: [{ place: 'code.example' }] });

    await writeStartedSession(nixie);
    await writeJoinedSession(nixie);
    await writeFailedCalls(nixie);
    await writeLostStart(nixie);
    await writeStart(nixie, 'Oil the hinges');

    await nixie.act('coding.disconnect', {});
  },
  reads: [
    { operation: 'coding.list', input: { ended: true } },
    { operation: 'coding.read-service', input: {} },
    { operation: 'tasks.list', input: {} },
  ],
};

async function writeStartedSession(nixie: StoryNixie): Promise<void> {
  const codingID = await writeStart(nixie, 'Fix the gate');

  await nixie.runWorker('coding.follow');
  await nixie.actAs('assistant', 'coding.watch', { codingID, events: ['waiting', 'blocked'] });
  await nixie.actAs('assistant', 'coding.steer', { codingID, text: 'Use the oak post.' });
  await nixie.act('coding.message', { codingID, text: 'How far is the gate?' });

  nixie.coding.say('session-1', { kind: 'note', label: 'blocked', text: 'The hinge is missing.' });
  nixie.coding.say('session-1', { kind: 'answered', messageRef: 'message-1', text: 'Half way.' });
  nixie.coding.changeSession('session-1', { state: 'waiting', question: 'Oak or pine?' });

  await nixie.runWorker('coding.follow');

  nixie.addRead({ operation: 'coding.open', input: { codingID } });
  nixie.addRead({ operation: 'coding.read', input: { codingID, notes: {} } });
  nixie.coding.setFailure('stop', { kind: 'refused', reason: 'busy', canClear: false });

  await Promise.allSettled([nixie.act('coding.stop', { codingID })]);

  nixie.coding.setFailure('stop', null);

  await nixie.runWorker('coding.let-go');
  await nixie.act('coding.close', { codingID });
}

const begun = z.object({ codingID: z.string() });

async function writeStart(nixie: StoryNixie, name: string): Promise<string> {
  const started = await nixie.actAs('assistant', 'coding.start', buildStart(name));

  return begun.parse(started).codingID;
}

function buildStart(name: string): JsonValue {
  return {
    name,
    brief: 'Make the orchard gate close.',
    repo: { url: 'https://code.example/orchard/gate.git', ref: 'main' },
  };
}

const found = z.object({ sessions: z.array(begun) });

async function writeJoinedSession(nixie: StoryNixie): Promise<void> {
  nixie.coding.addSession({ sessionID: 'orchard-shed', name: 'Paint the shed' });

  const listed = await nixie.actAs('assistant', 'coding.find-sessions', {});

  const [session] = found.parse(listed).sessions;
  const codingID = session?.codingID ?? '';

  // A join asks, so the call throws.
  await Promise.allSettled([
    nixie.actAs('assistant', 'coding.start', {
      name: 'Shed door',
      brief: 'Say when the shed is painted.',
      session: codingID,
    }),
  ]);

  const question = await readStoryQuestion(nixie, 'Shed door');

  await writeStoryAnswer(nixie, question, { choice: 'approve' });

  await waitFor(async () => {
    const listing = await nixie.act('coding.list', {});

    invariant(
      found.parse(listing).sessions.some((followed) => followed.codingID === codingID),
      'nixie has joined the session',
    );
  });

  await nixie.actAs('assistant', 'coding.stop', { codingID });
  await nixie.act('coding.forget', { codingID });
}

// Each refusal comes at once, and a refused key keeps the send waiting for a new one.
async function writeFailedCalls(nixie: StoryNixie): Promise<void> {
  const codingID = await writeStart(nixie, 'Prune the pear tree');

  const refused = { kind: 'refused', reason: 'no such branch', canClear: false } as const;

  nixie.coding.setFailure('start', refused);
  nixie.coding.setFailure('message', refused);

  await Promise.allSettled([
    nixie.actAs('assistant', 'coding.start', buildStart('Mend the fence')),
    nixie.act('coding.message', { codingID, text: 'How far is the tree?' }),
  ]);

  nixie.coding.setFailure('start', null);
  nixie.coding.setFailure('message', null);
  nixie.coding.setFailure('list', { kind: 'key-refused', reason: 'expired' });

  await writeLateCall(nixie, 'coding.find-sessions', {});

  const refusedKey = await nixie.act('coding.read-service', {});

  invariant(JSON.stringify(refusedKey).includes('expired'), 'the service refused the key');

  nixie.coding.setFailure('list', null);
  nixie.advance(120_000);

  await waitFor(async () => {
    const service = await nixie.act('coding.read-service', {});

    invariant(!JSON.stringify(service).includes('expired'), 'the service took the key');
  });
}

// The call gives up its wait, and its send goes on with a second attempt.
async function writeLateCall(
  nixie: StoryNixie,
  operation: string,
  input: JsonValue,
): Promise<void> {
  const calling = { result: Promise.allSettled<JsonValue>([]) };

  await writeAttempt(nixie, () => {
    calling.result = Promise.allSettled([nixie.actAs('assistant', operation, input)]);
  });

  await writeAttempt(nixie, () => {
    nixie.advance(60_000);
  });

  await calling.result;
}

// Waits until the service got a call and nixie wrote what came of it, so the clock moves only then.
async function writeAttempt(nixie: StoryNixie, begin: () => void): Promise<void> {
  const before = nixie.coding.calls.length;

  begin();

  await waitFor(() => {
    invariant(nixie.coding.calls.length > before, 'the service got no call yet');
  });

  await nixie.finishWrites();

  // The attempt ends in the writes above, and only then does nixie begin to write what came of it.
  await nixie.finishWrites();
}

// Nothing answers the start, so nixie asks you, and you drop it.
async function writeLostStart(nixie: StoryNixie): Promise<void> {
  nixie.coding.setFailure('start', { kind: 'unknown', reason: 'no answer came' });

  await writeLateCall(nixie, 'coding.start', buildStart('Dig the pond'));

  await writeAttempt(nixie, () => {
    nixie.advance(120_000);
  });

  const question = await waitFor(() => readStoryQuestion(nixie, 'Dig the pond'));

  nixie.coding.setFailure('start', null);

  await writeStoryAnswer(nixie, question, { choice: 'drop' });

  await waitFor(async () => {
    const ended = await nixie.act('coding.list', { ended: true });

    invariant(JSON.stringify(ended).includes('lost'), 'nixie recorded the start as lost');
  });
}
